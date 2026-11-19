import { WebSocket } from 'ws';
import {
  buildModelSetup,
  modelSocketUrl,
  type RelayCallContext,
} from '../supabase/functions/_shared/relay-core.ts';
import { buildSystemInstruction } from '../supabase/functions/_shared/prompt.ts';
import { isValidGeminiApiKey } from '../supabase/functions/_shared/env.ts';

const OPEN = WebSocket.OPEN;
const MODEL_ENDPOINT =
  'wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1alpha.GenerativeService.BidiGenerateContent';
const MAX_SESSION_MS = 4 * 60 * 1_000;
const SETUP_TIMEOUT_MS = 15_000;
const FIRST_AUDIO_TIMEOUT_MS = 12_000;

export interface LocalVoiceTestOptions {
  apiKey?: string;
  modelName: string;
  voice?: string;
  modelEndpoint?: string;
  connectModel?: (url: string) => WebSocket;
}

interface GeminiFunctionCall {
  id?: string;
  name?: string;
  args?: Record<string, unknown>;
}

interface GeminiMessage {
  setupComplete?: unknown;
  error?: unknown;
  serverContent?: {
    interrupted?: boolean;
    turnComplete?: boolean;
    inputTranscription?: { text?: string };
    outputTranscription?: { text?: string };
    modelTurn?: {
      parts?: Array<{ inlineData?: { data?: string }; functionCall?: GeminiFunctionCall }>;
    };
  };
  toolCall?: { functionCalls?: GeminiFunctionCall[] };
}

interface BrowserMessage {
  type?: unknown;
  data?: unknown;
}

function localTestInstruction(context: RelayCallContext): string {
  return buildSystemInstruction(context)
    .replace(
      'நீங்கள் தமிழ்நாடு சுகாதாரத் துறையின் அன்பான, பொறுமையான தானியங்கி உதவியாளர்.',
      'நீங்கள் NALAM உள்ளூர் குரல் சோதனையின் அன்பான, பொறுமையான தானியங்கி AI உதவியாளர்.',
    )
    .replace(
      'பெயர் தெரிந்தால் “வணக்கம். நான் அன்புடையீர் அவர்களிடம் பேசுகிறேனா?” என்று மட்டும் கேட்டு அமைதியாகக் காத்திருங்கள். பெயர் தெரியாவிட்டால் “வணக்கம், பேசலாமா?” என்று மட்டும் கேளுங்கள்.',
      'உள்ளூர் சோதனையில் பெயர் வழங்கப்படவில்லை. “வணக்கம், பேசலாமா?” என்று மட்டும் கேட்டு அமைதியாகக் காத்திருங்கள்.',
    )
    .replace(
      'இது சுகாதாரத் துறையின் தானியங்கி உதவியாளர் அழைப்பு. இந்த உரையாடல் பதிவு செய்யப்படலாம். தொடரவும் பதிவுசெய்யவும் சம்மதமா?',
      'இது NALAM உள்ளூர் குரல் சோதனை. உங்கள் குரல் Gemini Live-க்கு அனுப்பப்படுகிறது; NALAM இந்தச் சோதனையைச் சேமிக்காது. தொடர விரும்புகிறீர்களா?',
    )
    .replace(
      'தெளிவான சம்மதம் கிடைத்த உடனே log_symptoms(consent_given=true, consent_only=true) அழைக்கவும்.',
      'தெளிவான சம்மதம் கிடைத்த உடனே சோதனையைத் தொடருங்கள்; உங்கள் அனுமதிக்கு முன் உடல்நலக் கேள்விகளைக் கேட்காதீர்கள்.',
    )
    .replace(
      'அறிகுறிப் பகுதி முடிந்தவுடன் log_symptoms மூலம் சொன்னவற்றை மட்டும் சேமியுங்கள்.',
      'உள்ளூர் சோதனையில் எந்த அறிகுறித் தகவலையும் சேமிக்காதீர்கள்; log_symptoms கருவி சோதனைக்கான தற்காலிக பதில் மட்டுமே.',
    )
    .replace(
      'found=false என்றால் சிறப்பு எச்சரிக்கை இல்லை என்றும் பொதுவான மழைக்கால முன்னெச்சரிக்கைகளைப் பின்பற்றலாம் என்றும் சொல்லுங்கள்.',
      'உள்ளூர் சோதனையில் advisory தகவல் இல்லை என்றால், அது கிடைக்கவில்லை என்று மட்டும் சொல்லுங்கள்; சிறப்பு எச்சரிக்கை இல்லை என்று கூறாதீர்கள்.',
    );
}

function safeErrorMessage(error: unknown): string {
  const detail = JSON.stringify(error ?? '').toLowerCase();
  if (detail.includes('429') || detail.includes('quota') || detail.includes('resource_exhausted'))
    return 'Gemini quota or billing limit reached. Check the Google AI Studio project quota and billing state.';
  if (detail.includes('401') || detail.includes('403') || detail.includes('api key'))
    return 'Gemini rejected the server-side API key or project access. Check the key in supabase/functions/.env.';
  if (detail.includes('404') || detail.includes('model'))
    return 'Gemini could not find or access the configured Live model. Check GEMINI_MODEL and project access.';
  return 'Gemini Live connection failed. Check network access and the server terminal for the stage of failure.';
}

function parseGeminiMessage(data: WebSocket.RawData): GeminiMessage {
  return JSON.parse(data.toString()) as GeminiMessage;
}

export function attachLocalVoiceTestSession(
  browser: WebSocket,
  options: LocalVoiceTestOptions,
): void {
  let gemini: WebSocket | undefined;
  let modelReady = false;
  let started = false;
  let closed = false;
  let firstAudioReceived = false;
  let pendingEndCall = false;
  let setupTimer: ReturnType<typeof setTimeout> | undefined;
  let firstAudioTimer: ReturnType<typeof setTimeout> | undefined;
  let sessionTimer: ReturnType<typeof setTimeout> | undefined;
  let endCallTimer: ReturnType<typeof setTimeout> | undefined;

  const sendBrowser = (message: unknown) => {
    if (browser.readyState === OPEN) browser.send(JSON.stringify(message));
  };
  const closeSession = (reason: string) => {
    if (closed) return;
    closed = true;
    for (const timer of [setupTimer, firstAudioTimer, sessionTimer, endCallTimer]) {
      if (timer) clearTimeout(timer);
    }
    sendBrowser({ type: 'ended', reason });
    if (gemini && gemini.readyState < WebSocket.CLOSING) gemini.close(1000, 'local test ended');
    if (browser.readyState < WebSocket.CLOSING) browser.close(1000, reason);
  };
  const fail = (code: string, message: string) => {
    sendBrowser({ type: 'error', code, message });
    closeSession(code);
  };

  const dispatchTool = (call: GeminiFunctionCall) => {
    if (!call.name) return;
    let result: Record<string, unknown>;
    switch (call.name) {
      case 'get_advisory':
        result = { found: false, localTestUnavailable: true };
        break;
      case 'find_facility':
        result = { found: false, localTestUnavailable: true };
        break;
      case 'log_symptoms':
        result = { saved: false, localTestOnly: true, dataPersisted: false };
        sendBrowser({
          type: 'tool',
          name: call.name,
          message: 'Health answers are not saved in local voice test mode.',
        });
        break;
      case 'flag_urgent':
        result = { flagged: true, localTestOnly: true, notificationSent: false };
        sendBrowser({ type: 'urgent', message: 'Local test only: no alert was sent or stored.' });
        break;
      case 'end_call':
        result = { ended: true, localTestOnly: true };
        pendingEndCall = true;
        if (call.id && gemini?.readyState === OPEN)
          gemini.send(
            JSON.stringify({
              toolResponse: {
                functionResponses: [{ id: call.id, name: call.name, response: { result } }],
              },
            }),
          );
        return;
      default:
        result = { error: 'tool_unavailable_in_local_test' };
        break;
    }
    if (call.id && gemini?.readyState === OPEN) {
      gemini.send(
        JSON.stringify({
          toolResponse: {
            functionResponses: [{ id: call.id, name: call.name, response: { result } }],
          },
        }),
      );
    }
  };

  const handleGeminiMessage = (message: GeminiMessage) => {
    if (message.error) {
      fail('gemini_request_failed', safeErrorMessage(message.error));
      return;
    }
    if ('setupComplete' in message) {
      modelReady = true;
      if (setupTimer) clearTimeout(setupTimer);
      sendBrowser({ type: 'status', state: 'ready', model: options.modelName });
      gemini?.send(
        JSON.stringify({
          realtimeInput: {
            text: 'Speak first in natural, simple spoken Tamil. Ask only whether you may speak with the person, then wait silently. Do not introduce the survey before identity is confirmed.',
          },
        }),
      );
      firstAudioTimer = setTimeout(() => {
        if (!firstAudioReceived && !closed)
          fail(
            'no_greeting_audio',
            'Gemini connected but did not return its opening audio in time.',
          );
      }, FIRST_AUDIO_TIMEOUT_MS);
      return;
    }
    if (message.serverContent?.interrupted) sendBrowser({ type: 'interrupted' });
    const inputText = message.serverContent?.inputTranscription?.text;
    if (inputText?.trim()) sendBrowser({ type: 'transcript', role: 'user', text: inputText });
    const outputText = message.serverContent?.outputTranscription?.text;
    if (outputText?.trim())
      sendBrowser({ type: 'transcript', role: 'assistant', text: outputText });
    for (const part of message.serverContent?.modelTurn?.parts ?? []) {
      if (part.inlineData?.data) {
        firstAudioReceived = true;
        if (firstAudioTimer) clearTimeout(firstAudioTimer);
        sendBrowser({ type: 'audio', data: part.inlineData.data, sampleRate: 24_000 });
        sendBrowser({ type: 'status', state: 'speaking' });
      }
      if (part.functionCall) dispatchTool(part.functionCall);
    }
    for (const call of message.toolCall?.functionCalls ?? []) dispatchTool(call);
    if (message.serverContent?.turnComplete) {
      sendBrowser({ type: 'status', state: 'ready' });
      if (pendingEndCall)
        endCallTimer = setTimeout(() => closeSession('conversation_finished'), 2_000);
    }
  };

  const start = () => {
    if (started || closed) return;
    started = true;
    if (!isValidGeminiApiKey(options.apiKey)) {
      fail(
        options.apiKey ? 'invalid_api_key_format' : 'missing_api_key',
        'Set a valid GEMINI_API_KEY in supabase/functions/.env or the server environment.',
      );
      return;
    }
    sendBrowser({ type: 'status', state: 'connecting', model: options.modelName });
    try {
      gemini = (options.connectModel ?? ((url) => new WebSocket(url)))(
        modelSocketUrl(options.modelEndpoint ?? MODEL_ENDPOINT, options.apiKey),
      );
    } catch {
      fail('gemini_socket_failed', safeErrorMessage('socket connection failed'));
      return;
    }
    gemini.on('open', () => {
      if (closed) return;
      const context: RelayCallContext = {
        callId: 'local-voice-test',
        voice: options.voice,
      };
      const setup = buildModelSetup(context, options.modelName, {
        includeTranscriptions: true,
        includeAffectiveDialog: false,
        systemInstruction: localTestInstruction(context),
      });
      gemini?.send(JSON.stringify(setup));
      setupTimer = setTimeout(() => {
        if (!modelReady && !closed)
          fail(
            'gemini_setup_timeout',
            'Gemini Live did not complete session setup within 15 seconds.',
          );
      }, SETUP_TIMEOUT_MS);
    });
    gemini.on('message', (data) => {
      try {
        handleGeminiMessage(parseGeminiMessage(data));
      } catch {
        fail('gemini_message_invalid', 'Gemini returned an unreadable response.');
      }
    });
    gemini.on('error', () => {
      if (!closed) fail('gemini_socket_failed', safeErrorMessage('socket connection failed'));
    });
    gemini.on('close', (code) => {
      if (!closed) {
        const message =
          code === 1008
            ? 'Gemini rejected the session setup. Check the configured model and API project access.'
            : 'Gemini Live closed the connection unexpectedly.';
        fail('gemini_closed', message);
      }
    });
    sessionTimer = setTimeout(() => closeSession('four_minute_limit'), MAX_SESSION_MS);
  };

  browser.on('message', (raw) => {
    let message: BrowserMessage;
    try {
      message = JSON.parse(raw.toString()) as BrowserMessage;
    } catch {
      fail('invalid_browser_message', 'The local test sent an invalid message.');
      return;
    }
    if (message.type === 'start') {
      start();
      return;
    }
    if (message.type === 'stop') {
      closeSession('stopped_by_user');
      return;
    }
    if (
      message.type === 'audio' &&
      modelReady &&
      typeof message.data === 'string' &&
      message.data.length <= 16_000 &&
      gemini?.readyState === OPEN
    ) {
      gemini.send(
        JSON.stringify({
          realtimeInput: {
            audio: { data: message.data, mimeType: 'audio/pcm;rate=16000' },
          },
        }),
      );
    }
  });
  browser.on('close', () => closeSession('browser_disconnected'));
  browser.on('error', () => closeSession('browser_socket_failed'));
}

export const localVoiceTestConfiguration = {
  modelEndpoint: MODEL_ENDPOINT,
  maxSessionMs: MAX_SESSION_MS,
};
