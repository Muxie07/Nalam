export type TrialClaim = {
  result:
    'claimed' | 'processing' | 'outcome_unknown' | 'completed' | 'expired' | 'failed' | 'missing';
  active_claim: string | null;
  encrypted_result: string | null;
};
export interface RpcClient {
  rpc<T>(name: string, args: Record<string, unknown>): Promise<T>;
}

export async function claimTrialTurn(
  db: RpcClient,
  callSid: string,
  turnId: string,
  expiresAt: number,
): Promise<TrialClaim> {
  if (
    !/^CA[\da-f]{32}$/i.test(callSid) ||
    !/^[\da-f-]{36}$/i.test(turnId) ||
    !Number.isSafeInteger(expiresAt) ||
    expiresAt <= Date.now()
  )
    throw new Error('trial_turn_invalid');
  const claimToken = crypto.randomUUID();
  const rows = await db.rpc<TrialClaim[]>('claim_trial_gather_turn', {
    p_call_sid: callSid,
    p_turn_id: turnId,
    p_expires_at: new Date(expiresAt).toISOString(),
    p_claim_token: claimToken,
  });
  const claim = rows[0];
  if (
    !claim ||
    ![
      'claimed',
      'processing',
      'outcome_unknown',
      'completed',
      'expired',
      'failed',
      'missing',
    ].includes(claim.result)
  )
    throw new Error('trial_claim_invalid_result');
  if (claim.result === 'claimed' && claim.active_claim !== claimToken)
    throw new Error('trial_claim_fencing_invalid');
  return claim;
}

export async function startTrialTurn(
  db: RpcClient,
  callSid: string,
  turnId: string,
  claimToken: string,
): Promise<void> {
  const started = await db.rpc<boolean>('start_trial_gather_turn', {
    p_call_sid: callSid,
    p_turn_id: turnId,
    p_claim_token: claimToken,
  });
  if (!started) throw new Error('trial_turn_start_lost_claim');
}

export async function completeTrialTurn(
  db: RpcClient,
  callSid: string,
  turnId: string,
  claimToken: string,
  encryptedResult: string,
): Promise<void> {
  const done = await db.rpc<boolean>('complete_trial_gather_turn', {
    p_call_sid: callSid,
    p_turn_id: turnId,
    p_claim_token: claimToken,
    p_encrypted_result: encryptedResult,
  });
  if (!done) throw new Error('trial_turn_completion_lost_claim');
}

export async function failTrialTurn(
  db: RpcClient,
  callSid: string,
  turnId: string,
  claimToken: string,
): Promise<void> {
  await db.rpc<boolean>('fail_trial_gather_turn', {
    p_call_sid: callSid,
    p_turn_id: turnId,
    p_claim_token: claimToken,
  });
}
