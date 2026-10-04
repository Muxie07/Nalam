import { describe, expect, it } from 'vitest';
import {
  bytesToPcm16,
  convertModelAudio,
  convertTwilioAudio,
  decodeMulaw,
  downsample24to8,
  encodeMulaw,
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

  it('uses little-endian PCM and composes the Twilio/model frame conversions', () => {
    expect([...bytesToPcm16(Uint8Array.from([0x34, 0x12]))]).toEqual([0x1234]);
    expect([...pcm16ToBytes(Int16Array.from([-2]))]).toEqual([0xfe, 0xff]);
    expect(convertTwilioAudio(Uint8Array.from([0xff, 0x80]))).toHaveLength(8);
    expect(convertModelAudio(pcm16ToBytes(new Int16Array(480)))).toHaveLength(160);
  });
});
