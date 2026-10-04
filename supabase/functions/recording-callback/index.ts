import { SupabaseRest } from '../_shared/database.ts';
import { runtimeEnv } from '../_shared/env.ts';
import { verifyTwilioSignature } from '../_shared/telephony.ts';

interface DenoRuntime {
  env: { get(name: string): string | undefined };
  serve(handler: (request: Request) => Response | Promise<Response>): void;
}
interface CallbackCall extends Record<string, unknown> {
  id: string;
  user_id: string;
}

const deno = (globalThis as unknown as { Deno?: DenoRuntime }).Deno;
if (!deno) throw new Error('This function must run in Deno.');
const env = runtimeEnv();
const supabaseUrl = (env.get('SUPABASE_URL') ?? '').replace(/\/$/, '');
const serviceKey = env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
const publicBase = (env.get('PUBLIC_BASE_URL') ?? '').replace(/\/$/, '');
const authToken = env.get('TWILIO_AUTH_TOKEN') ?? '';
const db = new SupabaseRest({ url: supabaseUrl, serviceKey });

deno.serve(async (request) => {
  if (request.method !== 'POST') return new Response('Method not allowed', { status: 405 });
  const params = new URLSearchParams(await request.text());
  const callbackUrl = `${publicBase}/recording-callback`;
  const signature = request.headers.get('x-twilio-signature') ?? '';
  if (!publicBase || !(await verifyTwilioSignature(callbackUrl, params, authToken, signature)))
    return new Response('Unauthorized', { status: 401 });
  const callSid = params.get('CallSid') ?? '';
  const recordingSid = params.get('RecordingSid') ?? '';
  const status = params.get('RecordingStatus') ?? '';
  if (!/^CA[0-9a-f]{32}$/i.test(callSid) || !/^(RE|R)[0-9a-f]{32}$/i.test(recordingSid))
    return new Response('Invalid callback', { status: 400 });
  if (status !== 'completed' && status !== 'absent') return new Response(null, { status: 204 });
  const call = await db.selectOne<CallbackCall>('calls', {
    call_sid: `eq.${callSid}`,
    consent_status: 'eq.given',
    select: 'id,user_id',
  });
  if (!call) return new Response('Not found', { status: 404 });
  const recordingUrl = params.get('RecordingUrl');
  const duration = Number(params.get('RecordingDuration'));
  await db.update(
    'calls',
    { id: `eq.${call.id}`, user_id: `eq.${call.user_id}`, consent_status: 'eq.given' },
    {
      recording_sid: recordingSid,
      recording_url: status === 'completed' && recordingUrl ? recordingUrl : null,
      recording_duration:
        status === 'completed' && Number.isInteger(duration) && duration >= 0 ? duration : null,
    },
  );
  const processResponse = await fetch(`${supabaseUrl}/functions/v1/process-call`, {
    method: 'POST',
    headers: {
      apikey: serviceKey,
      Authorization: `Bearer ${serviceKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ callId: call.id }),
  });
  if (!processResponse.ok) return new Response('Post-call processing failed', { status: 500 });
  return new Response(null, { status: 204 });
});
