/**
 * Read-only pre-flight check before the first real call. It never places a call and never
 * prints secret values.
 *
 *   npx tsx --env-file=.env scripts/preflight.ts              # offline checks only
 *   npx tsx --env-file=.env scripts/preflight.ts --all        # plus Gemini, Supabase, Twilio
 *   flags: --gemini  --supabase  --twilio
 */
import { Buffer } from 'node:buffer';
import process from 'node:process';
import { WebSocket } from 'ws';
import { isValidGeminiApiKey } from '../supabase/functions/_shared/env.ts';
import { buildModelSetup, modelSocketUrl } from '../supabase/functions/_shared/relay-core.ts';
import { isE164 } from '../supabase/functions/_shared/telephony.ts';

type Level = 'PASS' | 'WARN' | 'FAIL';
const results: Array<{ level: Level; name: string; detail: string }> = [];
const record = (level: Level, name: string, detail = '') => {
  results.push({ level, name, detail });
};
const env = (name: string): string => process.env[name]?.trim() ?? '';
const args = new Set(process.argv.slice(2));
const all = args.has('--all');

const DOCUMENTED_SETUP_FIELDS = new Set([
  'model',
  'generationConfig',
  'systemInstruction',
  'tools',
  'realtimeInputConfig',
  'sessionResumption',
  'contextWindowCompression',
  'inputAudioTranscription',
  'outputAudioTranscription',
  'proactivity',
  'historyConfig',
  'labels',
]);
const ENDPOINT =
  'wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContent';
const modelName = () => env('GEMINI_MODEL') || 'gemini-3.8-live';
const testSetup = () =>
  buildModelSetup({ callId: 'preflight', name: 'Test', voice: 'Aoede' }, modelName());

function keyKind(key: string): string {
  if (key.startsWith('sb_secret_')) return 'sb_secret key';
  if (/^eyJ[\w-]+\.[\w-]+\.[\w-]+$/.test(key)) return 'JWT service_role key';
  return 'unrecognised format';
}

function offlineChecks(): void {
  if (isValidGeminiApiKey(env('GEMINI_API_KEY')))
    record('PASS', 'GEMINI_API_KEY', 'present, plausible format');
  else record('FAIL', 'GEMINI_API_KEY', 'missing or malformed');

  if (env('GEMINI_MODEL')) record('PASS', 'GEMINI_MODEL', env('GEMINI_MODEL'));
  else record('WARN', 'GEMINI_MODEL', 'unset; the relay falls back to its built-in default');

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

  const setup = testSetup() as { setup: Record<string, unknown> };
  const unknown = Object.keys(setup.setup).filter((key) => !DOCUMENTED_SETUP_FIELDS.has(key));
  if (unknown.length) record('FAIL', 'setup message fields', `undocumented: ${unknown.join(', ')}`);
  else record('PASS', 'setup message fields', 'all documented');
}

async function checkGemini(): Promise<void> {
  const key = env('GEMINI_API_KEY');
  if (!isValidGeminiApiKey(key)) {
    record('FAIL', 'Gemini Live handshake', 'no usable key');
    return;
  }
  const name = 'Gemini Live handshake';
  await new Promise<void>((resolve) => {
    const socket = new WebSocket(modelSocketUrl(ENDPOINT, key));
    const timer = setTimeout(() => {
      record('FAIL', name, 'no setupComplete within 10 s');
      socket.terminate();
      resolve();
    }, 10_000);
    socket.on('open', () => socket.send(JSON.stringify(testSetup())));
    socket.on('message', (data: Buffer) => {
      clearTimeout(timer);
      const text = data.toString();
      if (text.includes('setupComplete')) record('PASS', name, 'setupComplete received');
      else record('FAIL', name, `unexpected first message: ${text.slice(0, 200)}`);
      socket.close();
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
      record('FAIL', name, error.message);
      resolve();
    });
  });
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
if (all || args.has('--gemini')) await checkGemini();
if (all || args.has('--supabase')) await checkSupabase();
if (all || args.has('--twilio')) await checkTwilio();

for (const item of results)
  console.log(`${item.level.padEnd(4)}  ${item.name}${item.detail ? ` - ${item.detail}` : ''}`);
const failed = results.filter((item) => item.level === 'FAIL').length;
console.log(`\n${failed ? `${failed} check(s) FAILED` : 'No failures'}. No calls were placed.`);
process.exit(failed ? 1 : 0);
