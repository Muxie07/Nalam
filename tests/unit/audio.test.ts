import { describe, expect, it } from 'vitest';
import {
  bytesToPcm16,
  convertModelAudio,
  convertTwilioAudio,
  decodeMulaw,
  downsample24to8,
  encodeMulaw,
  ModelAudioDownsampler,
  pcm16ToBytes,
  upsample8to16,
} from '../../supabase/functions/_shared/audio';

describe('mu-law conversion', () => {
  it('decodes known ITU G.711 values', () => {
    expect([...decodeMulaw(Uint8Array.from([0xff, 0x7f, 0x80, 0x00]))]).toEqual([
      0, 0, 32124, -32124,
    ]);
  });

  it('encodes known PCM values', () => {
    expect([...encodeMulaw(Int16Array.from([0, -32124, 32124]))]).toEqual([0xff, 0x00, 0x80]);
  });

  it('round-trips every mu-law code to an equivalent decoded sample', () => {
    const input = Uint8Array.from({ length: 256 }, (_, index) => index);
    const decoded = decodeMulaw(input);
    const decodedAgain = decodeMulaw(encodeMulaw(decoded));
    for (let index = 0; index < input.length; index += 1) {
      expect(Math.abs(decoded[index] - decodedAgain[index])).toBeLessThanOrEqual(0);
    }
  });
});

describe('sample rate conversion', () => {
  it('linearly interpolates upsampled samples and repeats the final sample', () => {
    expect([...upsample8to16(Int16Array.from([0, 1000, 2000]))]).toEqual([
      0, 500, 1000, 1500, 2000, 2000,
    ]);
  });

  it('decimates each third model sample and pads to complete 160-sample frames', () => {
    const samples = Int16Array.from({ length: 480 }, (_, index) => index);
    const result = downsample24to8(samples);
    expect(result).toHaveLength(160);
    expect(result[0]).toBe(0);
    expect(result[159]).toBe(477);
    expect(downsample24to8(Int16Array.from([11, 12, 13])).length).toBe(160);
    expect([...downsample24to8(Int16Array.from([11, 12, 13]))].slice(0, 2)).toEqual([11, 0]);
    expect(() => downsample24to8(new Int16Array(), 0)).toThrow(RangeError);
  });

  it('filters before decimating: a 6 kHz tone is removed, a 1 kHz tone kept', () => {
    const tone = (hz: number) =>
      Int16Array.from({ length: 4_800 }, (_, i) =>
        Math.round(10_000 * Math.sin((2 * Math.PI * hz * i) / 24_000)),
      );
    const rms = (samples: Int16Array) =>
      // Skip the filter's start-up (its 31-sample memory starts as silence).
      Math.sqrt(samples.slice(20).reduce((sum, s) => sum + s * s, 0) / (samples.length - 20));
    const kept = rms(downsample24to8(tone(1_000), 160, new ModelAudioDownsampler()));
    const removed = rms(downsample24to8(tone(6_000), 160, new ModelAudioDownsampler()));
    expect(kept).toBeGreaterThan(0.95 * (10_000 / Math.SQRT2));
    // Without the filter 6 kHz folds onto 2 kHz at full strength; with it, about -59 dB.
    expect(rms(downsample24to8(tone(6_000)))).toBeGreaterThan(5_000);
    expect(removed).toBeLessThan(30);
  });

  it('gives the same output streamed in uneven chunks as in one piece (no clicks)', () => {
    const input = Int16Array.from({ length: 2_000 }, (_, i) =>
      Math.round(8_000 * Math.sin(i / 7) + 3_000 * Math.sin(i / 2)),
    );
    const whole = new ModelAudioDownsampler().process(input);
    const streamed = new ModelAudioDownsampler();
    const parts: number[] = [];
    for (let at = 0, size = 1; at < input.length; at += size, size = (size * 7) % 97 || 5)
      parts.push(...streamed.process(input.subarray(at, at + size)));
    expect(parts).toEqual([...whole]);
    expect(whole.length).toBe(Math.ceil(input.length / 3));
  });

  it('uses little-endian PCM and composes the Twilio/model frame conversions', () => {
    expect([...bytesToPcm16(Uint8Array.from([0x34, 0x12]))]).toEqual([0x1234]);
    expect([...pcm16ToBytes(Int16Array.from([-2]))]).toEqual([0xfe, 0xff]);
    expect(convertTwilioAudio(Uint8Array.from([0xff, 0x80]))).toHaveLength(8);
    expect(convertModelAudio(pcm16ToBytes(new Int16Array(480)))).toHaveLength(160);
    expect(
      convertModelAudio(pcm16ToBytes(new Int16Array(480)), new ModelAudioDownsampler()),
    ).toHaveLength(160);
  });
});
