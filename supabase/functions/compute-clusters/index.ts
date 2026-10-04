import { SupabaseRest } from '../_shared/database.ts';
import { runtimeEnv } from '../_shared/env.ts';
import { jsonResponse, serveEdge } from '../_shared/http.ts';
import { computeClusterSignals, type ClusterCallInput } from '../_shared/clusters.ts';

interface CallRow extends Record<string, unknown> {
  id: string;
  user_id: string;
  contact_id: string | null;
  started_at: string;
}
interface ContactRow extends Record<string, unknown> {
  id: string;
  user_id: string;
  district: string | null;
  ward: string | null;
  is_sample: boolean;
}
interface SymptomRow extends Record<string, unknown> {
  call_id: string;
  user_id: string;
  anyone_with_fever: boolean;
}
interface SettingRow extends Record<string, unknown> {
  user_id: string;
  cluster_rate_threshold: number;
  cluster_min_reports: number;
}
interface ExistingCluster extends Record<string, unknown> {
  id: string;
  status: 'open' | 'ack';
}
interface ActiveCluster extends Record<string, unknown> {
  id: string;
  user_id: string;
  district: string;
  ward: string | null;
}

const env = runtimeEnv();
const supabaseUrl = env.get('SUPABASE_URL') ?? '';
const serviceKey = env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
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
    return jsonResponse({ mock: true, evaluated: 0, clusters: 0 }, 200, request);
  const now = new Date();
  const windowStart = new Date(now.getTime() - 72 * 60 * 60 * 1000);
  const [calls, contacts, settings] = await Promise.all([
    selectAll<CallRow>('calls', {
      select: 'id,user_id,contact_id,started_at',
      status: 'eq.completed',
      started_at: `gte.${windowStart.toISOString()}`,
    }),
    selectAll<ContactRow>('contacts', {
      select: 'id,user_id,district,ward,is_sample',
      is_sample: 'eq.false',
      user_id: 'not.is.null',
    }),
    selectAll<SettingRow>('settings', {
      select: 'user_id,cluster_rate_threshold,cluster_min_reports',
    }),
  ]);
  const realContacts = new Map(
    contacts.filter((contact) => !contact.is_sample).map((contact) => [contact.id, contact]),
  );
  const validCalls = calls.filter((call) => call.contact_id && realContacts.has(call.contact_id));
  const symptoms: SymptomRow[] = [];
  for (let offset = 0; offset < validCalls.length; offset += 150) {
    const pageCalls = validCalls.slice(offset, offset + 150);
    if (pageCalls.length === 0) continue;
    symptoms.push(
      ...(await db.select<SymptomRow>('symptom_reports', {
        select: 'call_id,user_id,anyone_with_fever',
        call_id: `in.(${pageCalls.map((call) => call.id).join(',')})`,
        user_id: `in.(${[...new Set(pageCalls.map((call) => call.user_id))].join(',')})`,
      })),
    );
  }
  const reportByCall = new Map(symptoms.map((report) => [report.call_id, report]));
  const callsByUser = new Map<string, ClusterCallInput[]>();
  for (const call of validCalls) {
    const contact = realContacts.get(call.contact_id ?? '');
    const report = reportByCall.get(call.id);
    if (!contact?.district || !report || report.user_id !== call.user_id) continue;
    const group = callsByUser.get(call.user_id) ?? [];
    group.push({
      callId: call.id,
      district: contact.district,
      ward: contact.ward ?? undefined,
      reachedAt: call.started_at,
      symptomReport: { anyoneWithFever: report.anyone_with_fever },
    });
    callsByUser.set(call.user_id, group);
  }
  const settingByUser = new Map(settings.map((setting) => [setting.user_id, setting]));
  let evaluated = 0;
  let clusterCount = 0;
  const activeSignalKeys = new Set<string>();
  for (const [userId, rows] of callsByUser) {
    const setting = settingByUser.get(userId);
    const signals = computeClusterSignals(
      rows,
      now,
      setting?.cluster_rate_threshold ?? Number(env.get('CLUSTER_RATE_THRESHOLD') ?? 0.1),
      setting?.cluster_min_reports ?? Number(env.get('CLUSTER_MIN_REPORTS') ?? 5),
    );
    evaluated += 1;
    for (const signal of signals) {
      activeSignalKeys.add(`${userId}\u0000${signal.district}\u0000${signal.ward ?? ''}`);
      const areaFilter = signal.ward ? { ward: `eq.${signal.ward}` } : { ward: 'is.null' };
      const prior = await db.selectOne<ExistingCluster>('outbreak_clusters', {
        user_id: `eq.${userId}`,
        district: `eq.${signal.district}`,
        ...areaFilter,
        status: 'in.(open,ack)',
        window_end: `gte.${windowStart.toISOString()}`,
        select: 'id,status',
        order: 'window_end.desc',
      });
      const row = {
        district: signal.district,
        ward: signal.ward ?? null,
        window_start: signal.windowStart,
        window_end: signal.windowEnd,
        fever_reports: signal.feverReports,
        total_reached: signal.totalReached,
        rate: signal.rate,
        user_id: userId,
      };
      if (prior)
        await db.update(
          'outbreak_clusters',
          { id: `eq.${prior.id}`, user_id: `eq.${userId}` },
          row,
        );
      else {
        try {
          await db.insert('outbreak_clusters', row);
        } catch (error) {
          const raced = await db.selectOne<ExistingCluster>('outbreak_clusters', {
            user_id: `eq.${userId}`,
            district: `eq.${signal.district}`,
            ...areaFilter,
            status: 'in.(open,ack)',
            select: 'id,status',
          });
          if (!raced) throw error;
          await db.update(
            'outbreak_clusters',
            { id: `eq.${raced.id}`, user_id: `eq.${userId}` },
            row,
          );
        }
      }
      clusterCount += 1;
    }
  }
  const openClusters = await selectAll<ActiveCluster>('outbreak_clusters', {
    select: 'id,user_id,district,ward',
    status: 'in.(open,ack)',
  });
  for (const cluster of openClusters) {
    const key = `${cluster.user_id}\u0000${cluster.district}\u0000${cluster.ward ?? ''}`;
    if (!activeSignalKeys.has(key))
      await db.update(
        'outbreak_clusters',
        { id: `eq.${cluster.id}`, user_id: `eq.${cluster.user_id}` },
        { status: 'closed' },
      );
  }
  return jsonResponse(
    { mock: false, evaluated, clusters: clusterCount, label: 'Signal for human review' },
    200,
    request,
  );
});
