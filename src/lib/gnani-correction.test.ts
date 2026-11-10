import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';
import { POST } from '../app/api/voice/correction/route';
import { startCorrectionRecording } from './correction-recording';

function upload(body: ArrayBuffer, site = 'same-origin') {
  return new Request('http://localhost/api/voice/correction', {
    method: 'POST',
    headers: { 'Content-Type': 'audio/wav', 'Sec-Fetch-Site': site },
    body,
  });
}

function wavFixture() {
  const bytes = Buffer.alloc(44 + 6400);
  bytes.write('RIFF', 0);
  bytes.writeUInt32LE(bytes.length - 8, 4);
  bytes.write('WAVEfmt ', 8);
  bytes.writeUInt32LE(16, 16);
  bytes.writeUInt16LE(1, 20);
  bytes.writeUInt16LE(1, 22);
  bytes.writeUInt32LE(16_000, 24);
  bytes.writeUInt32LE(32_000, 28);
  bytes.writeUInt16LE(2, 32);
  bytes.writeUInt16LE(16, 34);
  bytes.write('data', 36);
  bytes.writeUInt32LE(bytes.length - 44, 40);
  return Uint8Array.from(bytes).buffer;
}

function withKey(t: TestContext, key?: string) {
  const previous = process.env.GNANI_API_KEY;
  if (key) process.env.GNANI_API_KEY = key;
  else delete process.env.GNANI_API_KEY;
  t.after(() => {
    if (previous === undefined) delete process.env.GNANI_API_KEY;
    else process.env.GNANI_API_KEY = previous;
  });
}

test('WAV capture flushes once, closes the microphone, and sends the documented Gnani request', async t => {
  const original = new Map<string, PropertyDescriptor | undefined>();
  let stops = 0;
  let closes = 0;
  let flushes = 0;
  class Worklet {
    port = {
      onmessage: undefined as ((event: { data: { audio?: Float32Array; flushed?: boolean } }) => void) | undefined,
      postMessage: (command: string) => {
        assert.equal(command, 'flush');
        flushes++;
        queueMicrotask(() => {
          const samples = new Float32Array(3200);
          samples[0] = 1;
          this.port.onmessage?.({ data: { audio: samples } });
          this.port.onmessage?.({ data: { flushed: true } });
        });
      },
      close() {},
    };
    connect() {}
  }
  const globals = {
    AudioContext: class {
      sampleRate = 16_000;
      state = 'running';
      destination = {};
      audioWorklet = { async addModule(path: string) { assert.equal(path, '/voice/vosk-capture.js'); } };
      async resume() {}
      async close() { closes++; }
      createMediaStreamSource() { return { connect() {} }; }
    },
    AudioWorkletNode: Worklet,
    navigator: { mediaDevices: { async getUserMedia() {
      return { getTracks: () => [{ stop() { stops++; }, addEventListener() {} }] };
    } } },
  };
  for (const [name, value] of Object.entries(globals)) {
    original.set(name, Object.getOwnPropertyDescriptor(globalThis, name));
    Object.defineProperty(globalThis, name, { configurable: true, writable: true, value });
  }
  t.after(() => {
    for (const [name, descriptor] of original) {
      if (descriptor) Object.defineProperty(globalThis, name, descriptor);
      else Reflect.deleteProperty(globalThis, name);
    }
  });

  const recording = startCorrectionRecording();
  t.after(recording.abort);
  await new Promise(resolve => setImmediate(resolve));
  recording.stop();
  recording.stop();
  const audio = await recording.audio;
  assert(audio);
  assert.equal(new DataView(audio).getInt16(44, true), 32767);
  assert.deepEqual({ flushes, stops, closes }, { flushes: 1, stops: 1, closes: 1 });

  withKey(t, 'test-key');
  const fetch = t.mock.method(globalThis, 'fetch', async (url: string, options: RequestInit) => {
    assert.equal(url, 'https://api.vachana.ai/stt/v3');
    assert.equal(options.method, 'POST');
    assert.deepEqual(options.headers, { 'X-API-Key-ID': 'test-key' });
    assert.equal(options.redirect, 'error');
    const form = options.body as FormData;
    assert.equal(form.get('model'), 'prisma-v3.0');
    assert.equal(form.get('language_code'), 'hi-IN,en-IN');
    assert.equal(form.get('format'), 'codemix');
    const file = form.get('audio_file') as File;
    assert.equal(file.name, 'correction.wav');
    assert.equal(file.type, 'audio/wav');
    assert.deepEqual(await file.arrayBuffer(), audio);
    return Response.json({ success: true, transcript: '  Lux साबुन  ' });
  });
  const result = await POST(upload(audio));
  assert.equal(result.status, 200);
  assert.deepEqual(await result.json(), { transcript: 'Lux साबुन' });
  assert.equal(fetch.mock.callCount(), 1);
});

test('missing key stops before a provider request', async t => {
  withKey(t);
  const fetch = t.mock.method(globalThis, 'fetch', async () => { throw new Error('Unexpected provider request'); });
  assert.equal((await POST(upload(wavFixture()))).status, 503);
  assert.equal(fetch.mock.callCount(), 0);
});

test('rejects cross-site, malformed and oversized audio before calling Gnani', async t => {
  withKey(t, 'test-key');
  const fetch = t.mock.method(globalThis, 'fetch', async () => { throw new Error('Unexpected provider request'); });
  assert.equal((await POST(upload(wavFixture(), 'cross-site'))).status, 403);
  assert.equal((await POST(upload(new ArrayBuffer(4000)))).status, 400);
  assert.equal((await POST(upload(new ArrayBuffer(384_045)))).status, 413);
  assert.equal(fetch.mock.callCount(), 0);
});

test('provider errors are sanitized and truncated transcripts cannot reach matching', async t => {
  withKey(t, 'test-key');
  for (const [upstream, expected] of [
    [new Response('private provider error', { status: 401 }), 502],
    [new Response(null, { status: 429 }), 429],
    [new Response(null, { status: 504 }), 504],
    [Response.json({ success: true, transcript: 'partial', truncated: true }), 502],
  ] as const) {
    const fetch = t.mock.method(globalThis, 'fetch', async () => upstream);
    const response = await POST(upload(wavFixture()));
    assert.equal(response.status, expected);
    assert.doesNotMatch(await response.text(), /private provider error|test-key|partial/);
    fetch.mock.restore();
  }
});

test('local deadline aborts a stalled provider request', async t => {
  withKey(t, 'test-key');
  const timeout = new AbortController();
  t.mock.method(AbortSignal, 'timeout', () => timeout.signal);
  t.mock.method(globalThis, 'fetch', (_url: string, options: RequestInit) => {
    const signal = options.signal!;
    return new Promise((_resolve, reject) => {
      signal.addEventListener('abort', () => reject(signal.reason), { once: true });
      timeout.abort();
    });
  });
  assert.equal((await POST(upload(wavFixture()))).status, 504);
});
