import { describe, expect, it } from 'vitest';
import {
  createDenoiser,
  loadRnnoise,
  type DenoiseState,
  type RnnoiseModule,
} from '../../supabase/functions/_shared/denoiser.ts';

const pcmBytes = (samples: number[]) => {
  const out = new Uint8Array(samples.length * 2);
  const view = new DataView(out.buffer);
  samples.forEach((s, i) => view.setInt16(i * 2, s, true));
  return out;
};
const samplesOf = (bytes: Uint8Array) =>
  Array.from({ length: bytes.length / 2 }, (_, i) =>
    new DataView(bytes.buffer, bytes.byteOffset).getInt16(i * 2, true),
  );
/** One 20 ms phone frame at 16 kHz: 320 samples. */
const frame = (value: (i: number) => number) =>
  pcmBytes(Array.from({ length: 320 }, (_, i) => Math.round(value(i))));

const passThrough: DenoiseState = { processFrame: () => 1 };
const silencer: DenoiseState = { processFrame: (f) => (f.fill(0), 0) };

describe('createDenoiser', () => {
  it('keeps the length of every 20 ms frame and adds no delay', () => {
    const clean = createDenoiser(passThrough);
    for (let n = 0; n < 5; n += 1) expect(clean(frame(() => 1000)).length).toBe(640);
  });

  it('returns the voice unchanged when nothing is removed', () => {
    const clean = createDenoiser(passThrough);
    clean(frame(() => 1000)); // settles the interpolation from 0 at the very start
    expect(new Set(samplesOf(clean(frame(() => 1000))))).toEqual(new Set([1000]));
    const wave = (i: number) => 8000 * Math.sin(i / 20);
    const out = samplesOf(clean(frame(wave)));
    const worst = Math.max(...out.slice(1).map((s, i) => Math.abs(s - wave(i + 1))));
    expect(worst).toBeLessThan(250); // small smoothing from the 3x resampling only
  });

  it('returns what the network leaves: silence when it removes everything', () => {
    const clean = createDenoiser(silencer);
    expect(samplesOf(clean(frame((i) => 5000 * Math.sin(i))))).toEqual(new Array(320).fill(0));
  });

  it('handles audio that does not fill whole frames, without losing samples', () => {
    const clean = createDenoiser(passThrough);
    const sizes = [100, 7, 300, 233];
    const outputs = sizes.map((n) => clean(pcmBytes(new Array(n).fill(2000))));
    expect(outputs.map((o) => o.length / 2)).toEqual(sizes);
    // 640 samples in: the first two chunks came out as silence while a frame filled up, and 107
    // cleaned samples are still queued for the next chunk. Nothing is dropped.
    const nonZero = outputs.flatMap(samplesOf).filter((s) => s !== 0).length;
    expect(nonZero).toBe(533);
    expect(samplesOf(clean(pcmBytes(new Array(107).fill(0)))).every((s) => s !== 0)).toBe(true);
  });
});

describe('loadRnnoise with the real network', () => {
  it('removes most of a steady hiss once it has heard it', async () => {
    const create = await loadRnnoise(
      () => import('@shiguredo/rnnoise-wasm') as unknown as Promise<RnnoiseModule>,
    );
    const rms = (s: number[]) => Math.sqrt(s.reduce((a, v) => a + v * v, 0) / s.length);
    let seed = 7;
    const noise = () => ((seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31 - 0.5) * 6000;

    const onlyNoise = create();
    let noiseOut: number[] = [];
    for (let n = 0; n < 150; n += 1) noiseOut = samplesOf(onlyNoise.clean(frame(noise)));
    onlyNoise.close();
    // After three seconds of steady hiss the network has learned it and removes most of it.
    expect(rms(noiseOut)).toBeLessThan(rms(samplesOf(frame(noise))) / 3);
  });
});
