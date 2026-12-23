import { getRequestUserId } from '../_shared/authorization.ts';
import { SupabaseRest } from '../_shared/database.ts';
import { runtimeEnv } from '../_shared/env.ts';
import { jsonResponse, serveEdge } from '../_shared/http.ts';
import { dialConfigFromEnv, dispatchQueuedCalls } from '../_shared/call-dispatch.ts';
import {
  isE164,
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

interface EnqueuedJob extends Record<string, unknown> {
  contact_id: string;
  job_id: string;
  job_status: string;
  created: boolean;
}

/** Contacts per request; the queue holds them, so this only bounds one request's size. */
const MAX_CONTACTS_PER_REQUEST = 200;
/**
 * Jobs dialled inside this request. At Twilio's default 1 call per second this keeps the
 * response under ~10 s; call-dispatcher places the rest.
 */
const SYNC_DISPATCH_LIMIT = 10;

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
    ids.length > MAX_CONTACTS_PER_REQUEST ||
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

  const config = dialConfigFromEnv((name) => env.get(name));
  if (!config) return jsonResponse({ error: 'telephony_configuration_incomplete' }, 503, request);

  // Every eligible contact becomes a durable job; the first free slots are dialled now, the
  // rest by call-dispatcher (scheduled, and woken when a call ends).
  const queued = await db.rpc<EnqueuedJob[]>('enqueue_call_jobs', {
    p_user_id: userId,
    p_contact_ids: eligible.map((contact) => contact.id),
  });
  const dispatch = await dispatchQueuedCalls(db, config, {
    userId,
    limit: Math.min(eligible.length, SYNC_DISPATCH_LIMIT),
    callsPerSecond: positiveNumber(env.get('TWILIO_CALLS_PER_SECOND'), 1),
    window: callingWindow,
    defaultVoice: env.get('GEMINI_VOICE') ?? 'Charon',
  });
  const placed = new Map(dispatch.results.map((result) => [result.contact_id, result]));
  const jobs = new Map(queued.map((job) => [job.contact_id, job]));
  const results = eligible.map((contact) => {
    const result = placed.get(contact.id);
    if (result) return result;
    const job = jobs.get(contact.id);
    if (job && !job.created && job.job_status !== 'queued')
      return { contact_id: contact.id, status: 'skipped', failure_code: 'already_active' };
    return { contact_id: contact.id, status: 'queued', job_id: job?.job_id };
  });
  return jsonResponse(
    {
      mock: false,
      // Includes earlier queued jobs of this operator that were dialled by this request.
      started: dispatch.results.filter((item) => item.status === 'started').length,
      queued_contact_ids: results
        .filter((item) => item.status === 'queued')
        .map((item) => item.contact_id),
      // Nothing is left for the operator to resubmit: queued contacts are dialled automatically.
      pending_contact_ids: [],
      results,
    },
    200,
    request,
  );
});

function positiveNumber(value: string | undefined, fallback: number): number {
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}
