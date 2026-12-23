/**
 * Telephone media stream: Twilio <-> Gemini Live, with the same conversation, safety rules,
 * hospital finder, languages and Tamil records as the browser demo. Twilio cannot send a user
 * session, so the gateway JWT check is off (config.toml); each stream must carry the signed call
 * id and a short-lived token that outbound-call created.
 *
 * Inactive unless TELEPHONY_ENABLED=true. outbound-call uses it when VOICE_STREAM_URL points here.
 */
import { SupabaseRest } from '../_shared/database.ts';
import { isValidGeminiApiKey, positiveInteger, runtimeEnv } from '../_shared/env.ts';
import {
  createGeminiAgentSocket,
  geminiLiveUrl,
  type RawSocket,
} from '../_shared/gemini-live-adapter.ts';
import { buildGeminiLiveSetup, withoutOpening } from '../_shared/gemini-live-settings.ts';
import { SupabaseFacilityDirectory } from '../_shared/hospital-finder.ts';
import { createHospitalFinder } from '../_shared/hospital-finder-setup.ts';
import { decodeBase64 } from '../_shared/base64.ts';
import { loadRnnoise } from '../_shared/denoiser.ts';
import { HELLO_CLIP_BASE64 } from '../_shared/hello-clip.ts';
import { INTRO_CLIP_BASE64, INTRO_CLIP_ORG, INTRO_CLIP_TEXT } from '../_shared/intro-clip.ts';
import { handlePhoneStream } from '../_shared/phone-bridge.ts';
import { loadPhoneCall, PhoneCallStore } from '../_shared/phone-session.ts';
import type { RelaySocket } from '../_shared/relay-core.ts';
import { verifyStreamCall, verifyStreamToken } from '../_shared/security.ts';
import { startSlotHeartbeat } from '../_shared/slot-heartbeat.ts';
import { hangupTwilioCall, isTelephonyEnabled } from '../_shared/telephony.ts';
import { afterIntro } from '../_shared/web-voice-script.ts';
import { GeminiTranscriptTranslator } from '../_shared/transcript-translator.ts';
import type { WebVoiceSocket } from '../_shared/web-voice-core.ts';

interface DenoRuntime {
  serve(handler: (request: Request) => Response | Promise<Response>): void;
  upgradeWebSocket(request: Request): { response: Response; socket: WebSocket };
}

const deno = (globalThis as unknown as { Deno?: DenoRuntime }).Deno;
if (!deno) throw new Error('This function must run in the Deno edge runtime.');
const env = runtimeEnv();
const supabaseUrl = env.get('SUPABASE_URL') ?? '';
const serviceKey = env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
const db = new SupabaseRest({ url: supabaseUrl, serviceKey });
const hospitals = createHospitalFinder({
  directory: new SupabaseFacilityDirectory(db),
  googleMapsKey: env.get('GOOGLE_MAPS_API_KEY'),
  openStreetMap: env.get('WEB_VOICE_OPENSTREETMAP'),
});
// Supabase ends a function connection after 150 s (free plan) or 400 s (paid). Calls wrap up
// before that, leaving time to save. Raise PHONE_STREAM_MAX_SECONDS on a paid plan.
const platformMaxSeconds = positiveInteger(env.get('PHONE_STREAM_MAX_SECONDS'), 130);
// RNNoise noise removal, only where there is CPU for it (Cloud Run: NOISE_SUPPRESSION=rnnoise).
// On Supabase Edge it would exceed the ~2 s CPU budget per call, so it stays off there.
const createRnnoise =
  env.get('NOISE_SUPPRESSION') === 'rnnoise'
    ? await loadRnnoise(
        // Deno resolves `npm:` imports; the Node type check cannot (the package is typed in tests).
        // @ts-expect-error npm: specifier
        () => import('npm:@shiguredo/rnnoise-wasm@2025.1.5'),
      )
    : undefined;
/** Model events (nudges, errors, close), never words or audio. */
function modelLog(callId: string, event: string, fields?: Record<string, unknown>) {
  console.info(JSON.stringify({ gate: `model.${event}`, call_id: callId, ...fields }));
}

/**
 * What the model sent, by field name only: caller speech heard, transcribed, interrupted, turn
 * complete, tool call. Audio and transcript chunks are counted per turn, not logged one by one,
 * so a stuck call shows whether the caller was heard and whether the model answered.
 */
function modelTrace(callId: string) {
  const skip = new Set(['serverContent.modelTurn', 'serverContent.outputTranscription']);
  let heard = 0;
  return (fields: string[]) => {
    if (fields.includes('serverContent.inputTranscription')) {
      heard += 1;
      if (heard > 1) return;
    }
    const shown = fields.filter((field) => !skip.has(field) && field !== 'usageMetadata');
    if (!shown.length) return;
    if (shown.some((field) => field !== 'serverContent.inputTranscription')) heard = 0;
    console.info(JSON.stringify({ gate: 'model.message', call_id: callId, fields: shown }));
  };
}

/** One conversation per call; a second stream for the same call is refused. */
const liveCalls = new Set<string>();

deno.serve((request) => {
  if (!isTelephonyEnabled(env.get('TELEPHONY_ENABLED')))
    return new Response('Telephony is disabled', { status: 403 });
  if (request.headers.get('upgrade')?.toLowerCase() !== 'websocket')
    return new Response('WebSocket upgrade required', { status: 426 });
  const { response, socket } = deno.upgradeWebSocket(request);
  const secret = env.get('STREAM_SIGNING_SECRET') ?? '';
  const geminiKey = env.get('GEMINI_API_KEY') ?? '';
  let claimed = '';
  let stopHeartbeat = () => undefined as void;
  socket.onopen = () => {
    const { done } = handlePhoneStream(socket as unknown as RelaySocket, {
      openingClip: decodeBase64(HELLO_CLIP_BASE64),
      createDenoiser: createRnnoise,
      intro:
        env.get('WEB_VOICE_AUTHORIZED_ORG')?.trim() === INTRO_CLIP_ORG
          ? { clip: decodeBase64(INTRO_CLIP_BASE64), text: INTRO_CLIP_TEXT, next: afterIntro }
          : undefined,
      verify: async (start) => {
        const callId = start.customParameters?.callId ?? '';
        const valid =
          (await verifyStreamCall(callId, start.customParameters?.signature ?? '', secret)) &&
          (await verifyStreamToken(callId, start.customParameters?.streamToken ?? '', secret));
        if (!valid || liveCalls.has(callId)) return false;
        liveCalls.add(callId);
        claimed = callId;
        return true;
      },
      prepare: async (start) => {
        // Refuse a missing or malformed key before touching the call record.
        if (!isValidGeminiApiKey(geminiKey)) throw new Error('GEMINI_API_KEY not found');
        const call = await loadPhoneCall(db, claimed, start.callSid);
        // Keeps this call's concurrency slot while the relay lives; a dead relay frees it in
        // minutes (heartbeat_outbound_call_slot, migration 202612230015).
        stopHeartbeat = startSlotHeartbeat({
          beat: (ttlSeconds) =>
            db.rpc<boolean>('heartbeat_outbound_call_slot', {
              p_call_id: claimed,
              p_ttl_seconds: ttlSeconds,
            }),
          log: (event) => console.warn(JSON.stringify({ gate: event, call_id: claimed })),
        });
        const maxSeconds = positiveInteger(env.get('CALL_TIME_LIMIT_SECONDS'), 240);
        return {
          recipientName: call.recipientName,
          userId: call.userId,
          maxSessionMs: Math.min(
            call.maxSessionMs ?? maxSeconds * 1_000,
            platformMaxSeconds * 1_000,
          ),
          store: new PhoneCallStore(db, call),
          hospitals,
          translator: new GeminiTranscriptTranslator(
            geminiKey,
            env.get('WEB_VOICE_TRANSLATE_MODEL'),
          ),
          connectAgent: (): WebVoiceSocket =>
            createGeminiAgentSocket(new WebSocket(geminiLiveUrl(geminiKey)) as RawSocket, {
              log: (event, fields) => modelLog(claimed, event, fields),
              trace: modelTrace(claimed),
            }),
          // "Hello?" was already played from the recording: the model waits for the reply.
          settings: () =>
            withoutOpening(
              buildGeminiLiveSetup(
                {
                  model: env.get('WEB_VOICE_GEMINI_MODEL'),
                  voice: call.voice ?? env.get('WEB_VOICE_GEMINI_VOICE'),
                },
                {
                  channel: 'phone',
                  recipientName: call.recipientName,
                  authorizedOrg: env.get('WEB_VOICE_AUTHORIZED_ORG'),
                  campsJson: env.get('WEB_VOICE_CAMPS_JSON'),
                },
              ),
            ),
        };
      },
      hangup: async (callSid) => {
        if (env.get('MOCK_MODE') !== 'false') return;
        await hangupTwilioCall(
          {
            accountSid: env.get('TWILIO_ACCOUNT_SID') ?? '',
            authToken: env.get('TWILIO_AUTH_TOKEN') ?? '',
          },
          callSid,
        );
      },
    });
    // Saving (including translation) continues after the caller has hung up.
    const finished = done.finally(() => {
      stopHeartbeat();
      liveCalls.delete(claimed);
    });
    (
      globalThis as { EdgeRuntime?: { waitUntil(promise: Promise<unknown>): void } }
    ).EdgeRuntime?.waitUntil(finished);
  };
  return response;
});
