import { SupabaseRest } from '../_shared/database.ts';
import { runtimeEnv } from '../_shared/env.ts';
import { jsonResponse, serveEdge } from '../_shared/http.ts';

interface CallRow extends Record<string, unknown> {
  id: string;
  user_id: string;
  started_at: string;
  recording_sid: string;
}
interface SettingRow extends Record<string, unknown> {
  user_id: string;
  recording_retention_days: number;
}

const env = runtimeEnv();
const supabaseUrl = env.get('SUPABASE_URL') ?? '';
const serviceKey = env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
const accountSid = env.get('TWILIO_ACCOUNT_SID') ?? '';
const authToken = env.get('TWILIO_AUTH_TOKEN') ?? '';
const db = new SupabaseRest({ url: supabaseUrl, serviceKey });

async function selectAll<T extends Record<string, unknown>>(
  table: string,
  filters: Record<string, string>,
): Promise<T[]> {
  const rows: T[] = [];
  for (let offset = 0; offset < 100_000; offset += 500) {
    const page = await db.select<T>(table, { ...filters, limit: '500', offset: String(offset) });
    rows.push(...page);
    if (page.length < 500) return rows;
  }
  throw new Error(`The ${table} scan exceeded its safety limit.`);
}

serveEdge(async (request) => {
  if (request.headers.get('authorization') !== `Bearer ${serviceKey}`)
    return jsonResponse({ error: 'service_auth_required' }, 401, request);
  if (env.get('MOCK_MODE') !== 'false')
    return jsonResponse({ mock: true, scanned: 0, deleted: 0 }, 200, request);
  if (!accountSid || !authToken)
    return jsonResponse({ error: 'telephony_configuration_incomplete' }, 503, request);
  const [calls, settings] = await Promise.all([
    selectAll<CallRow>('calls', {
      select: 'id,user_id,started_at,recording_sid',
      recording_sid: 'not.is.null',
      consent_status: 'eq.given',
    }),
    selectAll<SettingRow>('settings', { select: 'user_id,recording_retention_days' }),
  ]);
  const retention = new Map(
    settings.map((setting) => [setting.user_id, setting.recording_retention_days]),
  );
  let deleted = 0;
  let failed = 0;
  for (const call of calls) {
    const days = retention.get(call.user_id) ?? Number(env.get('RECORDING_RETENTION_DAYS') ?? 30);
    const expiresAt = Date.parse(call.started_at) + days * 24 * 60 * 60 * 1000;
    if (!Number.isFinite(expiresAt) || expiresAt > Date.now()) continue;
    if (!/^RE[0-9a-f]{32}$/i.test(call.recording_sid)) {
      failed += 1;
      continue;
    }
    const response = await fetch(
      `https://api.twilio.com/2010-04-01/Accounts/${accountSid}/Recordings/${call.recording_sid}.json`,
      {
        method: 'DELETE',
        headers: { Authorization: `Basic ${btoa(`${accountSid}:${authToken}`)}` },
      },
    );
    if (!response.ok && response.status !== 404) {
      failed += 1;
      continue;
    }
    await db.update(
      'calls',
      { id: `eq.${call.id}`, user_id: `eq.${call.user_id}` },
      { recording_sid: null, recording_url: null, recording_duration: null },
    );
    deleted += 1;
  }
  return jsonResponse({ mock: false, scanned: calls.length, deleted, failed }, 200, request);
});
