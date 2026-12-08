import { getRequestUserId } from '../_shared/authorization.ts';
import { SupabaseRest } from '../_shared/database.ts';
import { runtimeEnv } from '../_shared/env.ts';
import { jsonResponse, serveEdge } from '../_shared/http.ts';
import { signStreamCall } from '../_shared/security.ts';
import { isE164, isTelephonyEnabled, isWithinTrialCallingHours } from '../_shared/telephony.ts';

interface Contact extends Record<string, unknown> {
  id: string;
  name: string;
  phone: string;
  consent_to_call: boolean;
  is_sample: boolean;
}

function redactTwilioMessage(message: unknown, secrets: string[]): string {
  if (typeof message !== 'string') return 'Twilio returned an unreadable error response.';
  let safe = message.slice(0, 1000);
  for (const secret of secrets) {
    if (secret) safe = safe.replaceAll(secret, '[REDACTED]');
  }
  return safe
    .replace(/\+?[1-9]\d{7,14}/g, '[REDACTED_PHONE]')
    .replace(/\b(?:AC|CA)[\da-f]{32}\b/gi, '[REDACTED_SID]')
    .replace(/\bBearer\s+\S+/gi, 'Bearer [REDACTED]')
    .replace(/\b(token|authorization|password|secret)\s*[:=]\s*[^\s,;]+/gi, '$1=[REDACTED]');
}
const env = runtimeEnv();
const supabaseUrl = env.get('SUPABASE_URL') ?? '';
const serviceKey = env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
const db = new SupabaseRest({ url: supabaseUrl, serviceKey });

serveEdge(async (request) => {
  // First gate: nothing is read, written or sent to a provider while phone calling is inactive.
  if (!isTelephonyEnabled(env.get('TELEPHONY_ENABLED')))
    return jsonResponse({ error: 'telephony_disabled' }, 403, request);
  const input = (await request.json()) as { contact_id?: unknown };
  if (typeof input.contact_id !== 'string' || !/^[0-9a-f-]{36}$/i.test(input.contact_id))
    return jsonResponse({ error: 'invalid_contact_id' }, 400, request);
  if (!isWithinTrialCallingHours())
    return jsonResponse({ error: 'outside_calling_hours_ist' }, 403, request);
  const userId = await getRequestUserId(request, { supabaseUrl, serviceKey });
  const rows = await db.select<Contact>('contacts', {
    id: `eq.${input.contact_id}`,
    user_id: `eq.${userId}`,
    select: 'id,name,phone,consent_to_call,is_sample',
  });
  const contact = rows[0];
  if (!contact || !contact.consent_to_call || contact.is_sample)
    return jsonResponse({ error: 'contact_not_eligible' }, 403, request);
  if (!isE164(contact.phone))
    return jsonResponse({ error: 'contact_phone_must_be_e164' }, 400, request);
  const accountSid = env.get('TRIAL_TWILIO_ACCOUNT_SID') ?? '';
  const authToken = env.get('TRIAL_TWILIO_AUTH_TOKEN') ?? '';
  const from = env.get('TRIAL_TWILIO_PHONE_NUMBER') ?? '';
  const missingTrialCredentials = [
    !accountSid && 'TRIAL_TWILIO_ACCOUNT_SID',
    !authToken && 'TRIAL_TWILIO_AUTH_TOKEN',
    !from && 'TRIAL_TWILIO_PHONE_NUMBER',
  ].filter((name): name is string => Boolean(name));
  if (missingTrialCredentials.length)
    return jsonResponse(
      { error: 'trial_twilio_credentials_missing', missing: missingTrialCredentials },
      503,
      request,
    );
  const base = (env.get('PUBLIC_BASE_URL') ?? '').replace(/\/$/, '');
  const signingSecret = env.get('STREAM_SIGNING_SECRET') ?? serviceKey;
  if (
    env.get('MOCK_MODE') !== 'false' ||
    !accountSid ||
    !authToken ||
    !isE164(from) ||
    !base.startsWith('https://') ||
    !signingSecret
  )
    return jsonResponse({ error: 'trial_telephony_configuration_incomplete' }, 503, request);
  const callId = crypto.randomUUID();
  let reserved = false;
  try {
    reserved = await db.rpc<boolean>('reserve_outbound_call_slot', {
      p_user_id: userId,
      p_call_id: callId,
    });
  } catch {
    await db.rpc<void>('release_outbound_call_slot', { p_call_id: callId }).catch(() => undefined);
    return jsonResponse({ error: 'outbound_call_slot_unavailable' }, 503, request);
  }
  if (!reserved) return jsonResponse({ error: 'outbound_call_limit_reached' }, 429, request);
  try {
    await db.insert('calls', {
      id: callId,
      contact_id: contact.id,
      contact_name: contact.name,
      from_number: from,
      to_number: contact.phone,
      voice_used: 'Twilio Say',
      status: 'active',
      outcome: null,
      consent_status: 'unknown',
      user_id: userId,
    });
  } catch {
    if (reserved) {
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
    return jsonResponse({ error: 'trial_call_record_failed' }, 503, request);
  }
  const signature = await signStreamCall(callId, signingSecret);
  const callbackUrl = `${base}/trial-gather?callId=${encodeURIComponent(callId)}&signature=${signature}`;
  const body = new URLSearchParams({
    To: contact.phone,
    From: from,
    Url: callbackUrl,
    Method: 'POST',
    Timeout: '30',
  });
  try {
    const response = await fetch(
      `https://api.twilio.com/2010-04-01/Accounts/${accountSid}/Calls.json`,
      {
        method: 'POST',
        headers: {
          Authorization: `Basic ${btoa(`${accountSid}:${authToken}`)}`,
          'Content-Type': 'application/x-www-form-urlencoded',
        },
        body,
        signal: AbortSignal.timeout(12_000),
      },
    );
    if (!response.ok) {
      const payload = (await response.json().catch(() => ({}))) as {
        code?: number;
        message?: string;
      };
      const diagnosticId = crypto.randomUUID();
      const safeMessage = redactTwilioMessage(payload.message, [
        accountSid,
        authToken,
        serviceKey,
        contact.phone,
        from,
      ]);
      console.error(
        JSON.stringify({
          event: 'trial_twilio_call_rejected',
          diagnostic_id: diagnosticId,
          http_status: response.status,
          provider_code: Number.isInteger(payload.code) ? payload.code : null,
          provider_message: safeMessage,
        }),
      );
      await db.update(
        'calls',
        { id: `eq.${callId}`, user_id: `eq.${userId}` },
        { status: 'failed', ended_at: new Date().toISOString() },
      );
      await db.rpc<void>('release_outbound_call_slot', { p_call_id: callId });
      return jsonResponse(
        {
          error: 'twilio_call_rejected',
          diagnostic_id: diagnosticId,
          provider_http_status: response.status,
          provider_code: Number.isInteger(payload.code) ? payload.code : null,
        },
        502,
        request,
      );
    }
    const result = (await response.json()) as { sid?: string; status?: string };
    if (!result.sid || !/^CA[\da-f]{32}$/i.test(result.sid)) throw new Error('missing_call_sid');
    await db.update(
      'calls',
      { id: `eq.${callId}`, user_id: `eq.${userId}` },
      { call_sid: result.sid },
    );
    return jsonResponse(
      { call_id: callId, call_sid: result.sid, status: result.status ?? 'queued' },
      200,
      request,
    );
  } catch {
    await db
      .update(
        'calls',
        { id: `eq.${callId}`, user_id: `eq.${userId}` },
        { status: 'failed', ended_at: new Date().toISOString() },
      )
      .catch(() => undefined);
    await db.rpc<void>('release_outbound_call_slot', { p_call_id: callId }).catch(() => undefined);
    return jsonResponse({ error: 'trial_call_request_failed' }, 502, request);
  }
});
