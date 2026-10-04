const MULAW_BIAS = 0x84;
const MULAW_CLIP = 32635;

export function decodeMulaw(input: Uint8Array): Int16Array {
  const output = new Int16Array(input.length);
  for (let index = 0; index < input.length; index += 1) {
    const value = ~input[index] & 0xff;
    const sign = value & 0x80;
    const exponent = (value >> 4) & 0x07;
    const mantissa = value & 0x0f;
    const magnitude = (((mantissa << 3) + MULAW_BIAS) << exponent) - MULAW_BIAS;
    output[index] = sign ? -magnitude : magnitude;
  }
  return output;
}

export function encodeMulaw(input: Int16Array): Uint8Array {
  const output = new Uint8Array(input.length);
  for (let index = 0; index < input.length; index += 1) {
    const sample = input[index];
    const sign = sample < 0 ? 0x80 : 0;
    let magnitude = Math.min(Math.abs(sample), MULAW_CLIP) + MULAW_BIAS;
    let exponent = 7;
    for (let mask = 0x4000; exponent > 0 && (magnitude & mask) === 0; exponent -= 1) {
      mask >>= 1;
    }
    const mantissa = (magnitude >> (exponent + 3)) & 0x0f;
    output[index] = ~(sign | (exponent << 4) | mantissa) & 0xff;
  }
  return output;
}

export function upsample8to16(input: Int16Array): Int16Array {
  const output = new Int16Array(input.length * 2);
  for (let index = 0; index < input.length; index += 1) {
    const current = input[index];
    const next = input[index + 1] ?? current;
    output[index * 2] = current;
    output[index * 2 + 1] = Math.trunc((current + next) / 2);
  }
  return output;
}

export function downsample24to8(input: Int16Array, frameSamples = 160): Int16Array {
  if (!Number.isInteger(frameSamples) || frameSamples < 1) {
    throw new RangeError('frameSamples must be a positive integer.');
  }
  const sampleCount = Math.floor(input.length / 3);
  if (sampleCount === 0) return new Int16Array();
  const paddedCount = Math.ceil(sampleCount / frameSamples) * frameSamples;
  const output = new Int16Array(paddedCount);
  for (let index = 0; index < sampleCount; index += 1) output[index] = input[index * 3];
  return output;
}

export function bytesToPcm16(input: Uint8Array): Int16Array {
  if (input.byteLength % 2 !== 0) throw new RangeError('PCM16 byte input must be even-length.');
  const view = new DataView(input.buffer, input.byteOffset, input.byteLength);
  const output = new Int16Array(input.byteLength / 2);
  for (let index = 0; index < output.length; index += 1) {
    output[index] = view.getInt16(index * 2, true);
  }
  return output;
}

export function pcm16ToBytes(input: Int16Array): Uint8Array {
  const output = new Uint8Array(input.length * 2);
  const view = new DataView(output.buffer);
  for (let index = 0; index < input.length; index += 1)
    view.setInt16(index * 2, input[index], true);
  return output;
}

export function convertTwilioAudio(input: Uint8Array): Uint8Array {
  return pcm16ToBytes(upsample8to16(decodeMulaw(input)));
}

export function convertModelAudio(input: Uint8Array): Uint8Array {
  return encodeMulaw(downsample24to8(bytesToPcm16(input)));
}
