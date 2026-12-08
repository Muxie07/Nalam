/**
 * Base64 for audio, about ten times cheaper in CPU than building a binary string for btoa.
 * Supabase Edge Functions allow roughly 2 s of CPU per call, and a live phone call was killed by
 * "CPU Time exceeded" after two minutes (2026-12-02); encoding audio was the largest cost.
 */
const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

/** Two output characters for every 12 input bits, as one little-endian 16-bit value. */
const PAIRS = (() => {
  const table = new Uint16Array(4096);
  const letters = new TextEncoder().encode(ALPHABET);
  for (let index = 0; index < 4096; index += 1)
    table[index] = letters[index >> 6] | (letters[index & 63] << 8);
  return table;
})();
const decoder = new TextDecoder();

export function encodeBase64(bytes: Uint8Array): string {
  const full = bytes.length - (bytes.length % 3);
  const out = new Uint16Array((full / 3) * 2);
  let at = 0;
  for (let index = 0; index < full; index += 3) {
    const n = (bytes[index] << 16) | (bytes[index + 1] << 8) | bytes[index + 2];
    out[at++] = PAIRS[n >> 12];
    out[at++] = PAIRS[n & 4095];
  }
  let text = decoder.decode(new Uint8Array(out.buffer));
  const rest = bytes.length - full;
  if (rest) {
    const n = (bytes[full] << 16) | ((rest === 2 ? bytes[full + 1] : 0) << 8);
    text +=
      ALPHABET[n >> 18] +
      ALPHABET[(n >> 12) & 63] +
      (rest === 2 ? ALPHABET[(n >> 6) & 63] : '=') +
      '=';
  }
  return text;
}

export function decodeBase64(encoded: string): Uint8Array {
  const binary = atob(encoded);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
  return bytes;
}
