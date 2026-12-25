// The call dispatcher: calling hours, CPS pacing, reporting provider outcomes back to the queue,
// and the relay's slot heartbeat. No network: the database and Twilio are fakes.
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  type ClaimedCall,
  dialConfigFromEnv,
  type DialConfig,
  dispatchQueuedCalls,
  placeClaimedCall,
} from '../../supabase/functions/_shared/call-dispatch';
import { SupabaseRest } from '../../supabase/functions/_shared/database';
import { startSlotHeartbeat } from '../../supabase/functions/_shared/slot-heartbeat';
import { DEFAULT_CALLING_WINDOW } from '../../supabase/functions/_shared/telephony';

const CONFIG: DialConfig = {
  accountSid: `AC${'b'.repeat(32)}`,
  authToken: 'test-token',
  fromNumber: '+15005550006',
  publicBase: 'https://project.supabase.co/functions/v1',
  streamUrl: 'wss://relay.example.test',
  signingSecret: 'local-signing-secret',
  streamSecret: 'local-signing-secret',
};
/** 12:00 IST. */
const NOON_IST = new Date('2026-12-23T06:30:00Z');
/** 21:00 IST. */
const NIGHT_IST = new Date('2026-12-23T15:30:00Z');

const claim = (n: number): ClaimedCall => ({
  job_id: `job-${n}`,
  call_id: `75b6ac8e-64ec-4a60-a56b-d34a87dd050${n}`,
  user_id: 'user-1',
  contact_id: `contact-${n}`,
  contact_name: `Contact ${n}`,
  to_number: `+9190000000${n}`,
  voice: 'Charon',
  attempt: 1,
});

interface Recorded {
  url: string;
  method: string;
  body: string;
}

/** Fake PostgREST plus fake Twilio in one fetch; `twilio` decides each provider answer. */
function fakeBackend(claims: ClaimedCall[], twilio: (n: number) => Response | Promise<Response>) {
  const requests: Recorded[] = [];
  let twilioCalls = 0;
  const fetcher = (async (input: string | URL, init: RequestInit = {}) => {
    const url = String(input);
    const body = typeof init.body === 'string' ? init.body : String(init.body ?? '');
    requests.push({ url, method: init.method ?? 'GET', body });
    if (url.includes('/rpc/claim_call_jobs')) return Response.json(claims);
    if (url.includes('api.twilio.com')) return await twilio((twilioCalls += 1));
    if (url.includes('/rpc/')) return Response.json(null);
    return new Response(null, { status: 204 });
  }) as typeof fetch;
  return {
    db: new SupabaseRest({ url: 'https://db.test', serviceKey: 'k' }, fetcher),
    fetcher,
    requests,
    rpc: (name: string) =>
      requests.filter((r) => r.url.endsWith(`/rpc/${name}`)).map((r) => JSON.parse(r.body)),
  };
}

const twilioOk = (n: number) => Response.json({ sid: `CA${String(n).padStart(32, '0')}` });

afterEach(() => vi.useRealTimers());

describe('dispatchQueuedCalls', () => {
  it('claims nothing outside calling hours (IST)', async () => {
    const backend = fakeBackend([claim(1)], twilioOk);
    const result = await dispatchQueuedCalls(backend.db, CONFIG, {
      limit: 10,
      callsPerSecond: 1,
      window: DEFAULT_CALLING_WINDOW,
      defaultVoice: 'Charon',
      now: NIGHT_IST,
      fetcher: backend.fetcher,
    });
    expect(result).toEqual({ outsideCallingHours: true, results: [] });
    expect(backend.requests).toEqual([]);
  });

  it('asks the database for at most the limit, for one tenant when given', async () => {
    const backend = fakeBackend([], twilioOk);
    await dispatchQueuedCalls(backend.db, CONFIG, {
      userId: 'user-1',
      limit: 500,
      callsPerSecond: 1,
      window: DEFAULT_CALLING_WINDOW,
      defaultVoice: 'Charon',
      now: NOON_IST,
    });
    expect(backend.rpc('claim_call_jobs')).toEqual([
      {
        p_limit: 200,
        p_from_number: CONFIG.fromNumber,
        p_default_voice: 'Charon',
        p_user_id: 'user-1',
      },
    ]);
  });

  it('spaces provider requests to the calls-per-second limit and marks placed jobs', async () => {
    const backend = fakeBackend([claim(1), claim(2), claim(3)], twilioOk);
    const waits: number[] = [];
    const result = await dispatchQueuedCalls(backend.db, CONFIG, {
      limit: 3,
      callsPerSecond: 2,
      window: DEFAULT_CALLING_WINDOW,
      defaultVoice: 'Charon',
      now: NOON_IST,
      fetcher: backend.fetcher,
      sleep: async (ms) => void waits.push(ms),
    });
    expect(waits).toEqual([500, 500]);
    expect(result.results.map((r) => r.status)).toEqual(['started', 'started', 'started']);
    expect(backend.rpc('mark_call_job_placed').map((a) => a.p_job_id)).toEqual([
      'job-1',
      'job-2',
      'job-3',
    ]);
    const twilio = backend.requests.filter((r) => r.url.includes('api.twilio.com'));
    expect(twilio).toHaveLength(3);
    const form = new URLSearchParams(twilio[0].body);
    expect(form.get('To')).toBe('+91900000001');
    expect(form.get('Twiml')).toContain('wss://relay.example.test');
    expect(form.get('StatusCallback')).toContain(`callId=${claim(1).call_id}`);
  });
});

describe('placeClaimedCall failures', () => {
  it.each([
    ['an invalid number', 400, { code: 21211, message: 'Invalid To number +919000000001' }, true],
    ['an opted-out number', 400, { code: 21610, message: 'unsubscribed' }, true],
    ['a provider outage', 503, { code: 20503, message: 'Service unavailable' }, false],
    ['too many requests', 429, { code: 20429, message: 'Too Many Requests' }, false],
  ])('reports %s to the job and frees the call', async (_label, status, body, permanent) => {
    const backend = fakeBackend([], () => Response.json(body, { status }));
    const result = await placeClaimedCall(backend.db, CONFIG, claim(1), backend.fetcher);
    expect(result).toMatchObject({ status: 'failed', failure_code: `twilio_${body.code}` });
    // The phone number never reaches the operator's diagnostics.
    expect(JSON.stringify(result)).not.toContain('+919000000001');
    expect(backend.rpc('record_call_job_error')).toEqual([
      { p_job_id: 'job-1', p_error: `twilio_${body.code}`, p_permanent: permanent },
    ]);
    const failed = backend.requests.find((r) => r.method === 'PATCH');
    expect(failed?.url).toContain('status=eq.active');
    expect(JSON.parse(failed!.body).status).toBe('failed');
    expect(backend.rpc('release_outbound_call_slot')).toEqual([{ p_call_id: claim(1).call_id }]);
  });

  it('does not mark a call failed once the provider accepted it', async () => {
    let patches = 0;
    const fetcher = (async (input: string | URL, init: RequestInit = {}) => {
      const url = String(input);
      if (url.includes('api.twilio.com')) return twilioOk(1);
      if (init.method === 'PATCH') {
        patches += 1;
        return new Response(null, { status: 500 });
      }
      return Response.json(null);
    }) as typeof fetch;
    const db = new SupabaseRest({ url: 'https://db.test', serviceKey: 'k' }, fetcher);
    const result = await placeClaimedCall(db, CONFIG, claim(1), fetcher);
    expect(result).toMatchObject({ status: 'failed', failure_stage: 'save_provider_call_id' });
    // Only the call_sid save was attempted; the live call is left for its status callback.
    expect(patches).toBe(1);
  });
});

describe('dialConfigFromEnv', () => {
  const env: Record<string, string> = {
    TWILIO_ACCOUNT_SID: CONFIG.accountSid,
    TWILIO_AUTH_TOKEN: 'test-token',
    TWILIO_PHONE_NUMBER: '+15005550006',
    PUBLIC_BASE_URL: 'https://project.supabase.co/functions/v1/',
    VOICE_STREAM_URL: 'wss://relay.example.test',
    STREAM_SIGNING_SECRET: 'local-signing-secret',
  };
  it('reads a complete configuration', () => {
    expect(dialConfigFromEnv((name) => env[name])?.publicBase).toBe(
      'https://project.supabase.co/functions/v1',
    );
  });
  it.each(['TWILIO_AUTH_TOKEN', 'STREAM_SIGNING_SECRET', 'VOICE_STREAM_URL'])(
    'refuses to dial without %s',
    (missing) => {
      expect(dialConfigFromEnv((name) => (name === missing ? undefined : env[name]))).toBeNull();
    },
  );
});

describe('slot heartbeat', () => {
  it('beats at once and every interval, then stops when the call ends', async () => {
    vi.useFakeTimers();
    const beats: number[] = [];
    const stop = startSlotHeartbeat({
      beat: async (ttl) => (beats.push(ttl), true),
      log: () => undefined,
      intervalMs: 45_000,
      ttlSeconds: 150,
    });
    await vi.advanceTimersByTimeAsync(0);
    await vi.advanceTimersByTimeAsync(90_000);
    expect(beats).toEqual([150, 150, 150]);
    stop();
    await vi.advanceTimersByTimeAsync(90_000);
    expect(beats).toHaveLength(3);
  });

  it('stops when the slot is gone, and keeps trying after a database error', async () => {
    vi.useFakeTimers();
    const answers: Array<boolean | Error> = [new Error('db down'), true, false, true];
    const logs: string[] = [];
    let calls = 0;
    startSlotHeartbeat({
      beat: async () => {
        const answer = answers[calls++];
        if (answer instanceof Error) throw answer;
        return answer;
      },
      log: (event) => void logs.push(event),
      intervalMs: 1_000,
    });
    await vi.advanceTimersByTimeAsync(10_000);
    expect(calls).toBe(3);
    expect(logs).toEqual(['slot.heartbeat_failed', 'slot.heartbeat_lost']);
  });
});
