/**
 * Twilio Media Stream <-> Deepgram Voice Agent bridge.
 *
 * TypeScript port of `main.py` from the DeepgramVoiceAgent reference repository. The
 * structure follows the reference one-to-one:
 *
 *   main.py                      this file
 *   sts_connect()                deps.connectAgent()
 *   load_config()                deps.loadAgentConfig()
 *   twilio_receiver()            onTwilioMessage()  (inbound-track buffering, start/stop)
 *   sts_sender()                 flushAudioQueue()  (queued 3200-byte chunks -> agent)
 *   sts_receiver()               onAgentMessage()   (binary audio -> Twilio, text events)
 *   handle_barge_in()            handleBargeIn()
 *   handle_function_call_request handleFunctionCallRequest()
 *   execute_function_call()      executeFunctionCall()
 *   create_function_call_response createFunctionCallResponse()
 *
 * Audio is mu-law 8 kHz on both sides, so there is no conversion anywhere, exactly as in
 * the reference. The reference has no call lifecycle, auth or time limit; the clearly
 * marked "NALAM adaptation" hooks below add only what NALAM's existing call records and
 * stream-signature checks require.
 */
import { logGate } from './logger.ts';
import type { AgentFunction } from './deepgram-functions.ts';

const OPEN = 1;

/** 20 Twilio frames of 160 mu-law bytes (= 3200 bytes) per chunk, as in the reference. */
export const BUFFER_SIZE = 20 * 160;

export interface BridgeSocket {
  readonly readyState: number;
  binaryType?: string;
  send(data: string | Uint8Array): void;
  close(code?: number, reason?: string): void;
  addEventListener(
    type: 'message' | 'close' | 'error' | 'open',
    listener: (event: { data?: unknown }) => void,
  ): void;
}

export interface TwilioStartEvent {
  callSid?: string;
  streamSid: string;
  customParameters?: Record<string, string>;
}

export interface DeepgramRelayDependencies {
  /** sts_connect(): opens the agent socket. Throws if the API key is missing. */
  connectAgent(): BridgeSocket;
  /** load_config(): the Settings message sent first on the agent socket. */
  loadAgentConfig(): unknown;
  /** FUNCTION_MAP from the reference. */
  functionMap: Record<string, AgentFunction>;
  // ---- NALAM adaptations (not in the reference) ----
  /** Verifies the signed stream parameters before any agent session is opened. */
  validateStart?(start: TwilioStartEvent): boolean | Promise<boolean>;
  setCallActive?(callId: string, callSid: string): Promise<void>;
  finishCall?(callId: string, outcome: string, failed: boolean): Promise<void>;
  hangup?(callSid: string): Promise<void>;
  /** Hard stop so a stuck call cannot run (and bill) indefinitely. */
  callTimeLimitMs?: number;
  log?: (level: 'info' | 'warn' | 'error', fields: Parameters<typeof logGate>[1]) => void;
}

export interface BridgeHandle {
  readonly done: Promise<void>;
}

interface AgentMessage {
  type?: string;
  functions?: Array<{ id: string; name: string; arguments: string }>;
}

function parseJson(data: unknown): unknown {
  if (typeof data === 'string') return JSON.parse(data);
  throw new TypeError('Expected a text message.');
}

function toBytes(data: unknown): Uint8Array {
  if (data instanceof Uint8Array) return data;
  if (data instanceof ArrayBuffer) return new Uint8Array(data);
  if (ArrayBuffer.isView(data))
    return new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
  throw new TypeError('Unsupported binary message type.');
}

function encodeBase64(input: Uint8Array): string {
  let binary = '';
  for (let index = 0; index < input.length; index += 0x8000)
    binary += String.fromCharCode(...input.subarray(index, index + 0x8000));
  return btoa(binary);
}

function decodeBase64(encoded: string): Uint8Array {
  const binary = atob(encoded);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
  return bytes;
}

function concat(a: Uint8Array, b: Uint8Array): Uint8Array {
  const out = new Uint8Array(a.length + b.length);
  out.set(a, 0);
  out.set(b, a.length);
  return out;
}

export function createFunctionCallResponse(funcId: string, funcName: string, result: unknown) {
  return {
    type: 'FunctionCallResponse',
    id: funcId,
    name: funcName,
    content: JSON.stringify(result),
  };
}

export function executeFunctionCall(
  functionMap: Record<string, AgentFunction>,
  funcName: string,
  args: Record<string, unknown>,
): unknown {
  if (Object.hasOwn(functionMap, funcName)) return functionMap[funcName](args);
  return { error: `Unknown function: ${funcName}` };
}

export function handleTwilioBridge(
  twilio: BridgeSocket,
  dependencies: DeepgramRelayDependencies,
): BridgeHandle {
  const sessionId = crypto.randomUUID();
  const audioQueue: Uint8Array[] = [];
  let inbuffer: Uint8Array = new Uint8Array(0);
  let agent: BridgeSocket | undefined;
  let agentReady = false;
  let streamSid: string | undefined;
  let callId: string | undefined;
  let callSid: string | undefined;
  let started = false;
  let ended = false;
  let timeLimitTimer: ReturnType<typeof setTimeout> | undefined;
  let finishDone: (() => void) | undefined;
  const done = new Promise<void>((resolve) => {
    finishDone = resolve;
  });

  const log = (
    level: 'info' | 'warn' | 'error',
    gate: string,
    status: 'started' | 'passed' | 'failed' | 'event',
    extra: Record<string, unknown> = {},
  ) => (dependencies.log ?? logGate)(level, { session_id: sessionId, gate, status, ...extra });

  const safeSend = (socket: BridgeSocket | undefined, data: string | Uint8Array) => {
    if (!socket || socket.readyState !== OPEN) return;
    socket.send(data);
  };

  /** Equivalent of the reference closing both sockets once any of its three tasks ends. */
  const end = async (outcome: string, options: { failed?: boolean; hangup?: boolean } = {}) => {
    if (ended) return;
    ended = true;
    if (timeLimitTimer) clearTimeout(timeLimitTimer);
    log('info', 'bridge.end', 'started', { outcome, failed: options.failed ?? false });
    try {
      if (callId && dependencies.finishCall)
        await dependencies.finishCall(callId, outcome, options.failed ?? false);
    } catch {
      log('error', 'call.database_finalize', 'failed', { reason: 'write_failed' });
    }
    try {
      if (options.hangup !== false && callSid && dependencies.hangup)
        await dependencies.hangup(callSid);
    } catch {
      log('error', 'call.telephony_hangup', 'failed', { reason: 'hangup_failed' });
    }
    agent?.close(1000, 'call ended');
    twilio.close(1000, 'call ended');
    log('info', 'bridge.end', 'passed', { outcome });
    finishDone?.();
  };

  // ---- sts_sender: queued caller audio goes to the agent socket ----
  const flushAudioQueue = () => {
    if (!agent || !agentReady) return;
    while (audioQueue.length > 0) {
      const chunk = audioQueue.shift();
      if (chunk) safeSend(agent, chunk);
    }
  };

  // ---- handle_barge_in ----
  const handleBargeIn = (decoded: AgentMessage) => {
    if (decoded.type === 'UserStartedSpeaking' && streamSid) {
      log('info', 'agent.barge_in', 'event');
      safeSend(twilio, JSON.stringify({ event: 'clear', streamSid }));
    }
  };

  // ---- handle_function_call_request ----
  const handleFunctionCallRequest = (decoded: AgentMessage) => {
    let funcId: string | undefined;
    let funcName: string | undefined;
    try {
      for (const functionCall of decoded.functions ?? []) {
        funcName = functionCall.name;
        funcId = functionCall.id;
        const args = JSON.parse(functionCall.arguments) as Record<string, unknown>;
        log('info', 'function.call', 'started', { function: funcName });
        const result = executeFunctionCall(dependencies.functionMap, funcName, args);
        safeSend(agent, JSON.stringify(createFunctionCallResponse(funcId, funcName, result)));
        log('info', 'function.call', 'passed', { function: funcName });
      }
    } catch (error) {
      log('error', 'function.call', 'failed', { function: funcName ?? 'unknown' });
      const message = error instanceof Error ? error.message : String(error);
      safeSend(
        agent,
        JSON.stringify(
          createFunctionCallResponse(funcId ?? 'unknown', funcName ?? 'unknown', {
            error: `Function call failed with: ${message}`,
          }),
        ),
      );
    }
  };

  // ---- sts_receiver ----
  const onAgentMessage = (data: unknown) => {
    if (typeof data === 'string') {
      let decoded: AgentMessage;
      try {
        decoded = parseJson(data) as AgentMessage;
      } catch {
        log('error', 'agent.message', 'failed', { reason: 'invalid_json' });
        return;
      }
      // The reference prints the full message; only the type is logged here so that
      // conversation text is not written to platform logs.
      log('info', 'agent.message', 'event', { type: decoded.type ?? 'unknown' });
      handleBargeIn(decoded);
      if (decoded.type === 'FunctionCallRequest') handleFunctionCallRequest(decoded);
      return;
    }
    // Binary frames are raw mu-law 8 kHz audio, forwarded unchanged.
    const rawMulaw = toBytes(data);
    safeSend(
      twilio,
      JSON.stringify({
        event: 'media',
        streamSid,
        media: { payload: encodeBase64(rawMulaw) },
      }),
    );
  };

  const connectAgentSocket = () => {
    try {
      agent = dependencies.connectAgent();
    } catch (error) {
      log('error', 'agent.socket', 'failed', {
        reason: error instanceof Error ? error.message : 'connect_failed',
      });
      void end('failed', { failed: true });
      return;
    }
    agent.binaryType = 'arraybuffer';
    agent.addEventListener('message', (event) => {
      try {
        onAgentMessage(event.data);
      } catch {
        log('error', 'agent.message', 'failed', { reason: 'handler_error' });
      }
    });
    agent.addEventListener('error', () => {
      log('error', 'agent.socket', 'failed', { reason: 'socket_error' });
      void end('failed', { failed: true });
    });
    agent.addEventListener('close', () => {
      if (!ended) {
        log('warn', 'agent.socket', 'event', { reason: 'closed' });
        void end('completed');
      }
    });
    const onOpen = () => {
      log('info', 'agent.socket', 'passed');
      // The reference sends the Settings message immediately after connecting.
      safeSend(agent, JSON.stringify(dependencies.loadAgentConfig()));
      log('info', 'agent.settings', 'event', { sent: true });
      agentReady = true;
      flushAudioQueue();
    };
    if (agent.readyState === OPEN) onOpen();
    else agent.addEventListener('open', onOpen);
  };

  const startSession = async (start: TwilioStartEvent) => {
    if (started || ended) return;
    started = true;
    streamSid = start.streamSid;
    callSid = start.callSid;
    log('info', 'twilio.start', 'passed');
    // NALAM adaptation: verify the signed parameters before spending on an agent session.
    if (dependencies.validateStart && !(await dependencies.validateStart(start))) {
      log('error', 'stream.signature', 'failed', { reason: 'start_parameters_mismatch' });
      await end('failed', { failed: true });
      return;
    }
    callId = start.customParameters?.callId;
    if (callId && callSid && dependencies.setCallActive) {
      try {
        await dependencies.setCallActive(callId, callSid);
      } catch {
        log('error', 'call.context', 'failed', { reason: 'lookup_failed' });
        await end('failed', { failed: true });
        return;
      }
    }
    if (dependencies.callTimeLimitMs) {
      timeLimitTimer = setTimeout(() => {
        log('warn', 'time_limit.force_end', 'event');
        void end('time_limit');
      }, dependencies.callTimeLimitMs);
    }
    connectAgentSocket();
  };

  // ---- twilio_receiver ----
  twilio.addEventListener('message', (event) => {
    try {
      const data = parseJson(event.data) as {
        event: string;
        start?: TwilioStartEvent;
        media?: { payload: string; track: string };
      };
      if (data.event === 'start') {
        if (!data.start) throw new TypeError('start event without start payload');
        void startSession(data.start);
      } else if (data.event === 'connected') {
        return;
      } else if (data.event === 'media') {
        const media = data.media;
        if (!media) throw new TypeError('media event without media payload');
        if (media.track === 'inbound') inbuffer = concat(inbuffer, decodeBase64(media.payload));
      } else if (data.event === 'stop') {
        log('info', 'twilio.stop', 'event');
        void end('completed', { hangup: false });
        return;
      }
      while (inbuffer.length >= BUFFER_SIZE) {
        audioQueue.push(inbuffer.slice(0, BUFFER_SIZE));
        inbuffer = inbuffer.slice(BUFFER_SIZE);
      }
      flushAudioQueue();
    } catch {
      // The reference breaks out of the receive loop on any error, which closes everything.
      log('error', 'twilio.message', 'failed', { reason: 'invalid_event' });
      void end('failed', { failed: true });
    }
  });
  twilio.addEventListener('close', () => {
    if (!ended) void end('completed', { hangup: false });
  });
  twilio.addEventListener('error', () => {
    log('error', 'twilio.socket', 'failed', { reason: 'socket_error' });
    void end('failed', { failed: true });
  });

  return { done };
}
