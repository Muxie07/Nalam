import { describe, expect, it } from 'vitest';
import {
  claimTrialTurn,
  completeTrialTurn,
} from '../../supabase/functions/_shared/trial-idempotency';
import {
  decryptTrialResult,
  encryptTrialResult,
} from '../../supabase/functions/_shared/trial-state';

const callSid = `CA${'a'.repeat(32)}`;
const turnId = '75b6ac8e-64ec-4a60-a56b-d34a87dd0504';
const key = btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(32))));

describe('Trial Mode claim and cached result binding', () => {
  it('uses RPC claim before completion and rejects stale or mismatched cached responses', async () => {
    const calls: string[] = [];
    const client = {
      rpc: async <T>(name: string, args: Record<string, unknown>) => {
        calls.push(name);
        if (name === 'claim_trial_gather_turn')
          return [
            { result: 'claimed', active_claim: args.p_claim_token, encrypted_result: null },
          ] as T;
        if (name === 'complete_trial_gather_turn') return true as T;
        throw new Error('unexpected_rpc');
      },
    };
    const claim = await claimTrialTurn(client, callSid, turnId, Date.now() + 60_000);
    expect(claim.result).toBe('claimed');
    const cached = await encryptTrialResult(
      '<Response><Say>ok</Say></Response>',
      callSid,
      turnId,
      key,
    );
    await completeTrialTurn(client, callSid, turnId, claim.active_claim!, cached);
    expect(calls).toEqual(['claim_trial_gather_turn', 'complete_trial_gather_turn']);
    await expect(decryptTrialResult(cached, `${callSid}X`, turnId, key)).rejects.toThrow();
    await expect(
      decryptTrialResult(cached, callSid, 'f5b6ac8e-64ec-4a60-a56b-d34a87dd0504', key),
    ).rejects.toThrow();
  });
  it('does not treat a failed database claim as acquired', async () => {
    const client = {
      rpc: async () => {
        throw new Error('db_down');
      },
    };
    await expect(claimTrialTurn(client, callSid, turnId, Date.now() + 60_000)).rejects.toThrow(
      'db_down',
    );
  });
});
