/** INT8 weight format for the locally trained PyTorch retail tagger. */
type Tensor = { shape: number[]; scale: number; int8: string };
export type ModelFile = {
  schema: 1;
  version: string;
  architecture: 'attention' | 'cnn';
  width: number;
  buckets: number;
  limit: number;
  tags: string[];
  intents: string[];
  weights: Record<string, Tensor>;
};
export type ContextSpan = { start: number; end: number; tag: string; text: string; confidence: number };
export type ContextPrediction = {
  modelVersion: string;
  ms: number;
  spans: ContextSpan[];
  intents: { name: string; confidence: number }[];
};

const tokenize = (text: string) => Array.from(text.matchAll(/[\p{L}\p{M}\p{N}]+|[^\s]/gu));
const sigmoid = (x: number) => 1 / (1 + Math.exp(-x));

function hash(text: string, buckets: number) {
  let value = 2166136261;
  for (const char of text) value = Math.imul(value ^ char.codePointAt(0)!, 16777619) >>> 0;
  return 1 + value % (buckets - 1);
}

function features(token: string, buckets: number) {
  const text = token.normalize('NFC').toLowerCase();
  const chars = Array.from(text);
  if (/^\p{Nd}+$/u.test(text)) return [hash('number', buckets), hash(chars.length + '-digits', buckets), 0, 0];
  return [
    hash('w:' + text, buckets), hash('p:' + chars.slice(0, 3).join(''), buckets),
    hash('s:' + chars.slice(-3).join(''), buckets), hash('c:' + chars[0] + chars.at(-1), buckets),
  ];
}

export function createContextualRuntime(model: ModelFile) {
  if (model.schema !== 1 || !['attention', 'cnn'].includes(model.architecture) ||
      model.width !== 32 || model.buckets !== 4096 || model.limit !== 64 ||
      model.tags.length !== 13 || model.intents.length !== 7) throw new Error('Unsupported retail model');

  const weights = new Map<string, Float32Array>();
  for (const [name, tensor] of Object.entries(model.weights)) {
    const count = tensor.shape.reduce((a, b) => a * b, 1);
    const bytes = atob(tensor.int8);
    if (count !== bytes.length || count > 150_000 || !Number.isFinite(tensor.scale) || tensor.scale <= 0) {
      throw new Error('Invalid retail tensor');
    }
    const values = Float32Array.from(bytes, c => {
      const byte = c.charCodeAt(0);
      return (byte > 127 ? byte - 256 : byte) * tensor.scale;
    });
    weights.set(name, values);
  }
  const get = (name: string, length?: number) => {
    const values = weights.get(name);
    if (!values || (length !== undefined && values.length !== length)) throw new Error('Missing retail tensor ' + name);
    return values;
  };
  const d = model.width;
  const embedding = get('embedding.weight', d * model.buckets);
  const position = get('position.weight', d * model.limit);
  const linear = (name: string, input: Float32Array, outSize: number) => {
    const w = get(name + '.weight', outSize * input.length);
    const b = get(name + '.bias', outSize);
    const out = new Float32Array(outSize);
    for (let i = 0; i < outSize; i++) {
      let value = b[i];
      const offset = i * input.length;
      for (let j = 0; j < input.length; j++) value += input[j] * w[offset + j];
      out[i] = value;
    }
    return out;
  };

  return (text: string): ContextPrediction => {
    const started = performance.now();
    const tokens = tokenize(text);
    if (!tokens.length || tokens.length > model.limit) {
      return {modelVersion: model.version, ms: performance.now() - started, spans: [], intents: []};
    }
    const zero = new Float32Array(d);
    const base = tokens.map(([word], index) => {
      const ids = features(word, model.buckets);
      const row = new Float32Array(d);
      for (let col = 0; col < d; col++) {
        row[col] = position[index * d + col] + ids.reduce((sum, id) => sum + embedding[id * d + col], 0) / ids.length;
      }
      return row;
    });
    let states = base.map((row, index) => {
      const neighborhood = new Float32Array(d * 3);
      neighborhood.set(base[index - 1] ?? zero, 0);
      neighborhood.set(row, d);
      neighborhood.set(base[index + 1] ?? zero, 2 * d);
      const local = linear('local', neighborhood, d);
      return row.map((value, col) => value + Math.tanh(local[col]));
    });
    if (model.architecture === 'attention') {
      const queries = states.map(row => linear('q', row, d));
      const keys = states.map(row => linear('k', row, d));
      const values = states.map(row => linear('v', row, d));
      states = states.map((row, index) => {
        const scores = keys.map(key => key.reduce((sum, value, col) => sum + value * queries[index][col], 0) / Math.sqrt(d));
        const max = Math.max(...scores);
        const exp = scores.map(score => Math.exp(score - max));
        const total = exp.reduce((sum, value) => sum + value, 0);
        const context = new Float32Array(d);
        for (let j = 0; j < values.length; j++) {
          const probability = exp[j] / total;
          for (let col = 0; col < d; col++) context[col] += probability * values[j][col];
        }
        const projected = linear('attn', context, d);
        return row.map((value, col) => value + projected[col]);
      });
    }
    const pooled = new Float32Array(d);
    const spans: ContextSpan[] = [];
    let previousTag = 'O';
    states.forEach((state, index) => {
      const hidden = linear('ff1', state, d * 2).map(x => Math.max(0, x));
      const layer = linear('ff2', hidden, d);
      const row = state.map((value, col) => value + layer[col]);
      for (let col = 0; col < d; col++) pooled[col] += row[col] / states.length;
      const logits = linear('tag', row, model.tags.length);
      let best = 0;
      for (let j = 1; j < logits.length; j++) if (logits[j] > logits[best]) best = j;
      const tag = model.tags[best];
      const start = tokens[index].index!;
      const end = start + tokens[index][0].length;
      const confidence = 1 / logits.reduce((sum, value) => sum + Math.exp(value - logits[best]), 0);
      if (tag !== 'O') {
        const last = spans.at(-1);
        if (last && tag === previousTag) {
          last.end = end;
          last.text = text.slice(last.start, end);
          last.confidence = Math.min(last.confidence, confidence);
        } else spans.push({start, end, text: text.slice(start, end), tag, confidence});
      }
      previousTag = tag;
    });
    const intents = Array.from(linear('intent', pooled, model.intents.length), (value, index) => ({
      name: model.intents[index], confidence: sigmoid(value),
    })).filter(x => x.confidence >= .5);
    return {modelVersion: model.version, ms: performance.now() - started, spans, intents};
  };
}
