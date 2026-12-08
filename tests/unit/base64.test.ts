import { describe, expect, it } from 'vitest';
import { decodeBase64, encodeBase64 } from '../../supabase/functions/_shared/base64';

describe('fast base64', () => {
  it('matches the standard encoding for every length remainder and round-trips', () => {
    for (const length of [0, 1, 2, 3, 4, 5, 160, 640, 641, 642, 3_200]) {
      const bytes = Uint8Array.from({ length }, (_, i) => (i * 97 + length) & 255);
      const encoded = encodeBase64(bytes);
      expect(encoded).toBe(Buffer.from(bytes).toString('base64'));
      expect([...decodeBase64(encoded)]).toEqual([...bytes]);
    }
  });
});
