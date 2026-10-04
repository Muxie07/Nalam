import { encodeMulaw } from '../supabase/functions/_shared/audio';

export function syntheticMuLawFrames(frameCount = 8): Uint8Array[] {
  if (!Number.isInteger(frameCount) || frameCount < 1) {
    throw new RangeError('frameCount must be a positive integer.');
  }
  const frames: Uint8Array[] = [];
  for (let frame = 0; frame < frameCount; frame += 1) {
    const pcm = new Int16Array(160);
    for (let sample = 0; sample < pcm.length; sample += 1) {
      const absoluteSample = frame * pcm.length + sample;
      pcm[sample] = Math.round(Math.sin((2 * Math.PI * 440 * absoluteSample) / 8_000) * 2_000);
    }
    frames.push(encodeMulaw(pcm));
  }
  return frames;
}
