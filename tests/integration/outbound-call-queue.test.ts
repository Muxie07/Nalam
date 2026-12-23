// outbound-call with the queue: every eligible contact is stored as a job, only the claimed ones
// are dialled now, and the response says which contacts wait in the queue. Fake database and
// fake Twilio; no network.
import { afterEach, describe, expect, it, vi } from 'vitest';

const USER_ID = 'ca0f6749-a68f-48d2-9f4a-a743c1535689';
const ids = [1, 2, 3, 4, 5].map((n) => `75b6ac8e-64ec-4a60-a56b-d34a87dd050${n}`);

async function setup(
  claimCount: number,
  jobStatus: (id: string) => { job_status: string; created: boolean },
) {
  vi.resetModules();
  const envs: Record<string, string> = {
    SUPABASE_URL: 'https://project.supabase.co',
    SUPABASE_SERVICE_ROLE_KEY: 'local-service-role-secret',
    TWILIO_ACCOUNT_SID: `AC${'b'.repeat(32)}`,
    TWILIO_AUTH_TOKEN: 'test-token',
    TWILIO_PHONE_NUMBER: '+15005550006',
    PUBLIC_BASE_URL: 'https://project.supabase.co/functions/v1',
    VOICE_STREAM_URL: 'wss://relay.example.test',
    STREAM_SIGNING_SECRET: 'local-signing-secret',
    MOCK_MODE: 'false',
    TELEPHONY_ENABLED: 'true',
    CALL_WINDOW_START: '00:00',
    CALL_WINDOW_END: '24:00',
    TWILIO_CALLS_PER_SECOND: '100',
  };
  const rpcs: Array<{ name: string; body: Record<string, unknown> }> = [];
  let twilio = 0;
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.endsWith('/auth/v1/user')) return Response.json({ id: USER_ID });
      if (url.includes('/rest/v1/contacts?'))
        return Response.json(
          ids.map((id, n) => ({
            id,
            name: `C${n}`,
            phone: `+9190000000${n}`,
            consent_to_call: true,
            is_sample: false,
          })),
        );
      const rpc = /\/rpc\/([a-z_]+)$/.exec(url)?.[1];
      if (rpc) {
        const body = JSON.parse(String(init?.body)) as Record<string, unknown>;
        rpcs.push({ name: rpc, body });
        if (rpc === 'enqueue_call_jobs')
          return Response.json(
            (body.p_contact_ids as string[]).map((id) => ({
              contact_id: id,
              job_id: `job-${id.slice(-1)}`,
              ...jobStatus(id),
            })),
          );
        if (rpc === 'claim_call_jobs')
          return Response.json(
            ids.slice(0, claimCount).map((id, n) => ({
              job_id: `job-${id.slice(-1)}`,
              call_id: `11111111-1111-4111-8111-11111111111${n}`,
              user_id: USER_ID,
              contact_id: id,
              contact_name: `C${n}`,
              to_number: `+9190000000${n}`,
              voice: 'Charon',
              attempt: 1,
            })),
          );
        return Response.json(null);
      }
      if (url.includes('/rest/v1/calls') && init?.method === 'PATCH')
        return new Response(null, { status: 204 });
      if (url.includes('api.twilio.com'))
        return Response.json({ sid: `CA${String((twilio += 1)).padStart(32, '0')}` });
      throw new Error(`Unexpected fetch ${url}`);
    }),
  );
  let route: ((request: Request) => Response | Promise<Response>) | undefined;
  (globalThis as typeof globalThis & { Deno?: unknown }).Deno = {
    env: { get: (name: string) => envs[name] },
    serve: (handler: typeof route) => {
      route = handler;
    },
  };
  await import('../../supabase/functions/outbound-call/index');
  const response = await route!(
    new Request('https://project.supabase.co/functions/v1/outbound-call', {
      method: 'POST',
      headers: { authorization: 'Bearer user-session-token' },
      body: JSON.stringify({ contact_ids: ids }),
    }),
  );
  return { response, rpcs, twilio: () => twilio };
}

afterEach(() => {
  vi.unstubAllGlobals();
  delete (globalThis as typeof globalThis & { Deno?: unknown }).Deno;
});

describe('outbound-call with the durable queue', () => {
  it('queues all five, dials the two the cap allows, and reports three queued', async () => {
    const h = await setup(2, () => ({ job_status: 'queued', created: true }));
    expect(h.response.status).toBe(200);
    const body = (await h.response.json()) as {
      started: number;
      queued_contact_ids: string[];
      pending_contact_ids: string[];
      results: Array<{ contact_id: string; status: string }>;
    };
    expect(body.started).toBe(2);
    expect(body.queued_contact_ids).toEqual(ids.slice(2));
    expect(body.pending_contact_ids).toEqual([]);
    expect(h.twilio()).toBe(2);
    expect(h.rpcs.map((r) => r.name)).toEqual([
      'enqueue_call_jobs',
      'claim_call_jobs',
      'mark_call_job_placed',
      'mark_call_job_placed',
    ]);
    expect(h.rpcs[1].body).toMatchObject({ p_user_id: USER_ID, p_limit: 5 });
  });

  it('reports a contact already on the line as skipped, not queued twice', async () => {
    const h = await setup(0, (id) =>
      id === ids[0]
        ? { job_status: 'in_call', created: false }
        : { job_status: 'queued', created: true },
    );
    const body = (await h.response.json()) as {
      results: Array<{ contact_id: string; status: string; failure_code?: string }>;
    };
    expect(body.results[0]).toEqual({
      contact_id: ids[0],
      status: 'skipped',
      failure_code: 'already_active',
    });
    expect(body.results.slice(1).every((r) => r.status === 'queued')).toBe(true);
    expect(h.twilio()).toBe(0);
  });
});
