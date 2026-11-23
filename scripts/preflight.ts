/**
 * Read-only pre-flight check before the first real call. It never places a call and never
 * prints secret values.
 *
 *   npx tsx --env-file=.env scripts/preflight.ts              # offline checks only
 *   npx tsx --env-file=.env scripts/preflight.ts --all        # plus Deepgram, Supabase, Twilio
 *   flags: --deepgram  --supabase  --twilio
 */
import { Buffer } from 'node:buffer';
import process from 'node:process';
import { WebSocket } from 'ws';
import { isValidGeminiApiKey } from '../supabase/functions/_shared/env.ts';
import { readFileSync } from 'node:fs';
import { isE164 } from '../supabase/functions/_shared/telephony.ts';

type Level = 'PASS' | 'WARN' | 'FAIL';
const results: Array<{ level: Level; name: string; detail: string }> = [];
const record = (level: Level, name: string, detail = '') => {
  results.push({ level, name, detail });
};
const env = (name: string): string => process.env[name]?.trim() ?? '';
const args = new Set(process.argv.slice(2));
const all = args.has('--all');

const DEEPGRAM_AGENT_URL = 'wss://agent.deepgram.com/v1/agent/converse';
/** The reference Settings message, read from the unmodified reference config.json. */
const agentConfig = () => readFileSync('services/deepgram-voice-agent/config.json', 'utf-8');

function keyKind(key: string): string {
  if (key.startsWith('sb_secret_')) return 'sb_secret key';
  if (/^eyJ[\w-]+\.[\w-]+\.[\w-]+$/.test(key)) return 'JWT service_role key';
  return 'unrecognised format';
}

function offlineChecks(): void {
  if (isValidGeminiApiKey(env('GEMINI_API_KEY')))
    record('PASS', 'GEMINI_API_KEY', 'present (post-call analysis only)');
  else record('WARN', 'GEMINI_API_KEY', 'missing: post-call analysis will be unavailable');

  if (env('DEEPGRAM_API_KEY').length >= 16) record('PASS', 'DEEPGRAM_API_KEY', 'present');
  else record('FAIL', 'DEEPGRAM_API_KEY', 'missing (the live call bridge needs it)');

  const secret = env('STREAM_SIGNING_SECRET');
  if (!secret)
    record('FAIL', 'STREAM_SIGNING_SECRET', 'unset (would fall back to the service key)');
  else if (secret === env('SUPABASE_SERVICE_ROLE_KEY'))
    record('FAIL', 'STREAM_SIGNING_SECRET', 'must differ from the service-role key');
  else if (secret.length < 32)
    record('WARN', 'STREAM_SIGNING_SECRET', 'shorter than 32 characters');
  else record('PASS', 'STREAM_SIGNING_SECRET', 'set');

  if (/^https:\/\/[a-z0-9-]+\.supabase\.co$/.test(env('SUPABASE_URL')))
    record('PASS', 'SUPABASE_URL', 'hosted project URL');
  else record('WARN', 'SUPABASE_URL', 'not a hosted *.supabase.co URL (fine for local only)');

  const service = env('SUPABASE_SERVICE_ROLE_KEY');
  if (service) record('PASS', 'SUPABASE_SERVICE_ROLE_KEY', keyKind(service));
  else record('FAIL', 'SUPABASE_SERVICE_ROLE_KEY', 'missing');

  const authMethod = env('DEEPGRAM_AUTH_METHOD') || 'header';
  if (authMethod === 'header' || authMethod === 'subprotocol')
    record(
      'PASS',
      'DEEPGRAM_AUTH_METHOD',
      `${authMethod} (set it to the method that passes --deepgram)`,
    );
  else record('FAIL', 'DEEPGRAM_AUTH_METHOD', 'must be header or subprotocol');

  if (/^wss:\/\/.+/.test(env('DEEPGRAM_STREAM_URL')))
    record('PASS', 'DEEPGRAM_STREAM_URL', 'wss URL of the voice-agent service');
  else
    record(
      'FAIL',
      'DEEPGRAM_STREAM_URL',
      'must be the public wss:// URL of services/deepgram-voice-agent',
    );

  if (/^https:\/\/.+\/functions\/v1$/.test(env('PUBLIC_BASE_URL')))
    record('PASS', 'PUBLIC_BASE_URL', 'https, ends with /functions/v1, no trailing slash');
  else record('FAIL', 'PUBLIC_BASE_URL', 'must be https://<ref>.supabase.co/functions/v1');

  if (/^AC[0-9a-f]{32}$/i.test(env('TWILIO_ACCOUNT_SID')))
    record('PASS', 'TWILIO_ACCOUNT_SID', 'format ok');
  else record('FAIL', 'TWILIO_ACCOUNT_SID', 'missing or malformed');

  if (env('TWILIO_AUTH_TOKEN')) record('PASS', 'TWILIO_AUTH_TOKEN', 'present');
  else record('FAIL', 'TWILIO_AUTH_TOKEN', 'missing');

  if (isE164(env('TWILIO_PHONE_NUMBER'))) record('PASS', 'TWILIO_PHONE_NUMBER', 'E.164');
  else record('FAIL', 'TWILIO_PHONE_NUMBER', 'missing or not E.164');

  if (env('MOCK_MODE') === 'false') record('PASS', 'MOCK_MODE', 'false (live)');
  else record('FAIL', 'MOCK_MODE', 'must be exactly "false" for live calls');
}

async function checkDeepgramMethod(method: 'header' | 'subprotocol'): Promise<void> {
  const key = env('DEEPGRAM_API_KEY');
  const name = `Deepgram Voice Agent handshake (${method} auth)`;
  await new Promise<void>((resolve) => {
    const socket =
      method === 'header'
        ? new WebSocket(DEEPGRAM_AGENT_URL, { headers: { Authorization: `Token ${key}` } })
        : new WebSocket(DEEPGRAM_AGENT_URL, ['token', key]);
    const timer = setTimeout(() => {
      record('FAIL', name, 'no SettingsApplied within 10 s');
      socket.terminate();
      resolve();
    }, 10_000);
    socket.on('open', () => socket.send(agentConfig()));
    socket.on('message', (data: Buffer, isBinary: boolean) => {
      if (isBinary) return;
      const text = data.toString();
      if (text.includes('"SettingsApplied"')) {
        clearTimeout(timer);
        record('PASS', name, 'SettingsApplied received with the reference Settings message');
        socket.close();
        resolve();
      } else if (text.includes('"Error"')) {
        clearTimeout(timer);
        record('FAIL', name, text.slice(0, 300));
        socket.close();
        resolve();
      }
    });
    socket.on('unexpected-response', (_request, response) => {
      clearTimeout(timer);
      record('FAIL', name, `HTTP ${response.statusCode}`);
      resolve();
    });
    socket.on('close', (code: number, reason: Buffer) => {
      clearTimeout(timer);
      if (!results.some((item) => item.name === name))
        record('FAIL', name, `closed ${code} ${reason.toString().slice(0, 200)}`);
      resolve();
    });
    socket.on('error', (error: Error) => {
      clearTimeout(timer);
      if (!results.some((item) => item.name === name)) record('FAIL', name, error.message);
      resolve();
    });
  });
}

/** Opens a real Voice Agent session with each auth method so the working one is known. */
async function checkDeepgram(): Promise<void> {
  if (!env('DEEPGRAM_API_KEY')) {
    record('FAIL', 'Deepgram Voice Agent handshake', 'no key');
    return;
  }
  await checkDeepgramMethod('header');
  await checkDeepgramMethod('subprotocol');
}

async function checkSupabase(): Promise<void> {
  const url = env('SUPABASE_URL').replace(/\/$/, '');
  const key = env('SUPABASE_SERVICE_ROLE_KEY');
  if (!url || !key) {
    record('FAIL', 'Supabase checks', 'URL or service key missing');
    return;
  }
  const headers = { apikey: key, Authorization: `Bearer ${key}` };
  const dbName = 'database accepts the service key (apikey + Bearer)';
  const rest = await fetch(`${url}/rest/v1/calls?select=id&limit=1`, { headers }).catch(() => null);
  if (rest?.ok) record('PASS', dbName);
  else record('FAIL', dbName, `HTTP ${rest?.status ?? 'unreachable'}`);

  const base = env('PUBLIC_BASE_URL').replace(/\/$/, '');
  if (!base) return;
  const toolName = 'tool function accepts the service key';
  const tool = await fetch(`${base}/get-advisory`, {
    method: 'POST',
    headers: { ...headers, 'Content-Type': 'application/json' },
    body: JSON.stringify({ callId: '00000000-0000-4000-8000-000000000000', args: {} }),
  }).catch(() => null);
  if (tool?.status === 404)
    record(
      'PASS',
      toolName,
      'gateway and function auth passed (404 for the dummy call is expected)',
    );
  else if (tool?.status === 401 || tool?.status === 403)
    record(
      'FAIL',
      toolName,
      `HTTP ${tool.status}: rejected; redeploy with the updated config.toml`,
    );
  else record('WARN', toolName, `HTTP ${tool?.status ?? 'unreachable'}; is it deployed?`);
}

async function checkTwilio(): Promise<void> {
  const sid = env('TWILIO_ACCOUNT_SID');
  const auth = `Basic ${Buffer.from(`${sid}:${env('TWILIO_AUTH_TOKEN')}`).toString('base64')}`;
  const account = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${sid}.json`, {
    headers: { Authorization: auth },
  }).catch(() => null);
  if (!account?.ok) {
    record('FAIL', 'Twilio credentials', `HTTP ${account?.status ?? 'unreachable'}`);
    return;
  }
  const info = (await account.json()) as { type?: string; status?: string };
  record(info.status === 'active' ? 'PASS' : 'FAIL', 'Twilio account status', String(info.status));
  if (info.type === 'Full') record('PASS', 'Twilio account type', 'Full (upgraded)');
  else
    record(
      'FAIL',
      'Twilio account type',
      `${info.type}: <Stream> and recording are blocked on trial accounts`,
    );
  const from = env('TWILIO_PHONE_NUMBER');
  const numbers = await fetch(
    `https://api.twilio.com/2010-04-01/Accounts/${sid}/IncomingPhoneNumbers.json?PhoneNumber=${encodeURIComponent(from)}`,
    { headers: { Authorization: auth } },
  ).catch(() => null);
  const owned = numbers?.ok
    ? ((await numbers.json()) as { incoming_phone_numbers?: unknown[] }).incoming_phone_numbers
        ?.length
    : 0;
  if (owned) record('PASS', 'caller number owned by account');
  else
    record(
      'FAIL',
      'caller number owned by account',
      'TWILIO_PHONE_NUMBER not found on this account',
    );
}

offlineChecks();
if (all || args.has('--deepgram')) await checkDeepgram();
if (all || args.has('--supabase')) await checkSupabase();
if (all || args.has('--twilio')) await checkTwilio();

for (const item of results)
  console.log(`${item.level.padEnd(4)}  ${item.name}${item.detail ? ` - ${item.detail}` : ''}`);
const failed = results.filter((item) => item.level === 'FAIL').length;
console.log(`\n${failed ? `${failed} check(s) FAILED` : 'No failures'}. No calls were placed.`);
process.exit(failed ? 1 : 0);
