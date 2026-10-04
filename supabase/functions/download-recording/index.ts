import { getRequestUserId } from '../_shared/authorization.ts';
import { SupabaseRest } from '../_shared/database.ts';
import { runtimeEnv } from '../_shared/env.ts';
import { jsonResponse } from '../_shared/http.ts';

interface CallRecording extends Record<string, unknown> {
  id: string;
  user_id: string;
  consent_status: string;
  recording_sid: string | null;
  status: string;
}
interface DenoRuntime {
  env: { get(name: string): string | undefined };
  serve(handler: (request: Request) => Response | Promise<Response>): void;
}

const deno = (globalThis as unknown as { Deno?: DenoRuntime }).Deno;
if (!deno) throw new Error('This function must run in Deno.');
const env = runtimeEnv();
const supabaseUrl = env.get('SUPABASE_URL') ?? '';
const serviceKey = env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
const accountSid = env.get('TWILIO_ACCOUNT_SID') ?? '';
const authToken = env.get('TWILIO_AUTH_TOKEN') ?? '';
const db = new SupabaseRest({ url: supabaseUrl, serviceKey });

deno.serve(async (request) => {
  if (request.method === 'OPTIONS') {
    const origin = request.headers.get('origin');
    const allowedOrigin = env.get('DASHBOARD_ORIGIN') ?? 'http://localhost:5173';
    if (origin && origin !== allowedOrigin)
      return new Response('Origin not allowed', { status: 403 });
    const headers = new Headers({
      'Access-Control-Allow-Methods': 'POST, OPTIONS',
      'Access-Control-Allow-Headers': 'authorization, apikey, content-type',
      'Access-Control-Max-Age': '600',
    });
    if (origin) headers.set('Access-Control-Allow-Origin', origin);
    return new Response(null, { status: 204, headers });
  }
  if (request.method !== 'POST') return new Response('Method not allowed', { status: 405 });
  const origin = request.headers.get('origin');
  const allowedOrigin = env.get('DASHBOARD_ORIGIN') ?? 'http://localhost:5173';
  if (origin && origin !== allowedOrigin)
    return new Response('Origin not allowed', { status: 403 });
  try {
    const input = (await request.json()) as { callId?: unknown };
    if (typeof input.callId !== 'string' || !/^[0-9a-f-]{36}$/i.test(input.callId))
      return jsonResponse({ error: 'invalid_call_id' }, 400, request);
    const userId = await getRequestUserId(request, { supabaseUrl, serviceKey });
    const call = await db.selectOne<CallRecording>('calls', {
      id: `eq.${input.callId}`,
      user_id: `eq.${userId}`,
      select: 'id,user_id,consent_status,recording_sid,status',
    });
    if (!call || call.consent_status !== 'given' || !call.recording_sid)
      return jsonResponse({ error: 'recording_unavailable' }, 404, request);
    if (!/^RE[0-9a-f]{32}$/i.test(call.recording_sid) || !accountSid || !authToken)
      return jsonResponse({ error: 'recording_configuration_unavailable' }, 503, request);
    const remote = await fetch(
      `https://api.twilio.com/2010-04-01/Accounts/${accountSid}/Recordings/${call.recording_sid}.mp3`,
      { headers: { Authorization: `Basic ${btoa(`${accountSid}:${authToken}`)}` } },
    );
    if (!remote.ok || !remote.body)
      return jsonResponse({ error: 'recording_unavailable' }, 404, request);
    const headers = new Headers({
      'Content-Type': 'audio/mpeg',
      'Content-Disposition': `attachment; filename="nalam-${call.id}.mp3"`,
      'Cache-Control': 'private, no-store',
      'X-Content-Type-Options': 'nosniff',
    });
    if (origin) {
      headers.set('Access-Control-Allow-Origin', origin);
      headers.set('Vary', 'Origin');
      headers.set('Access-Control-Allow-Headers', 'authorization, apikey, content-type');
    }
    return new Response(remote.body, { status: 200, headers });
  } catch {
    return jsonResponse({ error: 'request_failed' }, 500, request);
  }
});
