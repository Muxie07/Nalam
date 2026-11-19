import { describe, expect, it } from 'vitest';
import {
  decryptTrialState,
  encryptTrialState,
  type TrialState,
} from '../../supabase/functions/_shared/trial-state';

const key = btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(32))));
const state: TrialState = {
  exp: Date.now() + 900_000,
  turnId: '75b6ac8e-64ec-4a60-a56b-d34a87dd0504',
  turn: 2,
  consent: 'given',
  turns: [{ role: 'user', text: 'காய்ச்சல்' }],
};

describe('encrypted Trial Mode state', () => {
  it('round-trips state and produces a fresh IV for each encryption', async () => {
    const first = await encryptTrialState(state, 'CA123', key);
    const second = await encryptTrialState(state, 'CA123', key);
    expect(first.split('.')[0]).not.toBe(second.split('.')[0]);
    expect(await decryptTrialState(first, 'CA123', key)).toEqual(state);
    expect(first).not.toContain('காய்ச்சல்');
  });
  it('rejects tampering, wrong SID, wrong key, malformed and expired state', async () => {
    const token = await encryptTrialState(state, 'CA123', key);
    await expect(decryptTrialState(token, 'CA999', key)).rejects.toThrow();
    await expect(decryptTrialState(token, 'CA123', `${key}x`)).rejects.toThrow();
    const [iv, cipher] = token.split('.');
    await expect(
      decryptTrialState(`${iv}.${cipher[0] === 'A' ? 'B' : 'A'}${cipher.slice(1)}`, 'CA123', key),
    ).rejects.toThrow();
    await expect(decryptTrialState('bad', 'CA123', key)).rejects.toThrow();
    const expired = await encryptTrialState({ ...state, exp: 1 }, 'CA123', key);
    await expect(decryptTrialState(expired, 'CA123', key)).rejects.toThrow('trial_state_expired');
  });
});
