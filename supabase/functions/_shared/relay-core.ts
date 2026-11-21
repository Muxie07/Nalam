import { convertModelAudio, convertTwilioAudio } from './audio.ts';
import { isValidGeminiApiKey } from './env.ts';
import { logGate } from './logger.ts';
import { buildSystemInstruction, buildToolDeclarations } from './prompt.ts';

export interface RelaySocket {
  readonly readyState: number;
  send(data: string): void;
  close(code?: number, reason?: string): void;
  addEventListener(
    type: 'message' | 'close' | 'error' | 'open',
    listener: (event: { data?: unknown }) => void,
  ): void;
}

export interface TwilioStart {
  callSid: string;
  streamSid: string;
  customParameters?: Record<string, string>;
}

export interface RelayCallContext {
  callId: string;
  name?: string;
  pincode?: string;
  ward?: string;
  district?: string;
  fromNumber?: string;
  toNumber?: string;
  voice?: string;
  callTimeLimitMs?: number;
}

export interface ToolResult {
  result: unknown;
  terminalOutcome?: 'completed' | 'declined' | 'abusive' | 'time_limit' | 'urgent_handed_off';
}

export interface RelayDependencies {
  apiKey?: string;
  modelName: string;
  modelEndpoint: string;
  callTimeLimitMs: number;
  silenceNudgeMs: number;
  setupTimeoutMs: number;
  /** Log (but keep the call) if no audio has gone out after this long. */
  firstAudioTimeoutMs: number;
  /** End the call as failed if still no audio after this long. Defaults to 10 s. */
  firstAudioAbortMs?: number;
  wrapUpGraceMs: number;
  connectModel(url: string): RelaySocket;
  validateStart?(start: TwilioStart): boolean | Promise<boolean>;
  loadCall(start: TwilioStart): Promise<RelayCallContext>;
  setCallActive(callId: string, callSid: string): Promise<void>;
  finishCall(callId: string, outcome: string, failed?: boolean): Promise<void>;
  hangup(callSid: string): Promise<void>;
  handleTool(
    name: string,
    args: Record<string, unknown>,
    context: RelayCallContext,
  ): Promise<unknown>;
  log?: (level: 'info' | 'warn' | 'error', fields: Parameters<typeof logGate>[1]) => void;
}

interface TwilioMessage {
  event?: string;
  streamSid?: string;
  start?: TwilioStart;
  media?: { payload?: string };
}

interface ModelMessage {
  setupComplete?: unknown;
  serverContent?: {
    interrupted?: boolean;
    modelTurn?: {
      parts?: Array<{ inlineData?: { data?: string }; functionCall?: ModelFunctionCall }>;
    };
  };
  toolCall?: { functionCalls?: ModelFunctionCall[] };
  toolCallCancellation?: { ids?: string[] };
  error?: unknown;
}

interface ModelFunctionCall {
  id?: string;
  name?: string;
  args?: Record<string, unknown>;
}

const OPEN = 1;
const BASE64_CHUNK = 0x8000;

function decodeBase64(encoded: string): Uint8Array {
  const binary = atob(encoded);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
  return bytes;
}

function encodeBase64(input: Uint8Array): string {
  let binary = '';
  for (let index = 0; index < input.length; index += BASE64_CHUNK) {
    binary += String.fromCharCode(...input.subarray(index, index + BASE64_CHUNK));
  }
  return btoa(binary);
}

function parseMessage(data: unknown): Record<string, unknown> {
  if (typeof data === 'string') return JSON.parse(data) as Record<string, unknown>;
  if (data instanceof ArrayBuffer)
    return JSON.parse(new TextDecoder().decode(data)) as Record<string, unknown>;
  if (ArrayBuffer.isView(data)) {
    return JSON.parse(new TextDecoder().decode(data as ArrayBufferView)) as Record<string, unknown>;
  }
  throw new TypeError('WebSocket message was not text or bytes.');
}

function safeLog(
  dependencies: RelayDependencies,
  level: 'info' | 'warn' | 'error',
  fields: Parameters<typeof logGate>[1],
) {
  (dependencies.log ?? logGate)(level, fields);
}

function sendJson(socket: RelaySocket, payload: unknown): void {
  if (socket.readyState !== OPEN) throw new Error('WebSocket is not open.');
  socket.send(JSON.stringify(payload));
}

export function modelSocketUrl(endpoint: string, apiKey: string): string {
  const separator = endpoint.includes('?') ? '&' : '?';
  return `${endpoint}${separator}key=${encodeURIComponent(apiKey)}`;
}

export interface ModelSetupOptions {
  includeTranscriptions?: boolean;
  systemInstruction?: string;
}

export function buildModelSetup(
  context: RelayCallContext,
  modelName: string,
  options: ModelSetupOptions = {},
): unknown {
  return {
    setup: {
      model: modelName.startsWith('models/') ? modelName : `models/${modelName}`,
      generationConfig: {
        responseModalities: ['AUDIO'],
        speechConfig: {
          voiceConfig: { prebuiltVoiceConfig: { voiceName: context.voice ?? 'Aoede' } },
        },
      },
      ...(options.includeTranscriptions
        ? { inputAudioTranscription: {}, outputAudioTranscription: {} }
        : {}),
      realtimeInputConfig: {
        automaticActivityDetection: {
          disabled: false,
          prefixPaddingMs: 80,
          silenceDurationMs: 650,
        },
      },
      systemInstruction: {
        parts: [{ text: options.systemInstruction ?? buildSystemInstruction(context) }],
      },
      tools: buildToolDeclarations(),
    },
  };
}

export interface RelayHandle {
  readonly done: Promise<void>;
}

export function handleTwilioSocket(
  twilio: RelaySocket,
  dependencies: RelayDependencies,
): RelayHandle {
  const sessionId = crypto.randomUUID();
  const inboundBuffer: string[] = [];
  let model: RelaySocket | undefined;
  let context: RelayCallContext | undefined;
  let persistedCallId: string | undefined;
  let callSid: string | undefined;
  let streamSid: string | undefined;
  let started = false;
  let ready = false;
  let ended = false;
  let firstAudioLogged = false;
  let timeLimitReached = false;
  let silenceTimer: ReturnType<typeof setTimeout> | undefined;
  let callTimer: ReturnType<typeof setTimeout> | undefined;
  let forceTimer: ReturnType<typeof setTimeout> | undefined;
  let setupTimer: ReturnType<typeof setTimeout> | undefined;
  let firstAudioTimer: ReturnType<typeof setTimeout> | undefined;
  let firstAudioAbortTimer: ReturnType<typeof setTimeout> | undefined;
  let finishDone: (() => void) | undefined;
  const done = new Promise<void>((resolve) => {
    finishDone = resolve;
  });

  const log = (
    level: 'info' | 'warn' | 'error',
    gate: string,
    status: 'started' | 'passed' | 'failed' | 'event',
    extra: Record<string, unknown> = {},
  ) => {
    safeLog(dependencies, level, { session_id: sessionId, gate, status, ...extra });
  };
  const clearTimers = () => {
    for (const timer of [
      silenceTimer,
      callTimer,
      forceTimer,
      setupTimer,
      firstAudioTimer,
      firstAudioAbortTimer,
    ]) {
      if (timer) clearTimeout(timer);
    }
  };
  const resolveDone = () => {
    clearTimers();
    finishDone?.();
  };
  const end = async (outcome: string, failed = false) => {
    if (ended) return;
    ended = true;
    clearTimers();
    log('info', 'call.end', 'started', { outcome, failed });
    try {
      if (persistedCallId) await dependencies.finishCall(persistedCallId, outcome, failed);
    } catch {
      log('error', 'call.database_finalize', 'failed', { reason: 'write_failed' });
    }
    try {
      if (callSid) await dependencies.hangup(callSid);
    } catch {
      log('error', 'call.telephony_hangup', 'failed', { reason: 'hangup_failed' });
    }
    model?.close(1000, 'call ended');
    twilio.close(1000, 'call ended');
    log('info', 'call.end', 'passed', { outcome });
    resolveDone();
  };
  const resetSilence = () => {
    if (silenceTimer) clearTimeout(silenceTimer);
    silenceTimer = setTimeout(() => {
      if (ended || !ready || !model || model.readyState !== OPEN) return;
      log('warn', 'silence.nudge', 'event');
      sendJson(model, {
        realtimeInput: {
          text: 'You have gone silent. Respond to the caller: gently repeat your last question in simple Tamil, or acknowledge them, then wait.',
        },
      });
    }, dependencies.silenceNudgeMs);
  };
  const forceTimeLimit = async () => {
    log('warn', 'time_limit.force_end', 'event');
    await end('time_limit');
  };
  const dispatchTool = async (call: ModelFunctionCall) => {
    if (!call.name) {
      log('error', 'tool.dispatch', 'failed', { reason: 'missing_name' });
      return;
    }
    resetSilence();
    log('info', 'tool.dispatch', 'started', { tool: call.name });
    let response: unknown;
    try {
      if (call.name === 'end_call') {
        const outcome = String(call.args?.outcome ?? 'completed');
        const allowed = new Set([
          'completed',
          'declined',
          'abusive',
          'time_limit',
          'urgent_handed_off',
        ]);
        const finalOutcome = timeLimitReached
          ? 'time_limit'
          : allowed.has(outcome)
            ? outcome
            : 'completed';
        response = { ended: true, outcome: finalOutcome };
        await end(finalOutcome);
      } else {
        if (!context) throw new Error('Call context is unavailable.');
        const toolResult = await dependencies.handleTool(call.name, call.args ?? {}, context);
        response = toolResult;
        if (toolResult && typeof toolResult === 'object' && 'terminalOutcome' in toolResult) {
          const terminal = (toolResult as ToolResult).terminalOutcome;
          if (terminal) await end(terminal);
        }
      }
      log('info', 'tool.dispatch', 'passed', { tool: call.name });
    } catch {
      response = { error: 'tool_unavailable' };
      log('error', 'tool.dispatch', 'failed', { tool: call.name, reason: 'handler_error' });
      if (call.name === 'log_symptoms' && call.args?.consent_only === true) {
        await end('failed', true);
        return;
      }
    }
    if (!ended && model && call.id) {
      sendJson(model, {
        toolResponse: {
          functionResponses: [{ id: call.id, name: call.name, response: { result: response } }],
        },
      });
      resetSilence();
    }
  };
  const onModelMessage = (raw: unknown) => {
    let message: ModelMessage;
    try {
      message = parseMessage(raw) as ModelMessage;
    } catch {
      log('error', 'model.message', 'failed', { reason: 'invalid_json' });
      return;
    }
    if (message.error) {
      log('error', 'model.message', 'failed', { reason: 'model_error' });
      void end('failed', true);
      return;
    }
    if ('setupComplete' in message) {
      if (setupTimer) clearTimeout(setupTimer);
      ready = true;
      inboundBuffer.length = 0;
      log('info', 'model.setup_complete', 'passed', { stale_frames_discarded: true });
      sendJson(model!, {
        realtimeInput: {
          text: 'Speak first using the Tamil identity-confirmation instruction only, then wait silently.',
        },
      });
      resetSilence();
      firstAudioTimer = setTimeout(() => {
        if (!firstAudioLogged && !ended) {
          log('error', 'model.first_audio', 'failed', {
            timeout_ms: dependencies.firstAudioTimeoutMs,
            action: 'still_waiting',
          });
        }
      }, dependencies.firstAudioTimeoutMs);
      firstAudioAbortTimer = setTimeout(() => {
        if (!firstAudioLogged && !ended) {
          log('error', 'model.first_audio', 'failed', {
            timeout_ms: dependencies.firstAudioAbortMs ?? 10_000,
            action: 'call_ended',
          });
          void end('failed', true);
        }
      }, dependencies.firstAudioAbortMs ?? 10_000);
      return;
    }
    if (message.serverContent?.interrupted && streamSid) {
      log('info', 'model.interrupted', 'event');
      sendJson(twilio, { event: 'clear', streamSid });
    }
    const parts = message.serverContent?.modelTurn?.parts ?? [];
    for (const part of parts) {
      if (part.inlineData?.data) {
        const media = encodeBase64(convertModelAudio(decodeBase64(part.inlineData.data)));
        sendJson(twilio, { event: 'media', streamSid, media: { payload: media } });
        resetSilence();
        if (!firstAudioLogged) {
          firstAudioLogged = true;
          if (firstAudioTimer) clearTimeout(firstAudioTimer);
          if (firstAudioAbortTimer) clearTimeout(firstAudioAbortTimer);
          log('info', 'model.first_audio', 'passed');
        }
      }
      if (part.functionCall) void dispatchTool(part.functionCall);
    }
    for (const call of message.toolCall?.functionCalls ?? []) void dispatchTool(call);
  };
  const startSession = async (start: TwilioStart) => {
    if (started || ended) return;
    started = true;
    callSid = start.callSid;
    streamSid = start.streamSid;
    log('info', 'twilio.start', 'passed');
    if (dependencies.validateStart && !(await dependencies.validateStart(start))) {
      log('error', 'stream.signature', 'failed', { reason: 'start_parameters_mismatch' });
      await end('failed', true);
      return;
    }
    persistedCallId = start.customParameters?.callId;
    log('info', 'stream.signature', 'passed');
    if (!isValidGeminiApiKey(dependencies.apiKey)) {
      log('error', 'model.credentials', 'failed', { reason: 'invalid_key_format' });
      await end('failed', true);
      return;
    }
    log('info', 'model.credentials', 'passed');
    try {
      context = await dependencies.loadCall(start);
      await dependencies.setCallActive(context.callId, start.callSid);
      log('info', 'call.context', 'passed');
    } catch {
      log('error', 'call.context', 'failed', { reason: 'lookup_failed' });
      await end('failed', true);
      return;
    }
    log('info', 'model.socket', 'started');
    try {
      model = dependencies.connectModel(
        modelSocketUrl(dependencies.modelEndpoint, dependencies.apiKey),
      );
    } catch {
      log('error', 'model.socket', 'failed', { reason: 'connect_failed' });
      await end('failed', true);
      return;
    }
    model.addEventListener('message', (event) => onModelMessage(event.data));
    model.addEventListener('error', () => {
      log('error', 'model.socket', 'failed', { reason: 'socket_error' });
      void end('failed', true);
    });
    model.addEventListener('close', () => {
      if (!ended) {
        log('error', 'model.socket', 'failed', { reason: 'closed_early' });
        void end('failed', true);
      }
    });
    const sendSetup = () => {
      if (ended || !model || model.readyState !== OPEN) return;
      log('info', 'model.socket', 'passed');
      log('info', 'model.setup', 'started');
      sendJson(model, buildModelSetup(context!, dependencies.modelName));
      log('info', 'model.setup', 'passed');
      setupTimer = setTimeout(() => {
        if (!ready && !ended) {
          log('error', 'model.setup_complete', 'failed', {
            timeout_ms: dependencies.setupTimeoutMs,
          });
          void end('failed', true);
        }
      }, dependencies.setupTimeoutMs);
    };
    if (model.readyState === OPEN) sendSetup();
    else model.addEventListener('open', sendSetup);
    const callLimitMs = context?.callTimeLimitMs ?? dependencies.callTimeLimitMs;
    callTimer = setTimeout(() => {
      if (!ended) {
        timeLimitReached = true;
        log('warn', 'time_limit.wrap_up', 'event');
        if (ready && model?.readyState === OPEN) {
          sendJson(model, {
            realtimeInput: {
              text: 'The call time limit is reached. Thank the caller warmly and end the call now.',
            },
          });
        }
        forceTimer = setTimeout(() => {
          void forceTimeLimit();
        }, dependencies.wrapUpGraceMs);
      }
    }, callLimitMs);
  };

  twilio.addEventListener('message', (event) => {
    let message: TwilioMessage;
    try {
      message = parseMessage(event.data) as TwilioMessage;
    } catch {
      log('error', 'twilio.message', 'failed', { reason: 'invalid_json' });
      void end('failed', true);
      return;
    }
    if (message.event === 'start' && message.start) {
      void startSession({
        ...message.start,
        streamSid: message.start.streamSid ?? message.streamSid ?? '',
      });
    } else if (message.event === 'media' && message.media?.payload) {
      // Caller frames must not reset the nudge: the timer watches for the *model* going quiet.
      if (!ready || !model || model.readyState !== OPEN) {
        if (inboundBuffer.length < 30) inboundBuffer.push(message.media.payload);
        return;
      }
      const pcm = convertTwilioAudio(decodeBase64(message.media.payload));
      sendJson(model, {
        realtimeInput: { audio: { data: encodeBase64(pcm), mimeType: 'audio/pcm;rate=16000' } },
      });
    } else if (message.event === 'stop') {
      log('info', 'twilio.stop', 'event');
      if (!ended) void end('completed');
    }
  });
  twilio.addEventListener('close', () => {
    if (!ended) void end('failed', true);
    resolveDone();
  });
  twilio.addEventListener('error', () => {
    log('error', 'twilio.socket', 'failed', { reason: 'socket_error' });
    void end('failed', true);
  });
  return { done };
}
