/**
 * Presents a Gemini Live API session to the browser voice relay (web-voice-core.ts) in the
 * message shapes the relay already handles, so sign-in, consent, symptom saving, triage, the
 * urgent warning and session limits are shared with the Deepgram fallback instead of copied.
 *
 * Relay -> adapter                      adapter -> Gemini
 *   {type:'GeminiSetup', setup, greet}    {setup}, then the greeting directive after setupComplete
 *   binary PCM16 16 kHz                   {realtimeInput:{audio:{data, mimeType}}}
 *   {type:'FunctionCallResponse'}         {toolResponse:{functionResponses:[...]}}
 *   KeepAlive / UpdatePrompt              dropped (Gemini needs no keep-alive and follows the
 *                                         caller's language natively)
 *
 * Gemini -> adapter                     adapter -> relay
 *   setupComplete                         {type:'SettingsApplied'}
 *   modelTurn inlineData (24 kHz PCM)     binary audio
 *   inputTranscription                    {type:'ConversationText', role:'user'} once per turn
 *   outputTranscription                   {type:'ConversationText', role:'assistant'} per turn
 *   interrupted                           {type:'UserStartedSpeaking'}
 *   voiceActivity start / first words     {type:'CallerActivity'}
 *   turnComplete                          {type:'AgentAudioDone'}
 *   toolCall                              {type:'FunctionCallRequest'}
 *
 * The API key never leaves the server: it is used only to open the server-side socket.
 */
import { decodeBase64, encodeBase64 } from './base64.ts';
import type { WebVoiceSocket } from './web-voice-core.ts';

export const GEMINI_LIVE_URL =
  'wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContent';

const OPEN = 1;
type Listener = (event: { data?: unknown }) => void;
type EventName = 'message' | 'close' | 'error' | 'open';

/** The relay's settings message for a Gemini session (built by gemini-live-settings.ts). */
export interface GeminiSetupMessage {
  type: 'GeminiSetup';
  setup: Record<string, unknown>;
  /** Sent as text after setupComplete so the agent speaks first. */
  greetingDirective: string;
  /**
   * Sent once, as soon as the caller first speaks, so the reply to their "hello" starts with the
   * AI introduction. In the system instruction alone it was skipped in about half the calls.
   */
  answerDirective?: string;
}

interface GeminiServerMessage {
  setupComplete?: unknown;
  serverContent?: {
    modelTurn?: { parts?: Array<{ inlineData?: { data?: string; mimeType?: string } }> };
    inputTranscription?: { text?: string };
    outputTranscription?: { text?: string };
    interrupted?: boolean;
    turnComplete?: boolean;
  };
  voiceActivity?: { type?: string };
  toolCall?: { functionCalls?: Array<{ id?: string; name?: string; args?: unknown }> };
  toolCallCancellation?: { ids?: string[] };
  goAway?: unknown;
  error?: { code?: number; message?: string; status?: string };
}

/** Minimal shape of the platform WebSocket (Node `ws` or the Deno/browser WebSocket). */
export interface RawSocket {
  readonly readyState: number;
  binaryType?: string;
  send(data: string): void;
  close(code?: number, reason?: string): void;
  addEventListener(
    type: EventName,
    listener: (event: { data?: unknown; code?: number; reason?: string }) => void,
  ): void;
}

export interface GeminiAdapterOptions {
  /** Called for adapter-level events worth logging (never with audio or transcript text). */
  log?: (event: string, fields?: Record<string, unknown>) => void;
  /** Diagnostics: the field names of every server message, with no audio or text content. */
  trace?: (fields: string[]) => void;
  /**
   * If the caller finished speaking and Gemini has produced nothing after this long, it is asked
   * once to reply. Live tests saw Gemini occasionally stay silent after a short answer.
   */
  replyNudgeMs?: number;
  /** Silence allowed after tool answers before Gemini is asked to continue. */
  afterToolNudgeMs?: number;
}

// Replies start within 2-3 s (slowest seen on live calls: 3.9 s). A live call on 2026-12-13
// heard the caller, then stalled 7 s until prompted, so the prompt comes after 4.5 s, not 8 s.
const DEFAULT_REPLY_NUDGE_MS = 4_500;
const DEFAULT_AFTER_TOOL_NUDGE_MS = 4_000;
/** Longest wait for the remaining answers of a group before the ones in hand are sent. */
const TOOL_GROUP_WAIT_MS = 3_000;
const AFTER_TOOL_NUDGE =
  '(The tools have answered and the caller is waiting in silence. Continue the conversation now with your next line, following your instructions.)';
const REPLY_NUDGE =
  '(The caller has finished speaking and is waiting. Reply now to what they said, following your instructions.)';

export function geminiLiveUrl(apiKey: string): string {
  return `${GEMINI_LIVE_URL}?key=${encodeURIComponent(apiKey)}`;
}

/**
 * Transcript chunks are whole words or phrases. Gemini 3.8 sometimes drops the space between
 * two chunks ("நான்நலம்health"), so one is added when neither side has whitespace.
 */
export function joinChunk(text: string, chunk: string): string {
  if (!text || /\s$/.test(text) || /^[\s.,!?;:)]/.test(chunk)) return text + chunk;
  return `${text} ${chunk}`;
}

async function textOf(data: unknown): Promise<string | null> {
  if (typeof data === 'string') return data;
  // Gemini sends JSON frames as binary WebSocket messages.
  if (data instanceof ArrayBuffer) return new TextDecoder().decode(data);
  if (data instanceof Uint8Array) return new TextDecoder().decode(data);
  if (typeof Blob !== 'undefined' && data instanceof Blob) return await data.text();
  return null;
}

/** Wraps a raw Gemini Live socket so the relay can drive it like the Deepgram agent. */
export function createGeminiAgentSocket(
  raw: RawSocket,
  options: GeminiAdapterOptions = {},
): WebVoiceSocket {
  const listeners: Record<EventName, Listener[]> = { message: [], close: [], error: [], open: [] };
  const emit = (type: EventName, data?: unknown) => {
    for (const listener of listeners[type]) listener({ data });
  };
  const toRelay = (message: Record<string, unknown>) => emit('message', JSON.stringify(message));
  const toGemini = (message: unknown) => {
    if (raw.readyState === OPEN) raw.send(JSON.stringify(message));
  };

  let greetingDirective = '';
  let answerDirective = '';
  let userText = '';
  let agentText = '';
  let agentAudioThisTurn = false;
  const cancelled = new Set<string>();
  const endCallIds = new Set<string>();
  // Frames are decoded in arrival order even when a Blob needs an async read.
  let queue: Promise<void> = Promise.resolve();
  let nudgeTimer: ReturnType<typeof setTimeout> | undefined;
  let nudgedThisTurn = false;
  const nudgeMs = options.replyNudgeMs ?? DEFAULT_REPLY_NUDGE_MS;
  const afterToolNudgeMs = options.afterToolNudgeMs ?? DEFAULT_AFTER_TOOL_NUDGE_MS;
  /** The caller finished a turn, or a tool was answered: start waiting for Gemini's reply. */
  const awaitReply = (ms = nudgeMs, text = REPLY_NUDGE) => {
    if (nudgeTimer) clearTimeout(nudgeTimer);
    nudgeTimer = setTimeout(() => {
      nudgeTimer = undefined;
      if (nudgedThisTurn) return;
      nudgedThisTurn = true;
      options.log?.('reply_nudge');
      toGemini({ realtimeInput: { text } });
    }, ms);
  };
  /**
   * Answers to tools Gemini asked for together, sent back together in one toolResponse. Sent one
   * by one, Gemini sometimes never spoke again (live, 2026-12-13: silence after consent + area).
   */
  let waiting = new Set<string>();
  let answers: Array<Record<string, unknown>> = [];
  let flushTimer: ReturnType<typeof setTimeout> | undefined;
  const flushAnswers = () => {
    if (flushTimer) clearTimeout(flushTimer);
    flushTimer = undefined;
    waiting = new Set();
    if (!answers.length) return;
    toGemini({ toolResponse: { functionResponses: answers } });
    answers = [];
    // Gemini must now speak; if it stays silent, it is asked to carry on.
    awaitReply(afterToolNudgeMs, AFTER_TOOL_NUDGE);
  };
  /** Gemini is replying (audio, transcript or a tool call). */
  const replying = () => {
    if (nudgeTimer) clearTimeout(nudgeTimer);
    nudgeTimer = undefined;
    nudgedThisTurn = false;
  };

  const flushUser = () => {
    const text = userText.trim();
    userText = '';
    if (text) toRelay({ type: 'ConversationText', role: 'user', content: text });
  };
  const flushAgent = () => {
    // Gemini sometimes transcribes silence as markers such as "<no speech>{pause}".
    const text = agentText
      .replace(/<[^>]*>|\{[^}]*\}/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
    agentText = '';
    if (text) toRelay({ type: 'ConversationText', role: 'assistant', content: text });
  };

  const onGemini = (message: GeminiServerMessage) => {
    options.trace?.(
      Object.entries(message).flatMap(([key, value]) =>
        key === 'serverContent' && value && typeof value === 'object'
          ? Object.keys(value).map((field) => `serverContent.${field}`)
          : [key],
      ),
    );
    if (message.error) {
      options.log?.('gemini_error', { status: message.error.status, code: message.error.code });
      toRelay({ type: 'Error', code: message.error.status ?? 'GEMINI_ERROR' });
      return;
    }
    if ('setupComplete' in message) {
      toRelay({ type: 'SettingsApplied' });
      if (greetingDirective) toGemini({ realtimeInput: { text: greetingDirective } });
      return;
    }
    if (message.voiceActivity?.type === 'ACTIVITY_START') {
      if (nudgeTimer) clearTimeout(nudgeTimer);
      // The relay's "anyone there?" check must not talk over a caller who just started.
      toRelay({ type: 'CallerActivity' });
    }
    if (message.voiceActivity?.type === 'ACTIVITY_END') awaitReply();
    const content = message.serverContent;
    if (content) {
      if (content.inputTranscription?.text) {
        if (!userText) toRelay({ type: 'CallerActivity' });
        if (answerDirective) {
          toGemini({ realtimeInput: { text: answerDirective } });
          answerDirective = '';
        }
        userText = joinChunk(userText, content.inputTranscription.text);
        if (!nudgeTimer) awaitReply();
      }
      if (content.modelTurn || content.outputTranscription) replying();
      if (content.interrupted) {
        flushAgent();
        agentAudioThisTurn = false;
        toRelay({ type: 'UserStartedSpeaking' });
      }
      for (const part of content.modelTurn?.parts ?? []) {
        const data = part.inlineData?.data;
        if (!data || !part.inlineData?.mimeType?.startsWith('audio/')) continue;
        // The caller's words belong before the reply in the transcript.
        flushUser();
        agentAudioThisTurn = true;
        emit('message', decodeBase64(data).buffer);
      }
      if (content.outputTranscription?.text) {
        flushUser();
        agentText = joinChunk(agentText, content.outputTranscription.text);
      }
      if (content.turnComplete) {
        flushUser();
        flushAgent();
        if (agentAudioThisTurn) toRelay({ type: 'AgentAudioDone' });
        agentAudioThisTurn = false;
      }
    }
    if (message.toolCall?.functionCalls?.length) {
      replying();
      // What the agent already said this turn decides whether end_call is answered.
      flushUser();
      flushAgent();
      flushAnswers();
      if (nudgeTimer) clearTimeout(nudgeTimer);
      nudgeTimer = undefined;
      const functions = message.toolCall.functionCalls.map((call) => {
        if (call.name === 'end_call' && call.id) endCallIds.add(call.id);
        else if (call.id) waiting.add(call.id);
        return {
          id: call.id,
          name: call.name,
          arguments: JSON.stringify(call.args ?? {}),
          client_side: true,
        };
      });
      toRelay({ type: 'FunctionCallRequest', functions });
    }
    for (const id of message.toolCallCancellation?.ids ?? []) {
      cancelled.add(id);
      options.log?.('tool_cancelled');
      if (waiting.delete(id) && !waiting.size) flushAnswers();
    }
    if (message.goAway) options.log?.('go_away');
  };

  const fromRelay = (data: string | Uint8Array) => {
    if (typeof data !== 'string') {
      toGemini({
        realtimeInput: { audio: { data: encodeBase64(data), mimeType: 'audio/pcm;rate=16000' } },
      });
      return;
    }
    const message = JSON.parse(data) as Record<string, unknown>;
    if (message.type === 'GeminiSetup') {
      const setup = message as unknown as GeminiSetupMessage;
      greetingDirective = setup.greetingDirective;
      answerDirective = setup.answerDirective ?? '';
      toGemini({ setup: setup.setup });
    } else if (message.type === 'FunctionCallResponse') {
      const id = String(message.id ?? '');
      // A call Gemini cancelled (the caller interrupted) must not be answered.
      if (cancelled.has(id)) return;
      let output: unknown;
      try {
        output = JSON.parse(String(message.content ?? '{}'));
      } catch {
        output = { result: message.content };
      }
      const response: Record<string, unknown> = {
        id,
        name: message.name,
        response: { output },
      };
      // end_call is non-blocking: its answer only prompts a goodbye once the agent is idle.
      if (endCallIds.has(id)) {
        response.scheduling = 'WHEN_IDLE';
        toGemini({ toolResponse: { functionResponses: [response] } });
        return;
      }
      answers.push(response);
      waiting.delete(id);
      if (!waiting.size) flushAnswers();
      else flushTimer ??= setTimeout(flushAnswers, TOOL_GROUP_WAIT_MS);
    } else if (message.type === 'UpdatePrompt' && typeof message.prompt === 'string') {
      // The relay's language switch: added as context without starting a reply.
      toGemini({
        clientContent: {
          turns: [
            { role: 'user', parts: [{ text: `(Note for the assistant: ${message.prompt})` }] },
          ],
          turnComplete: false,
        },
      });
    }
    if (message.type === 'Nudge' && typeof message.text === 'string') {
      // Silence or time-limit prompts: realtime text makes Gemini speak.
      toGemini({ realtimeInput: { text: message.text } });
    }
    // KeepAlive has no Gemini equivalent and is not needed.
  };

  raw.binaryType = 'arraybuffer';
  raw.addEventListener('open', () => emit('open'));
  raw.addEventListener('message', (event) => {
    queue = queue.then(async () => {
      const text = await textOf(event.data);
      if (text === null) return;
      let message: GeminiServerMessage;
      try {
        message = JSON.parse(text) as GeminiServerMessage;
      } catch {
        toRelay({ type: 'Error', code: 'GEMINI_UNREADABLE' });
        return;
      }
      onGemini(message);
    });
    // One failing message must not break the chain: every later message (the agent's voice,
    // the close) would be dropped and the caller left in silence (seen live, 2026-12-13).
    queue = queue.catch((error: unknown) => {
      options.log?.('message_failed', {
        error: (error instanceof Error ? error.message : String(error)).slice(0, 200),
      });
    });
  });
  raw.addEventListener('error', () => emit('error'));
  raw.addEventListener('close', (event) => {
    if (nudgeTimer) clearTimeout(nudgeTimer);
    if (flushTimer) clearTimeout(flushTimer);
    // 1007/1008 mean the setup or key was rejected; the relay reports it as a closed session.
    options.log?.('closed', { code: event.code, reason: String(event.reason ?? '').slice(0, 200) });
    void queue.then(() => emit('close'));
  });

  return {
    get readyState() {
      return raw.readyState;
    },
    send: fromRelay,
    close: (code, reason) => raw.close(code, reason),
    addEventListener: (type, listener) => listeners[type].push(listener),
  };
}
