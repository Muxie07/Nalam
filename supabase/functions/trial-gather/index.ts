import { SupabaseRest } from '../_shared/database.ts';
import { runtimeEnv } from '../_shared/env.ts';
import { TAMIL_SYSTEM_INSTRUCTION } from '../_shared/instructions.ts';
import {
  encryptTrialState,
  decryptTrialState,
  type TrialState,
  TRIAL_MAX_TURNS,
} from '../_shared/trial-state.ts';
import { verifyTwilioSignature, xmlEscape } from '../_shared/telephony.ts';
import { verifyStreamCall } from '../_shared/security.ts';
import { claimTrialTurn, completeTrialTurn, startTrialTurn } from '../_shared/trial-idempotency.ts';
import { encryptTrialResult, decryptTrialResult } from '../_shared/trial-state.ts';

interface DenoRuntime {
  env: { get(name: string): string | undefined };
  serve(handler: (request: Request) => Response | Promise<Response>): void;
}
const deno = (globalThis as unknown as { Deno?: DenoRuntime }).Deno;
const env = runtimeEnv();
const token = env.get('TRIAL_TWILIO_AUTH_TOKEN') ?? '';
const signing = env.get('STREAM_SIGNING_SECRET') ?? env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
const key = env.get('TRIAL_STATE_ENCRYPTION_KEY') ?? '';
const db = new SupabaseRest({
  url: env.get('SUPABASE_URL') ?? '',
  serviceKey: env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '',
});
const xml = (body: string, status = 200) =>
  new Response(`<?xml version="1.0" encoding="UTF-8"?><Response>${body}</Response>`, {
    status,
    headers: { 'Content-Type': 'text/xml; charset=utf-8', 'Cache-Control': 'no-store' },
  });
const say = (text: string) => `<Say language="ta-IN">${xmlEscape(text)}</Say>`;
const gather = (url: string, prompt = '') =>
  `<Gather input="speech" language="ta-IN" method="POST" action="${xmlEscape(url)}" speechTimeout="auto" timeout="5">${prompt ? say(prompt) : ''}</Gather>`;
const end = (text: string) => xml(`${say(text)}<Hangup/>`);

export const trialGatherHandler = async (request: Request): Promise<Response> => {
  if (request.method !== 'POST') return new Response('Method not allowed', { status: 405 });
  if (!token)
    return xml(
      '<Say language="ta-IN">மன்னிக்கவும், சோதனை அழைப்பு அமைப்பு முழுமையில்லை.</Say><Hangup/>',
      503,
    );
  const raw = await request.text();
  const params = new URLSearchParams(raw);
  if (
    !(await verifyTwilioSignature(
      request.url,
      params,
      token,
      request.headers.get('x-twilio-signature') ?? '',
    ))
  )
    return new Response('Unauthorized', { status: 401 });
  if (!key || !signing)
    return xml(
      '<Say language="ta-IN">மன்னிக்கவும், இப்போது அழைப்பைத் தொடர முடியவில்லை.</Say><Hangup/>',
      503,
    );
  const callSid = params.get('CallSid') ?? '';
  const url = new URL(request.url);
  const callId = url.searchParams.get('callId') ?? '';
  if (!(await verifyStreamCall(callId, url.searchParams.get('signature') ?? '', signing)))
    return new Response('Unauthorized', { status: 401 });
  if (!/^CA[\da-f]{32}$/i.test(callSid) || !/^[\da-f-]{36}$/i.test(callId))
    return new Response('Invalid call', { status: 400 });
  const call = await db.selectOne<Record<string, unknown>>('calls', {
    id: `eq.${callId}`,
    select: 'id,contact_name,call_sid,status',
  });
  if (!call || (call.call_sid && call.call_sid !== callSid))
    return new Response('Call mismatch', { status: 403 });
  await db.update('calls', { id: `eq.${callId}` }, { call_sid: callSid, status: 'active' });
  const base = (env.get('PUBLIC_BASE_URL') ?? '').replace(/\/$/, '');
  const action = `${base}/trial-gather?callId=${encodeURIComponent(callId)}&signature=${encodeURIComponent(url.searchParams.get('signature') ?? '')}`;
  const stateToken = new URL(request.url).searchParams.get('state');
  let state: TrialState;
  if (!stateToken) {
    if (params.has('SpeechResult') || params.has('Confidence'))
      return new Response('Missing state', { status: 400 });
    state = {
      exp: Date.now() + 15 * 60_000,
      turnId: callId,
      turn: 0,
      consent: 'unknown',
      turns: [],
    };
    const claim = await claimTrialTurn(db, callSid, state.turnId, state.exp).catch(() => null);
    if (claim?.result === 'completed' && claim.encrypted_result)
      return cachedResponse(claim.encrypted_result, callSid, state.turnId);
    if (claim?.result === 'processing') return xml('<Pause length="2"/><Hangup/>');
    if (claim?.result === 'outcome_unknown') return xml('<Pause length="1"/><Hangup/>');
    if (!claim || claim.result !== 'claimed' || !claim.active_claim)
      return xml('<Pause length="1"/>', 503);
    try {
      await startTrialTurn(db, callSid, state.turnId, claim.active_claim);
    } catch {
      return xml('<Pause length="1"/>', 503);
    }
    const name = String(call.contact_name ?? 'அன்புடையீர்')
      .replace(/[^\p{L}\p{M} .'-]/gu, ' ')
      .slice(0, 80);
    const greetingTurnId = state.turnId;
    const firstGatherState: TrialState = { ...state, turnId: crypto.randomUUID() };
    const response = xml(
      gather(
        `${action}&state=${encodeURIComponent(await encryptTrialState(firstGatherState, callSid, key))}`,
        `வணக்கம். நான் ${name} அவர்களிடம் பேசுகிறேனா?`,
      ),
    );
    return await commitResponse(response, callSid, greetingTurnId, claim.active_claim);
  }
  if (!stateToken) return new Response('Missing state', { status: 400 });
  try {
    state = await decryptTrialState(stateToken, callSid, key);
  } catch {
    await db.update(
      'calls',
      { id: `eq.${callId}` },
      { status: 'failed', ended_at: new Date().toISOString() },
    );
    return end('மன்னிக்கவும், பாதுகாப்பு சரிபார்ப்பு முடிந்துவிட்டது. நன்றி.');
  }
  const claim = await claimTrialTurn(db, callSid, state.turnId, state.exp).catch(() => null);
  if (!claim) return xml('<Pause length="1"/>', 503);
  if (claim.result === 'completed' && claim.encrypted_result) {
    return await cachedResponse(claim.encrypted_result, callSid, state.turnId);
  }
  if (claim.result === 'processing') return xml('<Pause length="2"/><Hangup/>');
  if (claim.result === 'outcome_unknown') return xml('<Pause length="1"/><Hangup/>');
  if (claim.result !== 'claimed' || !claim.active_claim)
    return xml('<Pause length="1"/><Hangup/>', 410);
  const claimToken = claim.active_claim;
  const claimedTurnId = state.turnId;
  try {
    await startTrialTurn(db, callSid, claimedTurnId, claimToken);
  } catch {
    return xml('<Pause length="1"/><Hangup/>', 503);
  }
  if (state.turn >= TRIAL_MAX_TURNS)
    return await finishTurn(
      closeCall(callId, 'time_limit', 'நேரம் முடிந்தது. பேசியதற்கு நன்றி.'),
      callSid,
      claimedTurnId,
      claimToken,
    );
  const speech = (params.get('SpeechResult') ?? '').trim().slice(0, 1200);
  const confidence = Number(params.get('Confidence') ?? 0);
  if (!speech || (Number.isFinite(confidence) && confidence > 0 && confidence < 0.35)) {
    state.turn++;
    return await finishTurn(
      continueWith(
        state,
        callSid,
        action,
        'மன்னிக்கவும், தெளிவாகக் கேட்கவில்லை. இன்னொரு முறை சொல்ல முடியுமா?',
      ),
      callSid,
      claimedTurnId,
      claimToken,
    );
  }
  if (state.consent === 'unknown') {
    if (/வேண்டாம்|மறுக்க|இல்லை|பதிவு.*(வேண்டாம்|முடியாது)/u.test(speech))
      return await finishTurn(
        closeCall(callId, 'declined', 'சரி. உங்கள் முடிவுக்கு நன்றி. வணக்கம்.'),
        callSid,
        claimedTurnId,
        claimToken,
      );
    if (!/ஆம்|சரி|சம்மதம்|தொடரலாம்|பரவாயில்லை/u.test(speech))
      return await finishTurn(
        continueWith(
          state,
          callSid,
          action,
          'தொடரவும் இந்த உரையாடலை ஆய்வுக்காக பதிவு செய்ய சம்மதமா?',
        ),
        callSid,
        claimedTurnId,
        claimToken,
      );
    state.consent = 'given';
    state.turns.push({
      role: 'assistant',
      text: 'Caller gave consent to continue; this test mode does not record audio.',
    });
  }
  state.turns.push({ role: 'user', text: speech });
  let response: Response;
  try {
    response = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(env.get('GEMINI_TRIAL_MODEL') ?? env.get('GEMINI_ANALYSIS_MODEL') ?? 'gemini-2.5-flash')}:generateContent`,
      {
        method: 'POST',
        headers: {
          'x-goog-api-key': env.get('GEMINI_API_KEY') ?? '',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          system_instruction: {
            parts: [
              {
                text: `${TAMIL_SYSTEM_INSTRUCTION}\n\nTrial mode: spoken health survey conversation. Ask one brief question at a time in Tamil. Do not diagnose or invent advisories. Never request identifying information. This session is not recorded.`,
              },
            ],
          },
          contents: state.turns.map((turn) => ({
            role: turn.role === 'assistant' ? 'model' : 'user',
            parts: [{ text: turn.text }],
          })),
          generationConfig: { maxOutputTokens: 180, temperature: 0.4 },
        }),
        signal: AbortSignal.timeout(25_000),
      },
    );
  } catch {
    return xml('<Pause length="1"/><Hangup/>', 503);
  }
  if (!response.ok)
    return await finishTurn(
      closeCall(
        callId,
        'failed',
        'மன்னிக்கவும், தொழில்நுட்பக் கோளாறு ஏற்பட்டது. பிறகு முயற்சிக்கவும்.',
      ),
      callSid,
      claimedTurnId,
      claimToken,
    );
  const result = (await response.json()) as {
    candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
  };
  const answer = (
    result.candidates?.[0]?.content?.parts
      ?.map((part) => part.text ?? '')
      .join(' ')
      .trim() ?? ''
  ).slice(0, 700);
  if (!answer)
    return await finishTurn(
      closeCall(callId, 'failed', 'மன்னிக்கவும், இப்போது பதில் கிடைக்கவில்லை.'),
      callSid,
      claimedTurnId,
      claimToken,
    );
  state.turns.push({ role: 'assistant', text: answer });
  state.turn++;
  return await finishTurn(
    continueWith(state, callSid, action, answer),
    callSid,
    claimedTurnId,
    claimToken,
  );
};

deno?.serve(trialGatherHandler);

async function continueWith(
  state: TrialState,
  sid: string,
  action: string,
  prompt: string,
): Promise<Response> {
  state.turnId = crypto.randomUUID();
  const encrypted = encodeURIComponent(await encryptTrialState(state, sid, key));
  const nextAction = `${action}&state=${encrypted}`;
  return xml(
    `${gather(nextAction, prompt)}<Redirect method="POST">${xmlEscape(nextAction)}</Redirect>`,
  );
}

async function finishTurn(
  responseInput: Response | Promise<Response>,
  callSid: string,
  turnId: string,
  claimToken: string,
): Promise<Response> {
  const response = await responseInput;
  const body = await response.text();
  const encrypted = await encryptTrialResult(body, callSid, turnId, key);
  try {
    await completeTrialTurn(db, callSid, turnId, claimToken, encrypted);
  } catch {
    return xml('<Pause length="1"/><Hangup/>', 503);
  }
  return new Response(body, { status: response.status, headers: response.headers });
}

async function commitResponse(
  response: Response,
  callSid: string,
  turnId: string,
  claimToken: string,
): Promise<Response> {
  return await finishTurn(response, callSid, turnId, claimToken);
}

async function cachedResponse(
  encrypted: string,
  callSid: string,
  turnId: string,
): Promise<Response> {
  try {
    const cached = await decryptTrialResult(encrypted, callSid, turnId, key);
    if (!cached.startsWith('<?xml') || !cached.includes('<Response>'))
      throw new Error('invalid_cached_twiml');
    return new Response(cached, {
      headers: { 'Content-Type': 'text/xml; charset=utf-8', 'Cache-Control': 'no-store' },
    });
  } catch {
    return new Response('Invalid cached response', { status: 500 });
  }
}
async function closeCall(callId: string, outcome: string, message: string): Promise<Response> {
  await db.update(
    'calls',
    { id: `eq.${callId}` },
    {
      status: outcome === 'failed' ? 'failed' : 'completed',
      outcome,
      ...(outcome === 'declined' ? { consent_status: 'declined' } : {}),
      ended_at: new Date().toISOString(),
    },
  );
  return end(message);
}
