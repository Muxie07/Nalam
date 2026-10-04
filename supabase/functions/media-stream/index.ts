import { SupabaseRest } from '../_shared/database.ts';
import { runtimeEnv, positiveInteger } from '../_shared/env.ts';
import { logGate } from '../_shared/logger.ts';
import {
  handleTwilioSocket,
  type RelayCallContext,
  type RelayDependencies,
  type RelaySocket,
  type TwilioStart,
} from '../_shared/relay-core.ts';
import { verifyStreamCall } from '../_shared/security.ts';

interface DenoRuntime {
  env: { get(name: string): string | undefined };
  serve(handler: (request: Request) => Response | Promise<Response>): void;
  upgradeWebSocket(request: Request): { response: Response; socket: WebSocket };
}

interface CallRow extends Record<string, unknown> {
  id: string;
  contact_id: string | null;
  contact_name: string | null;
  from_number: string | null;
  to_number: string | null;
  voice_used: string | null;
  user_id: string;
}

interface ContactRow extends Record<string, unknown> {
  name: string;
  pincode: string | null;
  ward: string | null;
  district: string | null;
}
interface SettingsRow extends Record<string, unknown> {
  voice: string;
  call_time_limit_seconds: number;
}

const deno = (globalThis as unknown as { Deno?: DenoRuntime }).Deno;
if (!deno) throw new Error('This function must run in the Deno edge runtime.');
const env = runtimeEnv();
const supabaseUrl = env.get('SUPABASE_URL') ?? '';
const serviceKey = env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
const signingSecret = env.get('STREAM_SIGNING_SECRET') ?? serviceKey;
const accountSid = env.get('TWILIO_ACCOUNT_SID') ?? '';
const authToken = env.get('TWILIO_AUTH_TOKEN') ?? '';
const modelKey = env.get('GEMINI_API_KEY');
const mockMode = env.get('MOCK_MODE') !== 'false';
const db = new SupabaseRest({ url: supabaseUrl, serviceKey });

async function loadCall(start: TwilioStart): Promise<RelayCallContext> {
  const callId = start.customParameters?.callId;
  if (!callId) throw new Error('Call id is missing from signed media parameters.');
  const call = await db.selectOne<CallRow>('calls', {
    id: `eq.${callId}`,
    select: 'id,contact_id,contact_name,from_number,to_number,voice_used,user_id',
  });
  if (!call) throw new Error('The active call record was not found.');
  let contact: ContactRow | null = null;
  if (call.contact_id) {
    contact = await db.selectOne<ContactRow>('contacts', {
      id: `eq.${call.contact_id}`,
      user_id: `eq.${call.user_id}`,
      select: 'name,pincode,ward,district',
    });
  }
  const settings = await db.selectOne<SettingsRow>('settings', {
    user_id: `eq.${call.user_id}`,
    select: 'voice,call_time_limit_seconds',
  });
  return {
    callId: call.id,
    name: contact?.name ?? call.contact_name ?? undefined,
    pincode: contact?.pincode ?? undefined,
    ward: contact?.ward ?? undefined,
    district: contact?.district ?? undefined,
    fromNumber: call.from_number ?? undefined,
    toNumber: call.to_number ?? undefined,
    voice: call.voice_used ?? settings?.voice ?? undefined,
    callTimeLimitMs:
      settings && Number.isSafeInteger(settings.call_time_limit_seconds)
        ? settings.call_time_limit_seconds * 1_000
        : undefined,
  };
}

async function finishCall(callId: string, outcome: string, failed = false) {
  const patch: Record<string, unknown> = {
    status: failed ? 'failed' : 'completed',
    outcome: failed ? null : outcome,
    ended_at: new Date().toISOString(),
  };
  if (outcome === 'urgent_handed_off') patch.urgent = true;
  if (outcome === 'declined') patch.consent_status = 'declined';
  await db.update('calls', { id: `eq.${callId}` }, patch);
}

async function hangupTwilio(callSid: string) {
  if (mockMode) return;
  if (!accountSid || !authToken) throw new Error('Twilio credentials are not configured.');
  const credentials = btoa(`${accountSid}:${authToken}`);
  const body = new URLSearchParams({ Status: 'completed' });
  const response = await fetch(
    `https://api.twilio.com/2010-04-01/Accounts/${accountSid}/Calls/${callSid}.json`,
    {
      method: 'POST',
      headers: {
        Authorization: `Basic ${credentials}`,
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body,
    },
  );
  if (!response.ok) throw new Error(`Twilio hangup failed with status ${response.status}.`);
}

async function run(request: Request): Promise<Response> {
  const sessionId = crypto.randomUUID();
  const url = new URL(request.url);
  const callId = url.searchParams.get('callId') ?? '';
  const signature = url.searchParams.get('signature') ?? '';
  if (callId && !(await verifyStreamCall(callId, signature, signingSecret))) {
    logGate('error', {
      session_id: sessionId,
      gate: 'stream.signature',
      status: 'failed',
      reason: 'invalid_signature',
    });
    return new Response('Unauthorized', { status: 401 });
  }
  if (request.headers.get('upgrade')?.toLowerCase() !== 'websocket') {
    return new Response('WebSocket upgrade required', { status: 426 });
  }
  const { response, socket } = deno!.upgradeWebSocket(request);
  const dependencies: RelayDependencies = {
    apiKey: modelKey,
    modelName: env.get('GEMINI_MODEL') ?? 'gemini-3.8-live',
    modelEndpoint:
      'wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContent',
    callTimeLimitMs: positiveInteger(env.get('CALL_TIME_LIMIT_SECONDS'), 240) * 1_000,
    silenceNudgeMs: 12_000,
    setupTimeoutMs: 10_000,
    firstAudioTimeoutMs: 3_000,
    wrapUpGraceMs: 6_000,
    connectModel: (modelUrl) => new WebSocket(modelUrl),
    validateStart: async (start) => {
      const startCallId = start.customParameters?.callId ?? '';
      const startSignature = start.customParameters?.signature ?? '';
      return (
        (!callId || callId === startCallId) &&
        (!signature || signature === startSignature) &&
        (await verifyStreamCall(startCallId, startSignature, signingSecret))
      );
    },
    loadCall,
    setCallActive: async (id, sid) =>
      await db.update('calls', { id: `eq.${id}` }, { status: 'active', call_sid: sid }),
    finishCall,
    hangup: hangupTwilio,
    handleTool: async (name, args, context) => {
      const response = await fetch(
        `${supabaseUrl.replace(/\/$/, '')}/functions/v1/${name.replaceAll('_', '-')}`,
        {
          method: 'POST',
          headers: {
            apikey: serviceKey,
            Authorization: `Bearer ${serviceKey}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            callId: context.callId,
            args,
            area: { pincode: context.pincode, ward: context.ward, district: context.district },
          }),
        },
      );
      if (!response.ok) throw new Error(`Tool ${name} failed with status ${response.status}.`);
      return await response.json();
    },
  };
  socket.onopen = () => {
    logGate('info', { session_id: sessionId, gate: 'twilio.websocket', status: 'passed' });
    handleTwilioSocket(socket as unknown as RelaySocket, dependencies);
  };
  return response;
}

deno.serve(run);
