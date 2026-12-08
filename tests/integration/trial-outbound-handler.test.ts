import { afterEach, describe, expect, it, vi } from 'vitest';

const USER_ID = 'ca0f6749-a68f-48d2-9f4a-a743c1535689';
const CONTACT_ID = '75b6ac8e-64ec-4a60-a56b-d34a87dd0504';
const CALL_SID = `CA${'a'.repeat(32)}`;

async function setup(
  options: {
    reservation?: boolean;
    failReservation?: boolean;
    failInsert?: boolean;
    twilioFailure?: { status: number; code?: number; message?: string };
    trialCredentials?: Partial<Record<string, string>>;
  } = {},
) {
  vi.resetModules();
  const envs: Record<string, string> = {
    SUPABASE_URL: 'https://project.supabase.co',
    SUPABASE_SERVICE_ROLE_KEY: 'local-service-role-secret',
    TWILIO_ACCOUNT_SID: `AC${'b'.repeat(32)}`,
    TWILIO_AUTH_TOKEN: 'production-auth-token-must-not-be-used',
    TWILIO_PHONE_NUMBER: '+919876543210',
    TRIAL_TWILIO_ACCOUNT_SID: `AC${'c'.repeat(32)}`,
    TRIAL_TWILIO_AUTH_TOKEN: 'trial-auth-token-only',
    TRIAL_TWILIO_PHONE_NUMBER: '+919876543211',
    PUBLIC_BASE_URL: 'https://project.supabase.co/functions/v1',
    STREAM_SIGNING_SECRET: 'local-signing-secret',
    MOCK_MODE: 'false',
    TELEPHONY_ENABLED: 'true',
  };
  Object.assign(envs, options.trialCredentials);
  let route: ((request: Request) => Response | Promise<Response>) | undefined;
  const events: string[] = [];
  let twilioCalls = 0;
  const fetchMock = vi.fn(
    async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
      const url = String(input);
      if (url.endsWith('/auth/v1/user')) return Response.json({ id: USER_ID });
      if (url.includes('/rest/v1/contacts?'))
        return Response.json([
          {
            id: CONTACT_ID,
            name: 'Test',
            phone: '+919812345678',
            consent_to_call: true,
            is_sample: false,
          },
        ]);
      if (url.includes('/rest/v1/rpc/reserve_outbound_call_slot')) {
        events.push('reserve');
        if (options.failReservation) return new Response('', { status: 500 });
        return Response.json(options.reservation ?? true);
      }
      if (url.includes('/rest/v1/rpc/release_outbound_call_slot')) {
        events.push('release');
        return Response.json(null);
      }
      if (url.includes('/rest/v1/calls') && init?.method === 'POST') {
        events.push('insert_call');
        if (options.failInsert) return new Response('', { status: 500 });
        const inserted = JSON.parse(String(init.body)) as { id: string };
        return Response.json([{ id: inserted.id }]);
      }
      if (url.includes('/rest/v1/calls') && init?.method === 'PATCH') {
        events.push('update_call');
        return new Response(null, { status: 204 });
      }
      if (url.includes('api.twilio.com')) {
        events.push('twilio');
        twilioCalls++;
        if (options.twilioFailure)
          return Response.json(
            { code: options.twilioFailure.code, message: options.twilioFailure.message },
            { status: options.twilioFailure.status },
          );
        return Response.json({ sid: CALL_SID, status: 'queued' });
      }
      throw new Error(`Unexpected fetch ${url}`);
    },
  );
  vi.stubGlobal('fetch', fetchMock);
  const deno = {
    env: { get: (name: string) => envs[name] },
    serve: (handler: typeof route) => {
      route = handler;
    },
  };
  (globalThis as typeof globalThis & { Deno?: unknown }).Deno = deno;
  await import('../../supabase/functions/trial-outbound/index');
  if (!route) throw new Error('Trial outbound handler was not registered.');

  const invoke = async () =>
    await route!(
      new Request('https://project.supabase.co/functions/v1/trial-outbound', {
        method: 'POST',
        headers: {
          authorization: 'Bearer user-session-token',
          'content-type': 'application/json',
        },
        body: JSON.stringify({ contact_id: CONTACT_ID }),
      }),
    );
  return { invoke, events, fetchMock, getTwilioCalls: () => twilioCalls };
}

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  delete (globalThis as typeof globalThis & { Deno?: unknown }).Deno;
});

describe('Trial outbound call handler', () => {
  it('places a Twilio request only after successful slot reservation', async () => {
    const h = await setup({ reservation: true });
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-10-04T03:30:00.000Z'));
    const response = await h.invoke();
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ status: 'queued', call_sid: CALL_SID });
    expect(h.events.indexOf('reserve')).toBeLessThan(h.events.indexOf('twilio'));
    expect(h.getTwilioCalls()).toBe(1);
    const [twilioUrl, twilioInit] = h.fetchMock.mock.calls.find(([input]) =>
      String(input).includes('api.twilio.com'),
    )!;
    expect(String(twilioUrl)).toContain(`/${`AC${'c'.repeat(32)}`}/Calls.json`);
    const submitted = new URLSearchParams(String(twilioInit?.body));
    expect(submitted.get('From')).toBe('+919876543211');
    expect(atob(new Headers(twilioInit?.headers).get('Authorization')!.slice(6))).toBe(
      `AC${'c'.repeat(32)}:trial-auth-token-only`,
    );
  });

  it.each(['TRIAL_TWILIO_ACCOUNT_SID', 'TRIAL_TWILIO_AUTH_TOKEN', 'TRIAL_TWILIO_PHONE_NUMBER'])(
    'fails safely when %s is missing and never falls back to production credentials',
    async (name) => {
      const h = await setup({ trialCredentials: { [name]: '' } });
      vi.useFakeTimers();
      vi.setSystemTime(new Date('2026-10-04T03:30:00.000Z'));
      const response = await h.invoke();
      expect(response.status).toBe(503);
      expect(await response.json()).toEqual({
        error: 'trial_twilio_credentials_missing',
        missing: [name],
      });
      expect(h.getTwilioCalls()).toBe(0);
    },
  );

  it('does not create a call or invoke Twilio when slot reservation is rejected', async () => {
    const h = await setup({ reservation: false });
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-10-04T03:30:00.000Z'));
    const response = await h.invoke();
    expect(response.status).toBe(429);
    expect(await response.json()).toEqual({ error: 'outbound_call_limit_reached' });
    expect(h.events).toEqual(['reserve']);
    expect(h.getTwilioCalls()).toBe(0);
  });

  it('returns Twilio status/code and a diagnostic ID, logs only redacted provider details, and releases the slot', async () => {
    const h = await setup({
      twilioFailure: {
        status: 401,
        code: 20003,
        message: 'Authentication failed for ACcccccccccccccccccccccccccccccccc to +919812345678',
      },
    });
    const log = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-10-04T03:30:00.000Z'));
    const response = await h.invoke();
    const body = await response.json();
    expect(response.status).toBe(502);
    expect(body).toMatchObject({
      error: 'twilio_call_rejected',
      provider_http_status: 401,
      provider_code: 20003,
    });
    expect(body.diagnostic_id).toMatch(/^[0-9a-f-]{36}$/i);
    expect(h.events).toEqual(['reserve', 'insert_call', 'twilio', 'update_call', 'release']);
    expect(h.getTwilioCalls()).toBe(1);
    const logged = String(log.mock.calls[0]?.[0]);
    expect(logged).toContain('Authentication failed');
    expect(logged).toContain('[REDACTED]');
    expect(logged.match(/\[REDACTED\]/g)).toHaveLength(2);
    expect(logged).not.toContain('ACcccccccccccccccccccccccccccccccc');
    expect(logged).not.toContain('+919812345678');
    log.mockRestore();
  });

  it('fails closed when slot reservation RPC fails', async () => {
    const h = await setup({ failReservation: true });
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-10-04T03:30:00.000Z'));
    const response = await h.invoke();
    expect(response.status).toBe(503);
    expect(await response.json()).toEqual({ error: 'outbound_call_slot_unavailable' });
    expect(h.events).toEqual(['reserve', 'release']);
    expect(h.getTwilioCalls()).toBe(0);
  });

  it('releases the reserved slot if creating the call record fails', async () => {
    const h = await setup({ failInsert: true });
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-10-04T03:30:00.000Z'));
    const response = await h.invoke();
    expect(response.status).toBe(503);
    expect(await response.json()).toEqual({ error: 'trial_call_record_failed' });
    expect(h.events).toEqual(['reserve', 'insert_call', 'update_call', 'release']);
    expect(h.getTwilioCalls()).toBe(0);
  });

  it('rejects outside 09:00–19:00 IST before authentication or provider access', async () => {
    const h = await setup({ reservation: true });
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-10-04T13:30:00.000Z'));
    const response = await h.invoke();
    expect(response.status).toBe(403);
    expect(await response.json()).toEqual({ error: 'outside_calling_hours_ist' });
    expect(h.events).toEqual([]);
    expect(h.getTwilioCalls()).toBe(0);
  });
});
