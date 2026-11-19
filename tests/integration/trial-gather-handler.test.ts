import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  decryptTrialState,
  encryptTrialResult,
  encryptTrialState,
  type TrialState,
} from '../../supabase/functions/_shared/trial-state';

const CALL_ID = '75b6ac8e-64ec-4a60-a56b-d34a87dd0504';
const CALL_SID = `CA${'a'.repeat(32)}`;
const SIGNING = 'test-stream-secret';
const AUTH = 'test-twilio-auth-token';
const KEY = btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(32))));

async function sign(url: string, params: URLSearchParams, authToken = AUTH): Promise<string> {
  let payload = url;
  for (const name of [...new Set([...params.keys()])].sort())
    for (const value of params.getAll(name)) payload += name + value;
  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(authToken),
    { name: 'HMAC', hash: 'SHA-1' },
    false,
    ['sign'],
  );
  const bytes = new Uint8Array(
    await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(payload)),
  );
  return btoa(String.fromCharCode(...bytes));
}

async function setup(
  options: {
    gemini?: () => Promise<Response>;
    failClaim?: boolean;
    failStart?: boolean;
    failComplete?: boolean;
    failFail?: boolean;
    delayGemini?: boolean;
    trialAuthToken?: string;
  } = {},
) {
  vi.resetModules();
  const rows = new Map<string, { status: string; claim: string; result: string | null }>();
  let geminiCalls = 0;
  const order: string[] = [];
  const claimedTurnIds: string[] = [];
  const fetchMock = vi.fn(
    async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
      const url = String(input);
      if (url.includes('/rest/v1/rpc/claim_trial_gather_turn')) {
        order.push('claim');
        if (options.failClaim) return new Response('', { status: 500 });
        const args = JSON.parse(String(init?.body)) as {
          p_call_sid: string;
          p_turn_id: string;
          p_claim_token: string;
        };
        claimedTurnIds.push(args.p_turn_id);
        const id = `${args.p_call_sid}:${args.p_turn_id}`;
        const old = rows.get(id);
        if (!old) {
          rows.set(id, { status: 'processing', claim: args.p_claim_token, result: null });
          return Response.json([
            { result: 'claimed', active_claim: args.p_claim_token, encrypted_result: null },
          ]);
        }
        if (old.status === 'completed')
          return Response.json([
            { result: 'completed', active_claim: null, encrypted_result: old.result },
          ]);
        if (old.status === 'outcome_unknown')
          return Response.json([
            { result: 'outcome_unknown', active_claim: null, encrypted_result: null },
          ]);
        return Response.json([
          { result: 'processing', active_claim: null, encrypted_result: null },
        ]);
      }
      if (url.includes('/rest/v1/rpc/start_trial_gather_turn')) {
        order.push('start');
        if (options.failStart) return new Response('', { status: 500 });
        const args = JSON.parse(String(init?.body)) as {
          p_call_sid: string;
          p_turn_id: string;
          p_claim_token: string;
        };
        const row = rows.get(`${args.p_call_sid}:${args.p_turn_id}`);
        if (!row || row.claim !== args.p_claim_token || row.status !== 'processing')
          return Response.json(false);
        row.status = 'outcome_unknown';
        return Response.json(true);
      }
      if (url.includes('/rest/v1/rpc/complete_trial_gather_turn')) {
        order.push('complete');
        if (options.failComplete) return new Response('', { status: 500 });
        const args = JSON.parse(String(init?.body)) as {
          p_call_sid: string;
          p_turn_id: string;
          p_claim_token: string;
          p_encrypted_result: string;
        };
        const row = rows.get(`${args.p_call_sid}:${args.p_turn_id}`);
        if (!row || row.claim !== args.p_claim_token || row.status !== 'outcome_unknown')
          return Response.json(false);
        row.status = 'completed';
        row.result = args.p_encrypted_result;
        return Response.json(true);
      }
      if (url.includes('/rest/v1/rpc/fail_trial_gather_turn')) {
        order.push('fail');
        if (options.failFail) return new Response('', { status: 500 });
        return Response.json(false);
      }
      if (url.includes('/rest/v1/calls?'))
        return Response.json([
          { id: CALL_ID, contact_name: 'Test', call_sid: CALL_SID, status: 'active' },
        ]);
      if (url.includes('/rest/v1/calls')) return new Response(null, { status: 204 });
      if (url.includes('generativelanguage.googleapis.com')) {
        geminiCalls++;
        order.push('gemini');
        if (options.delayGemini) await new Promise((resolve) => setTimeout(resolve, 30));
        return options.gemini
          ? await options.gemini()
          : Response.json({ candidates: [{ content: { parts: [{ text: 'அடுத்த கேள்வி.' }] } }] });
      }
      throw new Error(`unexpected fetch ${url}`);
    },
  );
  vi.stubGlobal('fetch', fetchMock);
  const envs: Record<string, string> = {
    TWILIO_AUTH_TOKEN: 'production-auth-token-must-not-be-used',
    TRIAL_TWILIO_AUTH_TOKEN: options.trialAuthToken ?? AUTH,
    STREAM_SIGNING_SECRET: SIGNING,
    SUPABASE_SERVICE_ROLE_KEY: 'service-secret',
    SUPABASE_URL: 'https://project.supabase.co',
    TRIAL_STATE_ENCRYPTION_KEY: KEY,
    PUBLIC_BASE_URL: 'https://project.supabase.co/functions/v1',
    GEMINI_API_KEY: 'gemini-secret',
  };
  const deno = {
    env: { get: (name: string) => envs[name] },
    serve: (handler: unknown) => void handler,
  };
  (globalThis as typeof globalThis & { Deno?: unknown }).Deno = deno;
  const { trialGatherHandler } = await import('../../supabase/functions/trial-gather/index');
  const state: TrialState = {
    exp: Date.now() + 600_000,
    turnId: 'a1b2c3d4-e5f6-4789-a012-bcdef0123456',
    turn: 2,
    consent: 'given',
    turns: [{ role: 'assistant', text: 'கேள்வி' }],
  };
  const stateToken = await encryptTrialState(state, CALL_SID, KEY);
  const url = `https://project.supabase.co/functions/v1/trial-gather?callId=${CALL_ID}&signature=${await (await import('../../supabase/functions/_shared/security')).signStreamCall(CALL_ID, SIGNING)}&state=${encodeURIComponent(stateToken)}`;
  const baseUrl = url.slice(0, url.indexOf('&state='));
  const requestAt = async (
    callbackUrl: string,
    options: {
      validSignature?: boolean;
      callSid?: string;
      speech?: string;
      initial?: boolean;
      signatureAuthToken?: string;
    } = {},
  ) => {
    const params = new URLSearchParams({ CallSid: options.callSid ?? CALL_SID });
    if (!options.initial) {
      params.set('SpeechResult', options.speech ?? 'ஆம்');
      params.set('Confidence', '0.9');
    }
    return await trialGatherHandler(
      new Request(callbackUrl, {
        method: 'POST',
        headers: {
          'content-type': 'application/x-www-form-urlencoded',
          'x-twilio-signature':
            options.validSignature === false
              ? 'invalid'
              : await sign(callbackUrl, params, options.signatureAuthToken),
        },
        body: params,
      }),
    );
  };
  const request = (options: Parameters<typeof requestAt>[1] & { stateToken?: string } = {}) => {
    const callbackUrl = options.stateToken
      ? url.replace(/&state=[^&]+/, `&state=${encodeURIComponent(options.stateToken)}`)
      : url;
    return requestAt(callbackUrl, options);
  };
  const requestInitial = () => requestAt(baseUrl, { initial: true });
  return {
    request,
    requestAt,
    requestInitial,
    fetchMock,
    rows,
    getGeminiCalls: () => geminiCalls,
    claimedTurnIds,
    order,
    url,
    state,
  };
}

function gatherAction(body: string): string {
  const match = body.match(/<Gather[^>]+action="([^"]+)"/);
  if (!match) throw new Error('Gather action URL was not present in the TwiML.');
  return match[1].replaceAll('&amp;', '&');
}

function stateToken(action: string): string {
  const token = new URL(action).searchParams.get('state');
  if (!token) throw new Error('Encrypted Gather state was not present in the action URL.');
  return token;
}

afterEach(() => {
  vi.unstubAllGlobals();
  delete (globalThis as typeof globalThis & { Deno?: unknown }).Deno;
});

describe('actual Trial Gather callback handler replay protection', () => {
  it('returns the greeting with a fresh turn ID distinct from the completed greeting claim', async () => {
    const h = await setup();
    const greeting = await h.requestInitial();
    const body = await greeting.text();
    const action = gatherAction(body);
    const nextState = await decryptTrialState(stateToken(action), CALL_SID, KEY);

    expect(greeting.status).toBe(200);
    expect(body).toContain('நான் Test அவர்களிடம் பேசுகிறேனா?');
    expect(h.claimedTurnIds).toEqual([CALL_ID]);
    expect(nextState.turnId).not.toBe(CALL_ID);
    expect(h.rows.get(`${CALL_SID}:${CALL_ID}`)?.status).toBe('completed');
    expect(h.getGeminiCalls()).toBe(0);
  });

  it('processes first and second speech turns with distinct IDs and caches same-turn retries', async () => {
    const h = await setup();
    const greeting = await h.requestInitial();
    const firstAction = gatherAction(await greeting.text());
    const firstSpeech = await h.requestAt(firstAction);
    const firstBody = await firstSpeech.text();
    const secondAction = gatherAction(firstBody);
    const firstState = await decryptTrialState(stateToken(firstAction), CALL_SID, KEY);
    const secondState = await decryptTrialState(stateToken(secondAction), CALL_SID, KEY);

    expect(firstSpeech.status).toBe(200);
    expect(firstBody).toContain('அடுத்த கேள்வி.');
    expect(h.getGeminiCalls()).toBe(1);
    expect(secondState.turnId).not.toBe(firstState.turnId);
    expect(h.claimedTurnIds).toEqual([CALL_ID, firstState.turnId]);

    const secondSpeech = await h.requestAt(secondAction, { speech: 'இல்லை' });
    expect(secondSpeech.status).toBe(200);
    expect(h.getGeminiCalls()).toBe(2);
    expect(h.claimedTurnIds).toEqual([CALL_ID, firstState.turnId, secondState.turnId]);

    const retry = await h.requestAt(firstAction);
    expect(await retry.text()).toBe(firstBody);
    expect(h.getGeminiCalls()).toBe(2);
    expect(h.claimedTurnIds).toEqual([
      CALL_ID,
      firstState.turnId,
      secondState.turnId,
      firstState.turnId,
    ]);
  });

  it('claims and marks uncertain before one Gemini call, then durably completes encrypted TwiML', async () => {
    const h = await setup();
    const response = await h.request();
    expect(response.status).toBe(200);
    expect(await response.text()).toContain('அடுத்த கேள்வி.');
    expect(h.getGeminiCalls()).toBe(1);
    expect(h.order.indexOf('start')).toBeLessThan(h.order.indexOf('gemini'));
    expect(h.order.indexOf('gemini')).toBeLessThan(h.order.indexOf('complete'));
  });
  it('serves cached TwiML on a completed duplicate without calling Gemini again', async () => {
    const h = await setup();
    const first = await h.request();
    const body = await first.text();
    const second = await h.request();
    expect(await second.text()).toBe(body);
    expect(h.getGeminiCalls()).toBe(1);
  });
  it('does not process concurrent duplicates twice', async () => {
    const h = await setup({ delayGemini: true });
    const responses = await Promise.all([h.request(), h.request()]);
    expect(responses.every((response) => response.status < 500)).toBe(true);
    expect(h.getGeminiCalls()).toBe(1);
  });
  it('does not retry Gemini after completion persistence fails', async () => {
    const h = await setup({ failComplete: true, failFail: true });
    expect((await h.request()).status).toBe(503);
    expect((await h.request()).status).toBe(200);
    expect(h.getGeminiCalls()).toBe(1);
    expect(h.order.filter((entry) => entry === 'claim')).toHaveLength(2);
    expect(h.order.filter((entry) => entry === 'start')).toHaveLength(1);
  });
  it('rejects invalid Twilio signatures before any database or Gemini work', async () => {
    const h = await setup();
    const request = await h.request({ validSignature: false });
    expect(request.status).toBe(401);
    expect(h.order).toEqual([]);
    expect(h.getGeminiCalls()).toBe(0);
  });
  it('validates callback signatures with the Trial Auth Token, never the production token', async () => {
    const h = await setup();
    const request = await h.request({
      signatureAuthToken: 'production-auth-token-must-not-be-used',
    });
    expect(request.status).toBe(401);
    expect(h.order).toEqual([]);
    expect(h.getGeminiCalls()).toBe(0);
  });
  it('fails safely when the Trial Auth Token is missing', async () => {
    const h = await setup({ trialAuthToken: '' });
    const request = await h.request();
    expect(request.status).toBe(503);
    expect(h.order).toEqual([]);
    expect(h.getGeminiCalls()).toBe(0);
  });
  it('fails closed when the database claim fails', async () => {
    const h = await setup({ failClaim: true });
    expect((await h.request()).status).toBe(503);
    expect(h.getGeminiCalls()).toBe(0);
  });
  it('does not call Gemini when the durable outcome-unknown transition fails', async () => {
    const h = await setup({ failStart: true });
    expect((await h.request()).status).toBe(503);
    expect(h.getGeminiCalls()).toBe(0);
  });
  it('does not retry after a Gemini timeout', async () => {
    const h = await setup({
      gemini: async () => {
        throw new Error('timeout');
      },
    });
    expect((await h.request()).status).toBe(503);
    expect((await h.request()).status).toBe(200);
    expect(h.getGeminiCalls()).toBe(1);
  });
  it('rejects a wrong Call SID before claiming or invoking Gemini', async () => {
    const h = await setup();
    const response = await h.request({ callSid: `CA${'b'.repeat(32)}` });
    expect(response.status).toBe(403);
    expect(h.order).toEqual([]);
    expect(h.getGeminiCalls()).toBe(0);
  });
  it('rejects expired encrypted state before claiming or invoking Gemini', async () => {
    const h = await setup();
    const expired = await encryptTrialState({ ...h.state, exp: Date.now() - 1000 }, CALL_SID, KEY);
    const response = await h.request({ stateToken: expired });
    expect(response.status).toBe(200);
    expect(h.order).not.toContain('claim');
    expect(h.getGeminiCalls()).toBe(0);
  });
  it('rejects tampered encrypted state before claiming or invoking Gemini', async () => {
    const h = await setup();
    const good = await encryptTrialState(h.state, CALL_SID, KEY);
    const [iv, cipher] = good.split('.');
    const tampered = `${iv}.${cipher[0] === 'A' ? 'B' : 'A'}${cipher.slice(1)}`;
    const response = await h.request({ stateToken: tampered });
    expect(response.status).toBe(200);
    expect(h.order).not.toContain('claim');
    expect(h.getGeminiCalls()).toBe(0);
  });
  it('keeps an outcome_unknown turn non-retryable after completion and fallback persistence failures', async () => {
    const h = await setup({ failComplete: true, failFail: true });
    expect((await h.request()).status).toBe(503);
    const duplicate = await h.request();
    expect(await duplicate.text()).toContain('<Hangup/>');
    expect(h.getGeminiCalls()).toBe(1);
    expect(h.order.filter((entry) => entry === 'start')).toHaveLength(1);
    // No fallback failure RPC is permitted after Gemini may have started.
    expect(h.order).not.toContain('fail');
  });
  it('rejects a cached result encrypted for a different turn ID without calling Gemini', async () => {
    const h = await setup();
    const first = await h.request();
    expect(first.status).toBe(200);
    const key = KEY;
    const mismatched = await encryptTrialResult(
      '<Response><Say>cached</Say></Response>',
      CALL_SID,
      'b1b2c3d4-e5f6-4789-a012-bcdef0123456',
      key,
    );
    const row = h.rows.get(`${CALL_SID}:${h.state.turnId}`);
    expect(row?.status).toBe('completed');
    if (row) row.result = mismatched;
    const duplicate = await h.request();
    expect(duplicate.status).toBe(500);
    expect(h.getGeminiCalls()).toBe(1);
  });
  it('does not invoke Gemini for a previously outcome_unknown turn', async () => {
    const h = await setup({ failComplete: true });
    expect((await h.request()).status).toBe(503);
    const before = h.getGeminiCalls();
    const duplicate = await h.request();
    expect(duplicate.status).toBe(200);
    expect(await duplicate.text()).toContain('<Hangup/>');
    expect(h.getGeminiCalls()).toBe(before);
    expect(h.order.filter((entry) => entry === 'start')).toHaveLength(1);
  });
});
