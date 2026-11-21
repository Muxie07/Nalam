import type { SupabaseRest } from './database.ts';

export type ProviderTerminalStatus = 'no_answer' | 'failed' | 'completed';

/** Maps a Twilio CallStatus to the terminal status NALAM stores, or null if not terminal. */
export function terminalStatusFor(providerStatus: string): ProviderTerminalStatus | null {
  if (providerStatus === 'no-answer' || providerStatus === 'busy' || providerStatus === 'canceled')
    return 'no_answer';
  if (providerStatus === 'failed') return 'failed';
  if (providerStatus === 'completed') return 'completed';
  return null;
}

/**
 * Applies a provider terminal status only while the call is still `active`.
 * The relay records the real outcome (including failures) first; a later provider
 * callback must never overwrite it.
 */
export async function applyProviderStatus(
  db: SupabaseRest,
  callId: string,
  providerStatus: string,
  endedAt: string,
): Promise<ProviderTerminalStatus | null> {
  const status = terminalStatusFor(providerStatus);
  if (!status) return null;
  await db.update(
    'calls',
    { id: `eq.${callId}`, status: 'eq.active' },
    { status, ended_at: endedAt },
  );
  return status;
}
