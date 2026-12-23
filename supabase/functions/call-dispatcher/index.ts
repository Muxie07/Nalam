/**
 * Places queued calls (call_jobs) for every operator: run every minute by pg_cron
 * (migration 202612230016) and woken by call-status when a call ends and frees a slot.
 * Service key only. Does nothing while phone calling is inactive, in mock mode, or outside
 * calling hours (IST); the database enforces each operator's concurrency cap and retries.
 */
import { dialConfigFromEnv, dispatchQueuedCalls } from '../_shared/call-dispatch.ts';
import { SupabaseRest } from '../_shared/database.ts';
import { positiveInteger, runtimeEnv } from '../_shared/env.ts';
import { jsonResponse, serveEdge } from '../_shared/http.ts';
import { isTelephonyEnabled, parseCallingWindow } from '../_shared/telephony.ts';

const env = runtimeEnv();
const supabaseUrl = env.get('SUPABASE_URL') ?? '';
const serviceKey = env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
const db = new SupabaseRest({ url: supabaseUrl, serviceKey });
const callingWindow = parseCallingWindow(env.get('CALL_WINDOW_START'), env.get('CALL_WINDOW_END'));

serveEdge(async (request) => {
  if (!serviceKey || request.headers.get('authorization') !== `Bearer ${serviceKey}`)
    return jsonResponse({ error: 'service_auth_required' }, 401, request);
  if (!isTelephonyEnabled(env.get('TELEPHONY_ENABLED')))
    return jsonResponse({ dispatched: 0, skipped: 'telephony_disabled' }, 200, request);
  if (env.get('MOCK_MODE') !== 'false')
    return jsonResponse({ mock: true, dispatched: 0 }, 200, request);
  const config = dialConfigFromEnv((name) => env.get(name));
  if (!config) return jsonResponse({ error: 'telephony_configuration_incomplete' }, 503, request);
  const callsPerSecond = Number(env.get('TWILIO_CALLS_PER_SECOND'));
  const dispatch = await dispatchQueuedCalls(db, config, {
    // One run stays well inside the function's wall-clock limit at 1 call per second.
    limit: Math.min(100, positiveInteger(env.get('DISPATCH_BATCH_LIMIT'), 25)),
    callsPerSecond: Number.isFinite(callsPerSecond) && callsPerSecond > 0 ? callsPerSecond : 1,
    window: callingWindow,
    defaultVoice: env.get('GEMINI_VOICE') ?? 'Charon',
  });
  if (dispatch.outsideCallingHours)
    return jsonResponse({ dispatched: 0, skipped: 'outside_calling_hours_ist' }, 200, request);
  const started = dispatch.results.filter((result) => result.status === 'started').length;
  console.info(
    JSON.stringify({
      gate: 'dispatcher.run',
      claimed: dispatch.results.length,
      started,
      failed: dispatch.results.length - started,
    }),
  );
  return jsonResponse(
    {
      dispatched: started,
      failed: dispatch.results
        .filter((result) => result.status === 'failed')
        .map(({ job_id, failure_code, failure_stage }) => ({
          job_id,
          failure_code,
          failure_stage,
        })),
    },
    200,
    request,
  );
});
