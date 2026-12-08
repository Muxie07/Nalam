/**
 * Browser voice demo relay as an Edge Function. Independent of Twilio. The user is verified
 * from the first WebSocket message, so the gateway JWT check is disabled in config.toml.
 */
import { SupabaseRest } from '../_shared/database.ts';
import { isValidGeminiApiKey, positiveInteger, runtimeEnv } from '../_shared/env.ts';
import {
  createGeminiAgentSocket,
  geminiLiveUrl,
  type RawSocket,
} from '../_shared/gemini-live-adapter.ts';
import { buildGeminiLiveSetup } from '../_shared/gemini-live-settings.ts';
import { SupabaseFacilityDirectory } from '../_shared/hospital-finder.ts';
import { createHospitalFinder } from '../_shared/hospital-finder-setup.ts';
import { GeminiTranscriptTranslator } from '../_shared/transcript-translator.ts';
import {
  createSupabaseAuthenticator,
  DEFAULT_LIMITS,
  handleWebVoiceSocket,
  OPENING_CHECK_LIMITS,
  type WebVoiceSocket,
} from '../_shared/web-voice-core.ts';
import { buildWebVoiceSettings } from '../_shared/web-voice-settings.ts';
import { SupabaseWebVoiceStore } from '../_shared/web-voice-store.ts';

interface DenoRuntime {
  serve(handler: (request: Request) => Response | Promise<Response>): void;
  upgradeWebSocket(request: Request): { response: Response; socket: WebSocket };
}

const deno = (globalThis as unknown as { Deno?: DenoRuntime }).Deno;
if (!deno) throw new Error('This function must run in the Deno edge runtime.');
const env = runtimeEnv();
const supabaseUrl = env.get('SUPABASE_URL') ?? '';
const serviceKey = env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
const store = new SupabaseWebVoiceStore(new SupabaseRest({ url: supabaseUrl, serviceKey }));
const authenticate = createSupabaseAuthenticator(supabaseUrl, env.get('SUPABASE_ANON_KEY') ?? '');
const activeUsers = new Set<string>();
const hospitals = createHospitalFinder({
  directory: new SupabaseFacilityDirectory(new SupabaseRest({ url: supabaseUrl, serviceKey })),
  googleMapsKey: env.get('GOOGLE_MAPS_API_KEY'),
  openStreetMap: env.get('WEB_VOICE_OPENSTREETMAP'),
});
// Gemini Live is the active provider; WEB_VOICE_PROVIDER=deepgram selects the fallback.
const useGemini = env.get('WEB_VOICE_PROVIDER') !== 'deepgram';
const callOptions = {
  authorizedOrg: env.get('WEB_VOICE_AUTHORIZED_ORG'),
  campsJson: env.get('WEB_VOICE_CAMPS_JSON'),
};

deno.serve((request) => {
  const allowedOrigin = env.get('DASHBOARD_ORIGIN') ?? 'http://localhost:5173';
  if (request.headers.get('origin') !== allowedOrigin)
    return new Response('Origin not allowed', { status: 403 });
  if (request.headers.get('upgrade')?.toLowerCase() !== 'websocket')
    return new Response('WebSocket upgrade required', { status: 426 });
  const { response, socket } = deno.upgradeWebSocket(request);
  socket.onopen = () => {
    handleWebVoiceSocket(socket as unknown as WebVoiceSocket, {
      authenticate,
      connectAgent: () => {
        if (useGemini) {
          // Server-side only: the key is in this Edge Function's URL to Google, never the browser.
          const geminiKey = env.get('GEMINI_API_KEY');
          if (!isValidGeminiApiKey(geminiKey)) throw new Error('GEMINI_API_KEY not found');
          return createGeminiAgentSocket(new WebSocket(geminiLiveUrl(geminiKey)) as RawSocket);
        }
        const apiKey = env.get('DEEPGRAM_API_KEY');
        if (!apiKey) throw new Error('DEEPGRAM_API_KEY not found');
        return new WebSocket('wss://agent.deepgram.com/v1/agent/converse', [
          'token',
          apiKey,
        ]) as unknown as WebVoiceSocket;
      },
      settings: () =>
        useGemini
          ? buildGeminiLiveSetup(
              {
                model: env.get('WEB_VOICE_GEMINI_MODEL'),
                voice: env.get('WEB_VOICE_GEMINI_VOICE'),
              },
              callOptions,
            )
          : buildWebVoiceSettings(
              {
                speakModel: env.get('WEB_VOICE_TTS_MODEL'),
                speakExpressivity: env.get('WEB_VOICE_EXPRESSIVITY'),
                speakSpeed: env.get('WEB_VOICE_SPEED'),
                thinkProvider: env.get('WEB_VOICE_LLM_PROVIDER'),
                thinkModel: env.get('WEB_VOICE_LLM_MODEL'),
              },
              callOptions,
            ),
      store,
      hospitals,
      provider: useGemini ? 'gemini' : 'deepgram',
      translator: env.get('GEMINI_API_KEY')
        ? new GeminiTranscriptTranslator(
            env.get('GEMINI_API_KEY') ?? '',
            env.get('WEB_VOICE_TRANSLATE_MODEL'),
          )
        : undefined,
      activeUsers,
      limits: {
        ...DEFAULT_LIMITS,
        ...OPENING_CHECK_LIMITS,
        maxSessionMs: positiveInteger(env.get('WEB_VOICE_MAX_SECONDS'), 240) * 1_000,
      },
    });
  };
  return response;
});
