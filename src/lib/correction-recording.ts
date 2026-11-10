const SAMPLE_RATE = 16_000;
const MAX_SAMPLES = SAMPLE_RATE * 12;

// Capture using the existing microphone worklet without loading a recognition model.
export function startCorrectionRecording() {
  let context: AudioContext | undefined;
  let stream: MediaStream | undefined;
  let node: AudioWorkletNode | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let finished = false;
  let stopping = false;
  let count = 0;
  const samples = new Int16Array(MAX_SAMPLES);
  let resolve!: (audio: ArrayBuffer | null) => void;
  let reject!: (error: Error) => void;
  const audio = new Promise<ArrayBuffer | null>((onAudio, onError) => {
    resolve = onAudio;
    reject = onError;
  });

  const finish = (audio?: ArrayBuffer, error?: Error) => {
    if (finished) return;
    finished = true;
    clearTimeout(timer);
    stream?.getTracks().forEach(track => track.stop());
    node?.port.close();
    if (context && context.state !== 'closed') void context.close().catch(() => {});
    if (error) reject(error);
    else resolve(audio ?? null);
  };

  const complete = () => {
    if (count >= SAMPLE_RATE / 10) {
      const wav = new ArrayBuffer(44 + count * 2);
      const header = new DataView(wav);
      header.setUint32(0, 0x52494646); // RIFF
      header.setUint32(4, wav.byteLength - 8, true);
      header.setUint32(8, 0x57415645); // WAVE
      header.setUint32(12, 0x666d7420); // fmt
      header.setUint32(16, 16, true);
      header.setUint16(20, 1, true); // PCM
      header.setUint16(22, 1, true); // mono
      header.setUint32(24, SAMPLE_RATE, true);
      header.setUint32(28, SAMPLE_RATE * 2, true);
      header.setUint16(32, 2, true);
      header.setUint16(34, 16, true);
      header.setUint32(36, 0x64617461); // data
      header.setUint32(40, count * 2, true);
      for (let i = 0; i < count; i++) header.setInt16(44 + i * 2, samples[i], true);
      finish(wav);
    } else {
      finish();
    }
  };

  const stop = () => {
    if (finished || stopping) return;
    stopping = true;
    if (!node) { finish(); return; }
    clearTimeout(timer);
    node.port.postMessage('flush');
    timer = setTimeout(() => finish(undefined, new Error('Could not finish recording. Hold the card to retry.')), 1500);
  };

  void (async () => {
    try {
      context = new AudioContext({ sampleRate: SAMPLE_RATE });
      await context.resume();
      if (finished) return;
      if (context.sampleRate !== SAMPLE_RATE) throw new Error('Unsupported sample rate');
      const microphone = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1 } });
      if (finished) { microphone.getTracks().forEach(track => track.stop()); return; }
      stream = microphone;
      await context.audioWorklet.addModule('/voice/vosk-capture.js');
      if (finished) return;
      node = new AudioWorkletNode(context, 'retlex-vosk-capture');
      node.port.onmessage = ({ data }) => {
        if (finished) return;
        if (data.audio) {
          for (const sample of data.audio as Float32Array) {
            samples[count++] = Math.round(Math.max(-1, Math.min(1, sample)) * 32767);
            if (count === MAX_SAMPLES) { complete(); return; }
          }
        }
        if (data.flushed) complete();
      };
      const interrupted = () => finish(undefined, new Error('Microphone disconnected. Hold the card to retry.'));
      node.onprocessorerror = interrupted;
      stream.getTracks().forEach(track => track.addEventListener('ended', interrupted));
      context.createMediaStreamSource(stream).connect(node);
      node.connect(context.destination);
      timer = setTimeout(stop, 12_000);
    } catch {
      finish(undefined, new Error('Could not start the microphone. Check permissions and hold the card again.'));
    }
  })();

  return { audio, stop, abort: () => finish() };
}
