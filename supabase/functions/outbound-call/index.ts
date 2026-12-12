import { getRequestUserId } from '../_shared/authorization.ts';
import { SupabaseRest } from '../_shared/database.ts';
import { runtimeEnv } from '../_shared/env.ts';
import { jsonResponse, serveEdge } from '../_shared/http.ts';
import { signStreamCall, signStreamToken } from '../_shared/security.ts';
import {
  buildStreamTwiML,
  isE164,
  demoRecordingParams,
  isTelephonyEnabled,
  isWithinCallingHours,
  parseCallingWindow,
} from '../_shared/telephony.ts';

interface Contact extends Record<string, unknown> {
  id: string;
  name: string;
  phone: string;
  consent_to_call: boolean;
  is_sample: boolean;
}

/** Stream tokens only need to outlive ringing plus connection setup. */
const STREAM_TOKEN_TTL_SECONDS = 600;

const env = runtimeEnv();
const supabaseUrl = env.get('SUPABASE_URL') ?? '';
const serviceKey = env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
const db = new SupabaseRest({ url: supabaseUrl, serviceKey });
const callingWindow = parseCallingWindow(env.get('CALL_WINDOW_START'), env.get('CALL_WINDOW_END'));

serveEdge(async (request) => {
  // First gate: nothing is read, written or sent to a provider while phone calling is inactive.
  if (!isTelephonyEnabled(env.get('TELEPHONY_ENABLED')))
    return jsonResponse({ error: 'telephony_disabled' }, 403, request);
  const input = (await request.json()) as { contact_ids?: unknown; contact_id?: unknown };
  const ids = Array.isArray(input.contact_ids)
    ? input.contact_ids
    : typeof input.contact_id === 'string'
      ? [input.contact_id]
      : [];
  if (
    ids.length < 1 ||
    ids.length > 25 ||
    ids.some((id) => typeof id !== 'string' || !/^[0-9a-f-]{36}$/i.test(id))
  )
    return jsonResponse({ error: 'invalid_contact_ids' }, 400, request);
  if (new Set(ids).size !== ids.length)
    return jsonResponse({ error: 'duplicate_contact_ids' }, 400, request);
  if (!isWithinCallingHours(new Date(), callingWindow))
    return jsonResponse({ error: 'outside_calling_hours_ist' }, 403, request);

  const userId = await getRequestUserId(request, { supabaseUrl, serviceKey });
  const contacts = await db.select<Contact>('contacts', {
    select: 'id,name,phone,consent_to_call,is_sample',
    id: `in.(${ids.join(',')})`,
    user_id: `eq.${userId}`,
    consent_to_call: 'eq.true',
    is_sample: 'eq.false',
  });
  const byId = new Map(contacts.map((contact) => [contact.id, contact]));
  const eligible = ids.map((id) => byId.get(id)).filter((item): item is Contact => Boolean(item));
  if (eligible.length === 0)
    return jsonResponse({ error: 'no_consented_contacts', results: [] }, 400, request);
  if (eligible.some((contact) => !isE164(contact.phone)))
    return jsonResponse({ error: 'contact_phone_must_be_e164', results: [] }, 400, request);

  if (env.get('MOCK_MODE') !== 'false') {
    return jsonResponse(
      {
        mock: true,
        started: 0,
        message: 'Mock mode does not place external calls. Use the local dashboard simulator.',
        eligible_contact_ids: eligible.map((contact) => contact.id),
      },
      200,
      request,
    );
  }

  const accountSid = env.get('TWILIO_ACCOUNT_SID') ?? '';
  const authToken = env.get('TWILIO_AUTH_TOKEN') ?? '';
  const fromNumber = env.get('TWILIO_PHONE_NUMBER') ?? '';
  const publicBase = env.get('PUBLIC_BASE_URL') ?? '';
  const signingSecret = env.get('STREAM_SIGNING_SECRET') ?? serviceKey;
  // The Deepgram stream service only accepts tokens signed with an explicitly configured secret.
  const streamSecret = env.get('STREAM_SIGNING_SECRET') ?? '';
  // Live audio runs through the stream service at VOICE_STREAM_URL: the phone-stream function
  // (Gemini Live, the same conversation as the browser). DEEPGRAM_STREAM_URL, the older Deepgram
  // bridge (services/deepgram-voice-agent), is used when it is not set. Both are wss:// URLs.
  const streamUrl = env.get('VOICE_STREAM_URL') || (env.get('DEEPGRAM_STREAM_URL') ?? '');
  if (
    !accountSid ||
    !authToken ||
    !isE164(fromNumber) ||
    !publicBase.startsWith('https://') ||
    !streamUrl.startsWith('wss://') ||
    !streamSecret
  )
    return jsonResponse({ error: 'telephony_configuration_incomplete' }, 503, request);

  const base = publicBase.replace(/\/$/, '');
  const statusUrl = `${base}/call-status`;
  const settings = await db.selectOne<
    { voice: string; call_time_limit_seconds: number } & Record<string, unknown>
  >('settings', {
    user_id: `eq.${userId}`,
    select: 'voice,call_time_limit_seconds',
  });
  // Slot lifetime follows the call time limit (plus margin) so a stuck call frees capacity sooner.
  const slotTtlSeconds = Math.min(
    7200,
    (Number.isSafeInteger(settings?.call_time_limit_seconds)
      ? (settings?.call_time_limit_seconds as number)
      : 240) + 600,
  );
  const voice = settings?.voice ?? env.get('GEMINI_VOICE') ?? 'Charon';
  const results: Array<{
    contact_id: string;
    status: string;
    call_id?: string;
    failure_code?: string;
    failure_stage?: string;
    failure_message?: string;
  }> = [];
  for (let offset = 0; offset < eligible.length; offset += 3) {
    const batch = eligible.slice(offset, offset + 3);
    const settled = await Promise.all(
      batch.map(async (contact) => {
        const callId = crypto.randomUUID();
        let reserved = false;
        let providerCallSid: string | null = null;
        let failureStage = 'reserve_slot';
        let failureCode = 'database_operation_failed';
        let failureMessage: string | undefined;
        try {
          const active = await db.select('calls', {
            select: 'id',
            user_id: `eq.${userId}`,
            contact_id: `eq.${contact.id}`,
            status: 'eq.active',
            limit: '1',
          });
          if (active.length > 0)
            return { contact_id: contact.id, status: 'skipped', failure_code: 'already_active' };
          reserved = await db.rpc<boolean>('reserve_outbound_call_slot', {
            p_user_id: userId,
            p_call_id: callId,
            p_ttl_seconds: slotTtlSeconds,
          });
          if (!reserved) return { contact_id: contact.id, status: 'queued' };

          failureStage = 'insert_call';
          const signature = await signStreamCall(callId, signingSecret);
          const row = await db.insert('calls', {
            id: callId,
            contact_id: contact.id,
            contact_name: contact.name,
            from_number: fromNumber,
            to_number: contact.phone,
            voice_used: voice,
            status: 'active',
            outcome: null,
            consent_status: 'unknown',
            user_id: userId,
          });
          const statusSignature = await signStreamCall(callId, signingSecret);
          const body = new URLSearchParams({
            To: contact.phone,
            From: fromNumber,
            Twiml: buildStreamTwiML(
              streamUrl,
              callId,
              signature,
              await signStreamToken(callId, streamSecret, STREAM_TOKEN_TTL_SECONDS),
            ),
            StatusCallback: `${statusUrl}?callId=${encodeURIComponent(callId)}&signature=${encodeURIComponent(statusSignature)}`,
            StatusCallbackMethod: 'POST',
            StatusCallbackEvent: 'initiated ringing answered completed',
            ...demoRecordingParams(
              contact.phone,
              env.get('DEMO_RECORD_NUMBERS'),
              `${base}/recording-callback`,
            ),
          });
          failureStage = 'twilio_create_call';
          failureCode = 'twilio_request_unreachable';
          const twilioResponse = await fetch(
            `https://api.twilio.com/2010-04-01/Accounts/${accountSid}/Calls.json`,
            {
              method: 'POST',
              headers: {
                Authorization: `Basic ${btoa(`${accountSid}:${authToken}`)}`,
                'Content-Type': 'application/x-www-form-urlencoded',
              },
              body,
            },
          );
          if (!twilioResponse.ok) {
            failureCode = `twilio_http_${twilioResponse.status}`;
            const errorBody = (await twilioResponse.json().catch(() => null)) as {
              code?: unknown;
              message?: unknown;
              rest_exception?: { code?: unknown; message?: unknown };
            } | null;
            const twilioCode = errorBody?.code ?? errorBody?.rest_exception?.code;
            if (typeof twilioCode === 'number' && Number.isInteger(twilioCode) && twilioCode > 0)
              failureCode = `twilio_${twilioCode}`;
            const message = errorBody?.message ?? errorBody?.rest_exception?.message;
            if (typeof message === 'string') {
              failureMessage = safeTwilioMessage(message);
              if (/trial accounts have limited parameter access/i.test(failureMessage))
                failureCode = 'twilio_trial_parameters_restricted';
            }
            throw new Error('twilio_request_failed');
          }
          const call = (await twilioResponse.json()) as { sid?: unknown };
          if (typeof call.sid !== 'string') {
            failureCode = 'twilio_call_sid_missing';
            throw new Error('twilio_call_sid_missing');
          }
          providerCallSid = call.sid;
          failureStage = 'save_provider_call_id';
          await db.update(
            'calls',
            { id: `eq.${row.id}`, user_id: `eq.${userId}` },
            { call_sid: call.sid },
          );
          return { contact_id: contact.id, status: 'started', call_id: callId };
        } catch (error) {
          // The unique index on active calls is the backstop for a concurrent double start.
          if (failureStage === 'insert_call' && String(error).includes('status 409'))
            failureCode = 'already_active';
          console.error(
            JSON.stringify({
              event: 'outbound_call_failed',
              call_id: callId,
              stage: failureStage,
              code: failureCode,
              message: failureMessage,
            }),
          );
          if (reserved && !providerCallSid) {
            await db
              .update(
                'calls',
                { id: `eq.${callId}`, user_id: `eq.${userId}` },
                { status: 'failed', ended_at: new Date().toISOString() },
              )
              .catch(() => undefined);
            await db
              .rpc<void>('release_outbound_call_slot', { p_call_id: callId })
              .catch(() => undefined);
          }
          return {
            contact_id: contact.id,
            status: 'failed',
            failure_code: failureCode,
            failure_stage: failureStage,
            ...(failureMessage ? { failure_message: failureMessage } : {}),
          };
        }
      }),
    );
    results.push(...settled);
  }
  return jsonResponse(
    {
      mock: false,
      started: results.filter((item) => item.status === 'started').length,
      pending_contact_ids: results
        .filter((item) => item.status === 'queued')
        .map((item) => item.contact_id),
      results,
    },
    200,
    request,
  );
});

function safeTwilioMessage(message: string): string {
  return message
    .replace(/[\u0000-\u001f\u007f]/g, ' ')
    .replace(/\+?\d[\d\s().-]{6,}\d/g, '[phone number]')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 240);
}
