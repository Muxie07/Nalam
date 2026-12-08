/**
 * Noise removal for caller audio with RNNoise (a small recurrent network, open source).
 *
 * RNNoise works on 10 ms frames of 48 kHz audio. Phone audio reaches here as 16 kHz PCM16, so each
 * frame is upsampled by 3 (linear), cleaned, and brought back to 16 kHz by averaging each group of
 * three samples (a simple low-pass, so nothing RNNoise adds above 8 kHz folds back as noise).
 *
 * It costs about 1.2 ms of CPU per 10 ms of speech (silence is nearly free), which is too much for
 * Supabase Edge Functions but fine on an always-on server such as Cloud Run (docs/CLOUD_RUN.md).
 * Unlike the noise gate, it removes steady noise (fans, traffic, hiss) while the caller talks. It
 * cannot remove other people's voices, such as a TV.
 */

/** The part of an RNNoise state this module needs; `processFrame` cleans the frame in place. */
export interface DenoiseState {
  processFrame(frame: Float32Array): number;
  destroy?(): void;
}

/** The RNNoise package (`@shiguredo/rnnoise-wasm`): WASM is embedded, nothing else to fetch. */
export interface RnnoiseModule {
  Rnnoise: { load(): Promise<{ createDenoiseState(): DenoiseState & { destroy(): void } }> };
}

/**
 * Loads RNNoise once per server and returns a factory for one noise remover per call. The
 * importer is passed in so the Deno server can use an `npm:` import and Node tests a package one.
 */
export async function loadRnnoise(importer: () => Promise<RnnoiseModule>) {
  // The package is built for browsers and checks for `window` before loading.
  const global = globalThis as { window?: unknown };
  global.window ??= globalThis;
  const rnnoise = await (await importer()).Rnnoise.load();
  return () => {
    const state = rnnoise.createDenoiseState();
    return { clean: createDenoiser(state), close: () => state.destroy() };
  };
}

/** 48 kHz samples per RNNoise frame (10 ms). */
const FRAME_48K = 480;
/** 16 kHz samples per RNNoise frame. */
const FRAME_16K = FRAME_48K / 3;

/**
 * Returns a function that cleans 16 kHz PCM16 little-endian audio. Input of any length is
 * accepted; output has the same length and lags the input by at most one 10 ms frame.
 */
export function createDenoiser(state: DenoiseState): (pcm: Uint8Array) => Uint8Array {
  const frame = new Float32Array(FRAME_48K);
  const pending: number[] = [];
  const ready: number[] = [];
  let previous = 0;

  const cleanOneFrame = (samples: number[]) => {
    for (let i = 0; i < FRAME_16K; i += 1) {
      const next = samples[i];
      // Three 48 kHz samples between the previous and this 16 kHz sample.
      frame[i * 3] = previous + (next - previous) / 3;
      frame[i * 3 + 1] = previous + ((next - previous) * 2) / 3;
      frame[i * 3 + 2] = next;
      previous = next;
    }
    state.processFrame(frame);
    for (let i = 0; i < FRAME_16K; i += 1)
      ready.push((frame[i * 3] + frame[i * 3 + 1] + frame[i * 3 + 2]) / 3);
  };

  return (pcm: Uint8Array) => {
    const count = Math.floor(pcm.length / 2);
    const view = new DataView(pcm.buffer, pcm.byteOffset, count * 2);
    for (let i = 0; i < count; i += 1) pending.push(view.getInt16(i * 2, true));
    while (pending.length >= FRAME_16K) cleanOneFrame(pending.splice(0, FRAME_16K));
    const out = new Uint8Array(count * 2);
    const outView = new DataView(out.buffer);
    // Until the first frame is cleaned, the start is silence of the same length.
    const start = Math.max(0, count - ready.length);
    const taken = ready.splice(0, count - start);
    taken.forEach((value, i) =>
      outView.setInt16((start + i) * 2, Math.max(-32768, Math.min(32767, Math.round(value))), true),
    );
    return out;
  };
}
