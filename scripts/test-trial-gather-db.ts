import { spawnSync } from 'node:child_process';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';

const callId = '88888888-8888-4888-8888-888888888888';
const callSid = `CA${'a'.repeat(32)}`;
const turnId = '11111111-1111-4111-8111-111111111111';
const tokenA = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const tokenB = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const fixtureEmail = 'trial-gather-db-test@example.invalid';

type ClaimRow = {
  result: string;
  active_claim: string | null;
  encrypted_result: string | null;
};

function runNpx(args: string[], inherit = false): string {
  const command = process.platform === 'win32' ? 'npx.cmd' : 'npx';
  const result = spawnSync(command, args, {
    encoding: 'utf8',
    shell: process.platform === 'win32',
    windowsHide: true,
    timeout: 20_000,
    env: { ...process.env, SUPABASE_TELEMETRY_DISABLED: '1' },
    stdio: inherit ? 'inherit' : 'pipe',
  });
  if (result.error || result.status !== 0) {
    // Never echo the captured CLI environment: it contains local secret keys.
    if (result.error?.name === 'TimeoutError' || result.error?.message.includes('timed out')) {
      throw new Error('Local Supabase status timed out; start the local Supabase stack and retry.');
    }
    throw new Error(
      `npx ${args.join(' ')} failed; local status output was withheld to protect credentials.`,
    );
  }
  return inherit ? '' : (result.stdout ?? '');
}

function parseLocalStatus(raw: string): Map<string, string> {
  const values = new Map<string, string>();
  for (const line of raw.split(/\r?\n/)) {
    const match = line.match(/^(?:export\s+)?([A-Z][A-Z0-9_]*)=(.*)$/);
    if (!match) continue;
    const [, name, encodedValue] = match;
    const value = encodedValue.replace(/^(['"])(.*)\1$/, '$2');
    if (['API_URL', 'SUPABASE_URL', 'SERVICE_ROLE_KEY', 'SECRET_KEY'].includes(name)) {
      values.set(name, value);
    }
  }
  return values;
}

function isLoopbackApiUrl(value: string | undefined): value is string {
  if (!value) return false;
  try {
    const url = new URL(value);
    return (
      url.protocol === 'http:' && ['127.0.0.1', 'localhost', '[::1]', '::1'].includes(url.hostname)
    );
  } catch {
    return false;
  }
}

async function removeStaleFixture(client: SupabaseClient): Promise<void> {
  // The call ID is reserved for this local test. Clean it even if a previous
  // interrupted run removed the auth user but left the call behind.
  const { error: callDeleteError } = await client.from('calls').delete().eq('id', callId);
  if (callDeleteError) throw new Error('Could not remove stale local call fixture.');
  const { data: users, error: listError } = await client.auth.admin.listUsers({
    page: 1,
    perPage: 1000,
  });
  if (listError) throw new Error('Could not inspect local test user fixture.');
  const stale = users.users.find((user) => user.email === fixtureEmail);
  if (stale) {
    const { error: userDeleteError } = await client.auth.admin.deleteUser(stale.id);
    if (userDeleteError) throw new Error('Could not remove stale local auth fixture.');
  }
}

async function cleanup(client: SupabaseClient, userId: string | undefined): Promise<void> {
  const { error: callDeleteError } = await client.from('calls').delete().eq('id', callId);
  if (callDeleteError) throw new Error('Could not clean up local Trial Gather call fixture.');
  if (userId) {
    const { error: userDeleteError } = await client.auth.admin.deleteUser(userId);
    if (userDeleteError) throw new Error('Could not clean up local Trial Gather auth fixture.');
  }
}

async function main(): Promise<void> {
  let localEnv: Map<string, string>;
  try {
    // `--env` is not a status flag. Supabase CLI exposes these values through
    // its supported `--output env` format; keep the output in memory only.
    localEnv = parseLocalStatus(runNpx(['supabase', 'status', '--output', 'env']));
  } catch {
    throw new Error(
      'Could not read local Supabase status environment; no credentials were displayed.',
    );
  }
  const apiUrl = localEnv.get('API_URL') ?? localEnv.get('SUPABASE_URL');
  const serviceRoleKey = localEnv.get('SERVICE_ROLE_KEY') ?? localEnv.get('SECRET_KEY');
  if (!isLoopbackApiUrl(apiUrl) || !serviceRoleKey)
    throw new Error('Local Supabase status did not provide local API credentials.');

  const client = createClient(apiUrl, serviceRoleKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
  let testUserId: string | undefined;
  try {
    await removeStaleFixture(client);
    const { data: created, error: createError } = await client.auth.admin.createUser({
      email: fixtureEmail,
      password: `${crypto.randomUUID()}Aa1!`,
      email_confirm: true,
    });
    if (createError || !created.user)
      throw new Error('Could not create local Trial Gather test user.');
    testUserId = created.user.id;

    const { error: insertError } = await client.from('calls').insert({
      id: callId,
      call_sid: callSid,
      status: 'active',
      user_id: testUserId,
    });
    if (insertError)
      throw new Error(
        `Could not create local Trial Gather call fixture (database error ${insertError.code ?? 'unknown'}).`,
      );

    const expiresAt = new Date(Date.now() + 10 * 60_000).toISOString();
    const makeClaim = (claimToken: string) =>
      client.rpc('claim_trial_gather_turn', {
        p_call_sid: callSid,
        p_turn_id: turnId,
        p_expires_at: expiresAt,
        p_claim_token: claimToken,
      });
    const [a, b] = await Promise.all([makeClaim(tokenA), makeClaim(tokenB)]);
    if (a.error || b.error) throw new Error('A local concurrent claim RPC failed.');
    const rowsA = a.data as ClaimRow[];
    const rowsB = b.data as ClaimRow[];
    const replies = [rowsA[0], rowsB[0]];
    const claimed = replies.filter((row) => row?.result === 'claimed');
    const processing = replies.filter((row) => row?.result === 'processing');
    if (claimed.length !== 1 || processing.length !== 1 || claimed[0].active_claim === null)
      throw new Error('Concurrent claims did not produce exactly one owner.');

    const { data: turn, error: turnError } = await client
      .from('trial_gather_turns')
      .select('status,claim_token,lease_until,encrypted_result')
      .eq('call_sid', callSid)
      .eq('turn_id', turnId)
      .single();
    if (
      turnError ||
      turn?.status !== 'processing' ||
      turn?.claim_token !== claimed[0].active_claim ||
      turn?.encrypted_result !== null
    )
      throw new Error('Persisted concurrent claim state did not match the RPC results.');

    console.log('Local concurrent claim race passed: one claimed, one processing.');
    runNpx(['supabase', 'test', 'db', '--local'], true);
  } finally {
    await cleanup(client, testUserId);
  }
}

main().catch((error: unknown) => {
  const message = error instanceof Error ? error.message : 'Local Trial Gather DB test failed.';
  console.error(message);
  process.exitCode = 1;
});
