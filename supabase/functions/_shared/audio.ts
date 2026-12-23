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

/**
 * Low-pass filter for the model's 24 kHz voice before it is cut to 8 kHz: 31-tap windowed sinc
 * (Hamming), cut-off 3.6 kHz. Flat to 3 kHz (-1 dB), -4 dB at 3.4 kHz, at least -29 dB from
 * 4.6 kHz and about -58 dB from 5 kHz, so sounds above the phone band no longer fold back into
 * it as hiss. Without it 4-12 kHz energy aliased into the call.
 */
const LOW_PASS_TAPS = 31;
const LOW_PASS = (() => {
  const cutoff = 3_600 / 24_000;
  const middle = (LOW_PASS_TAPS - 1) / 2;
  const taps = Array.from({ length: LOW_PASS_TAPS }, (_, n) => {
    const m = n - middle;
    const sinc = m === 0 ? 2 * cutoff : Math.sin(2 * Math.PI * cutoff * m) / (Math.PI * m);
    return sinc * (0.54 - 0.46 * Math.cos((2 * Math.PI * n) / (LOW_PASS_TAPS - 1)));
  });
  const gain = taps.reduce((sum, tap) => sum + tap, 0);
  return Float64Array.from(taps, (tap) => tap / gain);
})();

/**
 * 24 kHz -> 8 kHz for one stream of model audio: low-pass, then every third sample. It keeps the
 * last samples and the position of the next output between chunks, so a stream cut into chunks
 * of any size comes out exactly as it would in one piece (no clicks at the joins). Only the
 * output samples are computed: 31 multiplications each, about 250,000 per second of speech.
 */
export class ModelAudioDownsampler {
  private history = new Float64Array(LOW_PASS_TAPS - 1);
  /** Input samples to skip at the start of the next chunk before the next output sample. */
  private skip = 0;

  process(input: Int16Array): Int16Array {
    const past = this.history.length;
    const samples = new Float64Array(past + input.length);
    samples.set(this.history);
    samples.set(input, past);
    const output = new Int16Array(Math.max(0, Math.ceil((input.length - this.skip) / 3)));
    let index = this.skip;
    for (let out = 0; out < output.length; out += 1, index += 3) {
      const newest = past + index;
      let sum = 0;
      for (let tap = 0; tap < LOW_PASS_TAPS; tap += 1) sum += LOW_PASS[tap] * samples[newest - tap];
      output[out] = Math.max(-32_768, Math.min(32_767, Math.round(sum)));
    }
    this.skip = index - input.length;
    this.history = samples.slice(samples.length - past);
    return output;
  }
}

/**
 * 24 kHz model audio to 8 kHz, padded with silence to whole frames. With a downsampler (one per
 * call) the audio is low-pass filtered first; without one every third sample is kept as is.
 */
export function downsample24to8(
  input: Int16Array,
  frameSamples = 160,
  downsampler?: ModelAudioDownsampler,
): Int16Array {
  if (!Number.isInteger(frameSamples) || frameSamples < 1) {
    throw new RangeError('frameSamples must be a positive integer.');
  }
  const decimated = downsampler
    ? downsampler.process(input)
    : Int16Array.from({ length: Math.floor(input.length / 3) }, (_, index) => input[index * 3]);
  if (decimated.length === 0) return new Int16Array();
  const output = new Int16Array(Math.ceil(decimated.length / frameSamples) * frameSamples);
  output.set(decimated);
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

export function convertModelAudio(
  input: Uint8Array,
  downsampler?: ModelAudioDownsampler,
): Uint8Array {
  return encodeMulaw(downsample24to8(bytesToPcm16(input), 160, downsampler));
}
