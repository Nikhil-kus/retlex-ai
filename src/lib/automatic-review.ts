import { startCorrectionRecording } from './correction-recording';
import { canCorrectProductByVoice } from './voice-review';

type Card = {
  name: string; spokenWord?: string; sourceRawText?: string; productId?: string | null;
  confidence?: string; parsedQty?: number; parsedUnit?: string; hasExplicitQty?: boolean;
  voiceId?: string; voiceRevision?: string; needsMatchReview?: boolean; voiceStatus?: string;
  matchCandidates?: { id: string }[];
};
type Segment = { text: string };

export function startAutomaticReview(
  signal: AbortSignal, match: (text: string) => Card[],
  upload: (audio: ArrayBuffer, cards: Card[]) => Promise<string>,
  update: (original: Card, replacement: Card) => void,
  missingCard: (card: Card) => void,
  recorder: ReturnType<typeof startCorrectionRecording> | null = startCorrectionRecording(true),
  androidStatus?: (message: string, retryNeeded: boolean) => void,
) {
  // Keep confidence checks and review IDs even when the platform owns the mic.
  const capture = recorder ?? {
    audio: Promise.resolve(null), initialized: Promise.resolve(),
    track: () => undefined, abort() {}, markStart() {}, takeClip: () => null,
  };
  void capture.audio.catch(() => {});
  const id = crypto.randomUUID();
  let clips: (ArrayBuffer | null)[] = [];
  let segments: Segment[] = [];
  let open = false;
  let released = false;
  let finalClip: ArrayBuffer | null = null;
  let overflow = false;
  let heardWords = false;
  const unheard: ArrayBuffer[] = [];
  let latest: Card[] = [];
  const missing: Card[] = [];
  const work: { audio: ArrayBuffer; parsed: Card[] }[] = [];
  signal.addEventListener('abort', () => { capture.abort(); work.length = clips.length = unheard.length = 0; }, { once: true });
  function speechEnd() {
    if (!open) return;
    open = false;
    if (clips.length < 16) clips.push(capture.takeClip());
    else overflow = true;
  }
  function closeBreath() {
    speechEnd();
    if (signal.aborted) return;
    if (segments.some(s => s.text.trim())) heardWords = true;
    if (clips.length === 0 && segments.length === 1) clips.push(finalClip ?? capture.takeClip());
    // Android may stop without speech events or a result. Only recover
    // the remaining recording if there was no earlier text to duplicate.
    if (androidStatus && !heardWords && !clips.length && !segments.length && finalClip && finalClip.byteLength >= 3244) {
      const pcm = new Int16Array(finalClip, 44);
      if (pcm.some(sample => Math.abs(sample) > 200)) clips.push(finalClip);
    }
    finalClip = null;
    if (androidStatus && !overflow && !segments.some(s => s.text.trim())) {
      for (const clip of clips) if (clip && unheard.length < 16) unheard.push(clip);
      clips = [];
    }
    if (!overflow && clips.length === 1 && clips[0] && !segments.some(segment => segment.text.trim()) && work.length < 16) {
      const voiceId = crypto.randomUUID();
      const card = { voiceId, voiceRevision: voiceId, name: 'Unrecognized product', productId: null, price: 0,
        quantity: 1, unit: 'pc', needsMatchReview: true, confidence: 'low', sourceRawText: voiceId };
      missing.push(card);
      work.push({ audio: clips[0], parsed: [card] });
    }
    // Some browsers deliver several final results inside one speech interval.
    if (!overflow && (clips.length === 1 || clips.length === segments.length)) {
      clips.forEach((audio, i) => {
        const group = clips.length === 1 ? segments : [segments[i]];
        if (!audio || !group.length || work.length >= 16) return;
        if (androidStatus && group.every(segment => !segment.text.trim())) {
          if (unheard.length < 16) unheard.push(audio);
          return;
        }
        const parsed = match(group.map(s => s.text).join(' '));
        if (parsed.some(canCorrectProductByVoice)) work.push({ audio, parsed });
      });
    }
    capture.markStart();
    clips = [];
    segments = [];
    overflow = false;
  }
  return {
    hasMissingAudio: () => unheard.length > 0,
    track: capture.track,
    start(recognize: () => void) {
      if (!recorder) { recognize(); return; }
      // Never await the optional recorder before starting Web Speech.
      const timer = setTimeout(() => capture.abort(), 1800);
      void capture.initialized.then(() => clearTimeout(timer));
      if (!signal.aborted) recognize();
    },
    releaseMic() {
      if (released) return;
      released = true;
      speechEnd();
      if (!clips.length) finalClip = capture.takeClip();
      capture.abort();
    },
    speechStart() { if (!released && !open) { capture.markStart(); open = true; } },
    speechEnd, closeBreath,
    results(results: ArrayLike<{ isFinal: boolean; 0: { transcript: string; confidence: number } }>) {
      segments = Array.from(results, r => ({ text: r[0].transcript }));
    },
    cards(cards: Card[]) {
      // Keep exactly the original matcher output, attaching only revision IDs.
      latest = cards.map((card, i) => ({
        ...card, voiceId: id + '-' + i, voiceRevision: crypto.randomUUID(),
      }));
      return latest.map(card => ({ ...card }));
    },
    async finish() {
      capture.abort();
      if (signal.aborted) return;
      // Unrelated clips must not wait for a slower provider response.
      // Bound concurrent calls to avoid overwhelming the merchant or provider.
      const tasks: (() => Promise<void>)[] = [];
      let missedFailed = false;
      if (androidStatus) {
        for (const audio of unheard.splice(0)) tasks.push(async () => {
          if (signal.aborted) return;
          try {
            const text = (await upload(audio, [])).trim();
            if (signal.aborted) return;
            const recovered = text ? match(text) : [];
            if (!recovered.length) missedFailed = true;
            for (const item of recovered) {
              missingCard({ ...item, voiceId: crypto.randomUUID(), voiceRevision: crypto.randomUUID(),
                voiceStatus: item.productId ? 'Recognized by Gnani' : undefined });
            }
          } catch {
            missedFailed = true;
          }
        });
      }
      for (const card of missing) { latest.push(card); missingCard(card); }
      const attempted = new Set<string | undefined>();
      for (const { audio, parsed } of work) {
        if (signal.aborted) break;
        const aligned = parsed.map(p => latest.filter(c => (p.spokenWord ? c.spokenWord === p.spokenWord : c.sourceRawText === p.sourceRawText) &&
          c.parsedQty === p.parsedQty && c.parsedUnit === p.parsedUnit));
        if (aligned.some(matches => matches.length !== 1)) continue;
        const cards = aligned.map(matches => matches[0]);
        const pending = cards.filter(canCorrectProductByVoice);
        if (!pending.length || pending.some(card => attempted.has(card.voiceId))) continue;
        for (const original of pending) {
          attempted.add(original.voiceId);
        }
        tasks.push(async () => {
          if (signal.aborted) return;
          try {
            const recovered = match(await upload(audio, pending));
            if (signal.aborted) return;
            if (cards.length !== recovered.length) throw new Error();
            // Known products anchor the transcript. Multiple unknown products must
            // have distinct explicit quantities/units to establish their identity.
            const available = new Set(recovered);
            for (const known of cards.filter(card => !pending.includes(card))) {
              const anchors = [...available].filter(candidate => known.productId && known.productId === candidate.productId &&
                known.parsedQty === candidate.parsedQty && known.parsedUnit === candidate.parsedUnit);
              if (anchors.length !== 1) throw new Error();
              available.delete(anchors[0]);
            }
            const replacements = pending.map(original => {
              const matches = [...available].filter(candidate =>
                (!original.hasExplicitQty && pending.length === 1) ||
                (original.hasExplicitQty && candidate.hasExplicitQty && candidate.parsedQty === original.parsedQty &&
                  candidate.parsedUnit === original.parsedUnit));
              if (matches.length !== 1 || !matches[0].productId || matches[0].needsMatchReview ||
                  canCorrectProductByVoice(matches[0])) throw new Error();
              return matches[0];
            });
            if (new Set(replacements).size !== pending.length) throw new Error();
            pending.forEach((original, i) => update(original, { ...replacements[i], voiceId: original.voiceId,
              voiceRevision: crypto.randomUUID(), voiceStatus: 'Corrected by Gnani' }));
          } catch (error) {
            if (signal.aborted) return;
            const voiceStatus = error instanceof Error && error.message.startsWith('Sign in') ? error.message
              : 'Could not identify. Choose a product or hold to retry.';
            for (const original of pending) update(original, { ...original, voiceStatus });
          }
        });
      }
      work.length = 0;
      let next = 0;
      await Promise.all(Array.from({ length: Math.min(3, tasks.length) }, async () => {
        while (!signal.aborted && next < tasks.length) {
          await tasks[next++]();
        }
      }));
      if (!signal.aborted && missedFailed) androidStatus?.('Some speech was unclear. Hold again for just the missed item.', true);
      if (process.env.NODE_ENV === 'development') console.debug('Voice review', { cards: latest.length, attempted: attempted.size });
    },
  };
}
