import { SupabaseRest } from '../_shared/database.ts';
import { DEEPGRAM_AGENT_CONFIG } from '../_shared/deepgram-agent-config.ts';
import {
  type BridgeSocket,
  handleTwilioBridge,
  type TwilioStartEvent,
} from '../_shared/deepgram-relay-core.ts';
import { FUNCTION_MAP } from '../_shared/deepgram-functions.ts';
import { positiveInteger, runtimeEnv } from '../_shared/env.ts';
import { logGate } from '../_shared/logger.ts';
import { verifyStreamCall } from '../_shared/security.ts';

/**
 * Twilio Media Stream <-> Deepgram Voice Agent. See `_shared/deepgram-relay-core.ts` for the
 * port of the reference `main.py`. This file only supplies the runtime pieces: the Deno
 * WebSocket upgrade, the agent socket (sts_connect) and NALAM's call-record helpers.
 */
interface DenoRuntime {
  serve(handler: (request: Request) => Response | Promise<Response>): void;
  upgradeWebSocket(request: Request): { response: Response; socket: WebSocket };
}

const DEEPGRAM_AGENT_URL = 'wss://agent.deepgram.com/v1/agent/converse';

const deno = (globalThis as unknown as { Deno?: DenoRuntime }).Deno;
if (!deno) throw new Error('This function must run in the Deno edge runtime.');
const env = runtimeEnv();
const supabaseUrl = env.get('SUPABASE_URL') ?? '';
const serviceKey = env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
const signingSecret = env.get('STREAM_SIGNING_SECRET') ?? serviceKey;
const accountSid = env.get('TWILIO_ACCOUNT_SID') ?? '';
const authToken = env.get('TWILIO_AUTH_TOKEN') ?? '';
const mockMode = env.get('MOCK_MODE') !== 'false';
const db = new SupabaseRest({ url: supabaseUrl, serviceKey });

/** sts_connect(): same endpoint and ['token', key] subprotocol as the reference. */
function connectAgent(): BridgeSocket {
  const apiKey = env.get('DEEPGRAM_API_KEY');
  if (!apiKey) throw new Error('DEEPGRAM_API_KEY not found');
  return new WebSocket(DEEPGRAM_AGENT_URL, ['token', apiKey]) as unknown as BridgeSocket;
}

async function finishCall(callId: string, outcome: string, failed: boolean) {
  await db.update(
    'calls',
    { id: `eq.${callId}` },
    {
      status: failed ? 'failed' : 'completed',
      outcome: failed ? null : outcome,
      ended_at: new Date().toISOString(),
    },
  );
}

async function hangupTwilio(callSid: string) {
  if (mockMode) return;
  if (!accountSid || !authToken) throw new Error('Twilio credentials are not configured.');
  const response = await fetch(
    `https://api.twilio.com/2010-04-01/Accounts/${accountSid}/Calls/${callSid}.json`,
    {
      method: 'POST',
      headers: {
        Authorization: `Basic ${btoa(`${accountSid}:${authToken}`)}`,
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: new URLSearchParams({ Status: 'completed' }),
    },
  );
  if (!response.ok) throw new Error(`Twilio hangup failed with status ${response.status}.`);
}

async function run(request: Request): Promise<Response> {
  const sessionId = crypto.randomUUID();
  if (request.headers.get('upgrade')?.toLowerCase() !== 'websocket')
    return new Response('WebSocket upgrade required', { status: 426 });
  const { response, socket } = deno!.upgradeWebSocket(request);
  socket.onopen = () => {
    logGate('info', { session_id: sessionId, gate: 'twilio.websocket', status: 'passed' });
    handleTwilioBridge(socket as unknown as BridgeSocket, {
      connectAgent,
      loadAgentConfig: () => DEEPGRAM_AGENT_CONFIG,
      functionMap: FUNCTION_MAP,
      validateStart: async (start: TwilioStartEvent) =>
        await verifyStreamCall(
          start.customParameters?.callId ?? '',
          start.customParameters?.signature ?? '',
          signingSecret,
        ),
      setCallActive: async (callId, callSid) =>
        await db.update('calls', { id: `eq.${callId}` }, { status: 'active', call_sid: callSid }),
      finishCall,
      hangup: hangupTwilio,
      callTimeLimitMs: positiveInteger(env.get('CALL_TIME_LIMIT_SECONDS'), 240) * 1_000,
    });
  };
  return response;
}

deno.serve(run);
