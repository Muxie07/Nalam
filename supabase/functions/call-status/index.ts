import { SupabaseRest } from '../_shared/database.ts';
import { runtimeEnv } from '../_shared/env.ts';
import { verifyStreamCall } from '../_shared/security.ts';
import { verifyTwilioSignature } from '../_shared/telephony.ts';

interface DenoRuntime {
  env: { get(name: string): string | undefined };
  serve(handler: (request: Request) => Response | Promise<Response>): void;
}
interface CallOwner extends Record<string, unknown> {
  id: string;
  consent_status: string;
  call_sid: string | null;
}

const deno = (globalThis as unknown as { Deno?: DenoRuntime }).Deno;
if (!deno) throw new Error('This function must run in Deno.');
const env = runtimeEnv();
const supabaseUrl = (env.get('SUPABASE_URL') ?? '').replace(/\/$/, '');
const serviceKey = env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
const db = new SupabaseRest({
  url: supabaseUrl,
  serviceKey,
});
const token = env.get('TWILIO_AUTH_TOKEN') ?? '';
const signingSecret =
  env.get('STREAM_SIGNING_SECRET') ?? env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';

deno.serve(async (request) => {
  if (request.method !== 'POST') return new Response('Method not allowed', { status: 405 });
  const url = new URL(request.url);
  const callId = url.searchParams.get('callId') ?? '';
  const callSignature = url.searchParams.get('signature') ?? '';
  const params = new URLSearchParams(await request.text());
  const twilioSignature = request.headers.get('x-twilio-signature') ?? '';
  if (
    !(await verifyStreamCall(callId, callSignature, signingSecret)) ||
    !(await verifyTwilioSignature(request.url, params, token, twilioSignature))
  )
    return new Response('Unauthorized', { status: 401 });
  const call = await db.selectOne<CallOwner>('calls', {
    id: `eq.${callId}`,
    select: 'id,call_sid,consent_status',
  });
  if (!call) return new Response('Not found', { status: 404 });
  const sid = params.get('CallSid') ?? '';
  if (!/^CA[0-9a-f]{32}$/i.test(sid)) return new Response('Invalid call', { status: 400 });
  if (call.call_sid && call.call_sid !== sid) return new Response('Call mismatch', { status: 403 });
  const status = params.get('CallStatus') ?? '';
  if (status === 'no-answer' || status === 'busy' || status === 'canceled') {
    await db.update(
      'calls',
      { id: `eq.${callId}` },
      { status: 'no_answer', ended_at: new Date().toISOString() },
    );
  } else if (status === 'failed') {
    await db.update(
      'calls',
      { id: `eq.${callId}` },
      { status: 'failed', ended_at: new Date().toISOString() },
    );
  } else if (status === 'completed') {
    await db.update(
      'calls',
      { id: `eq.${callId}` },
      { status: 'completed', ended_at: new Date().toISOString() },
    );
  }
  if (['no-answer', 'busy', 'canceled', 'failed', 'completed'].includes(status)) {
    const response = await fetch(`${supabaseUrl}/functions/v1/process-call`, {
      method: 'POST',
      headers: {
        apikey: serviceKey,
        Authorization: `Bearer ${serviceKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ callId }),
    });
    if (!response.ok) return new Response('Post-call processing failed', { status: 500 });
  }
  return new Response(null, { status: 204 });
});
