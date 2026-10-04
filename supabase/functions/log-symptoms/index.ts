import { getAuthorizedCall } from '../_shared/authorization.ts';
import { SupabaseRest } from '../_shared/database.ts';
import { runtimeEnv } from '../_shared/env.ts';
import { jsonResponse, serveEdge } from '../_shared/http.ts';
import { logSymptomsTool, type SymptomPayload } from '../_shared/health-tools.ts';
import { SupabaseHealthToolRepository } from '../_shared/health-repository.ts';

const env = runtimeEnv();
const supabaseUrl = env.get('SUPABASE_URL') ?? '';
const serviceKey = env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
const accountSid = env.get('TWILIO_ACCOUNT_SID') ?? '';
const authToken = env.get('TWILIO_AUTH_TOKEN') ?? '';
const publicBaseUrl = env.get('PUBLIC_BASE_URL') ?? '';
const mockMode = env.get('MOCK_MODE') !== 'false';
const db = new SupabaseRest({ url: supabaseUrl, serviceKey });
const repository = new SupabaseHealthToolRepository(db);

serveEdge(async (request) => {
  const input = (await request.json()) as { callId?: unknown; args?: unknown };
  if (typeof input.callId !== 'string')
    return jsonResponse({ error: 'invalid_call_id' }, 400, request);
  const call = await getAuthorizedCall(db, request, input.callId, { supabaseUrl, serviceKey });
  const args = input.args && typeof input.args === 'object' ? (input.args as SymptomPayload) : {};
  try {
    const result = await logSymptomsTool(repository, call, args);
    if (args.consent_only === true) {
      if (mockMode)
        return jsonResponse({ ...result, recording_started: false, mock: true }, 200, request);
      if (call.recordingSid)
        return jsonResponse(
          { ...result, recording_started: true, existing_recording: true },
          200,
          request,
        );
      if (!call.callSid || !accountSid || !authToken || !publicBaseUrl)
        throw new Error('Recording credentials or call metadata are unavailable.');
      const lease = crypto.randomUUID();
      await db.update(
        'calls',
        {
          id: `eq.${call.id}`,
          user_id: `eq.${call.userId}`,
          consent_status: 'eq.given',
          recording_sid: 'is.null',
          recording_start_token: 'is.null',
        },
        { recording_start_token: lease, recording_started_at: new Date().toISOString() },
      );
      const reservation = await db.selectOne<{ recording_start_token: string | null }>('calls', {
        id: `eq.${call.id}`,
        user_id: `eq.${call.userId}`,
        select: 'recording_start_token',
      });
      if (reservation?.recording_start_token !== lease)
        throw new Error('Recording start is already in progress for this call.');
      const callbackUrl = `${publicBaseUrl.replace(/\/$/, '')}/recording-callback`;
      const body = new URLSearchParams({
        RecordingStatusCallback: callbackUrl,
        RecordingStatusCallbackEvent: 'completed absent',
      });
      const response = await fetch(
        `https://api.twilio.com/2010-04-01/Accounts/${accountSid}/Calls/${call.callSid}/Recordings.json`,
        {
          method: 'POST',
          headers: {
            Authorization: `Basic ${btoa(`${accountSid}:${authToken}`)}`,
            'Content-Type': 'application/x-www-form-urlencoded',
          },
          body,
        },
      );
      if (!response.ok) throw new Error(`Twilio recording start failed (${response.status}).`);
      const recording = (await response.json()) as { sid?: unknown };
      if (typeof recording.sid === 'string') {
        await db.update(
          'calls',
          { id: `eq.${call.id}`, user_id: `eq.${call.userId}`, consent_status: 'eq.given' },
          { recording_sid: recording.sid },
        );
      }
      return jsonResponse({ ...result, recording_started: true }, 200, request);
    }
    return jsonResponse(result, 200, request);
  } catch (error) {
    if (error instanceof TypeError)
      return jsonResponse({ error: 'invalid_symptom_payload' }, 400, request);
    throw error;
  }
});
