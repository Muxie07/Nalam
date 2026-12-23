/**
 * Presents a Twilio Media Stream to the conversation engine (web-voice-core.ts) in the shape it
 * already handles for the browser, so phone calls and the browser demo share one behaviour:
 * consent, symptoms, triage, urgent flags, hospital finder, languages and Tamil records.
 *
 * Twilio -> engine                        engine -> Twilio
 *   start   -> {type:'start'}               binary 24 kHz PCM -> media (mu-law 8 kHz)
 *   media   -> 16 kHz PCM                   'interrupted'     -> clear
 *   mark    -> {type:'playback_done'}       'agent_done'      -> mark (Twilio echoes it back
 *   stop    -> {type:'end'}                                      once the audio has played)
 *                                           'closing'         -> hang up the call
 */
import { convertModelAudio, convertTwilioAudio, ModelAudioDownsampler } from './audio.ts';
import { decodeBase64, encodeBase64 } from './base64.ts';
import { logGate } from './logger.ts';
import { frameRms, NoiseGate } from './noise-gate.ts';
import type { RelaySocket, TwilioStart } from './relay-core.ts';
import {
  handleWebVoiceSocket,
  OPENING_CHECK_LIMITS,
  type WebVoiceDependencies,
  type WebVoiceLimits,
  type WebVoiceSocket,
} from './web-voice-core.ts';

const OPEN = 1;
/** 20 ms of 24 kHz PCM16: three samples become one 8 kHz mu-law byte, 160 bytes per frame. */
const FRAME_BYTES_24K = 960;
const MAX_TWILIO_MESSAGE_CHARS = 16_384;

export const PHONE_LIMITS: Partial<WebVoiceLimits> = {
  setupTimeoutMs: 10_000,
  firstAudioMs: 10_000,
  silenceNudgeMs: 12_000,
  wrapUpMs: 20_000,
  endGraceMs: 8_000,
  ...OPENING_CHECK_LIMITS,
  // A 130 s call plus this still fits in Supabase's 150 s, with time left to write the records.
  translationTimeoutMs: 12_000,
};

/**
 * Supabase allows each function about 2 s of CPU for the whole call, and a live call was killed
 * by "CPU Time exceeded" after two minutes (2026-12-02). Caller audio is therefore forwarded in
 * batches instead of one message every 20 ms. The phone now runs on Cloud Run, which has the CPU,
 * so batches are 40 ms (two frames): the model hears the caller sooner.
 */
const BATCH_FRAMES = 2;

/** Everything the engine needs for one authorised call. */
export type PhoneSession = Pick<
  WebVoiceDependencies,
  'connectAgent' | 'settings' | 'store' | 'translator' | 'hospitals'
> & {
  recipientName?: string;
  userId: string;
  maxSessionMs?: number;
};

export interface PhoneBridgeOptions {
  /** Rejects forged or stale stream requests. Runs before anything is read or connected. */
  verify(start: TwilioStart): Promise<boolean>;
  /** Loads the call and builds its session; throws if the call is not live. */
  prepare(start: TwilioStart): Promise<PhoneSession>;
  hangup(callSid: string): Promise<void>;
  limits?: Partial<WebVoiceLimits>;
  log?: WebVoiceDependencies['log'];
  /** Recorded 8 kHz mu-law opening, played as soon as the stream is verified. */
  openingClip?: Uint8Array;
  /**
   * Recorded introduction, played as soon as the caller has answered "Hello?", so there is no wait
   * while the voice model connects. `next` tells the model what to say after it.
   */
  intro?: { clip: Uint8Array; text: string; next: (recipientName?: string) => string };
  /** Passes only the caller's close voice, not the TV or street behind them. On by default. */
  noiseGate?: boolean;
  /**
   * Optional noise removal (RNNoise, see denoiser.ts), created once per call. It cleans 16 kHz
   * caller audio before the noise gate. Off unless given: too costly for Supabase Edge.
   */
  createDenoiser?: () => { clean(pcm: Uint8Array): Uint8Array; close(): void };
}

interface TwilioMessage {
  event?: string;
  streamSid?: string;
  start?: TwilioStart;
  media?: { payload?: string };
  mark?: { name?: string };
}

type Listener = (event: { data?: unknown }) => void;

function textOf(data: unknown): string {
  if (typeof data === 'string') return data;
  if (data instanceof ArrayBuffer || ArrayBuffer.isView(data))
    return new TextDecoder().decode(data as ArrayBuffer);
  throw new TypeError('WebSocket message was not text or bytes.');
}

export function handlePhoneStream(
  twilio: RelaySocket,
  options: PhoneBridgeOptions,
): { readonly done: Promise<void> } {
  const sessionId = crypto.randomUUID();
  const log: NonNullable<WebVoiceDependencies['log']> = options.log ?? logGate;
  const gate = (
    level: 'info' | 'warn' | 'error',
    name: string,
    status: 'started' | 'passed' | 'failed' | 'event',
    reason?: string,
  ) => log(level, { session_id: sessionId, gate: name, status, ...(reason ? { reason } : {}) });

  const listeners: Record<string, Listener[]> = {};
  const toEngine = (type: 'message' | 'close' | 'error', data?: unknown) => {
    for (const listener of listeners[type] ?? []) listener({ data });
  };
  const command = (message: Record<string, unknown>) =>
    toEngine('message', JSON.stringify(message));

  // One gate per call: it learns this caller's background.
  const noiseGate = options.noiseGate === false ? undefined : new NoiseGate();
  const denoiser = options.createDenoiser?.();
  let batch: Uint8Array[] = [];
  /** Caller audio heard after the opening but before the voice model is ready (about 6 s). */
  let early: Uint8Array[] = [];
  let agentReady = false;
  let greeted = false;
  /** Set while waiting for the caller's answer to "Hello?"; their words are not forwarded. */
  let awaitingHello: { until: number; speech: number; quiet: number } | undefined;
  let recipientName: string | undefined;
  let introEndsAt = 0;
  /**
   * Logs each stretch of caller speech (no audio): when it started, how long, and whether the
   * noise gate let it through. A call where the agent "did not hear" shows which side lost it.
   */
  let voiceRun: { at: number; frames: number; passed: number } | undefined;
  let quietFrames = 0;
  const noticeCallerVoice = (pcm: Uint8Array, gated: Uint8Array, muted: boolean) => {
    const loud = Date.now() >= agentPlaysUntil && frameRms(pcm) > 500;
    if (loud) {
      quietFrames = 0;
      voiceRun ??= { at: Date.now(), frames: 0, passed: 0 };
      voiceRun.frames += 1;
      if (!muted && frameRms(gated) > 500) voiceRun.passed += 1;
      return;
    }
    if (!voiceRun || ++quietFrames < 25) return;
    if (voiceRun.frames >= 5)
      log('info', {
        session_id: sessionId,
        gate: 'phone.caller_voice',
        status: 'event',
        ms: voiceRun.frames * 20,
        passed_percent: Math.round((100 * voiceRun.passed) / voiceRun.frames),
      });
    voiceRun = undefined;
  };
  const playIntro = () => {
    const intro = options.intro;
    if (!intro) return;
    introEndsAt = Date.now() + intro.clip.length / 8;
    agentPlaysUntil = introEndsAt;
    toTwilio({ event: 'media', media: { payload: encodeBase64(intro.clip) } });
    gate('info', 'phone.intro_clip', 'passed');
  };
  let introSent = false;
  /** Tells the engine, once it is running, that the introduction has been played. */
  const reportIntro = () => {
    if (!options.intro || !introEndsAt || introSent || !running) return;
    introSent = true;
    command({
      type: 'intro_played',
      text: options.intro.text,
      next: options.intro.next(recipientName),
      endsInMs: Math.max(0, introEndsAt - Date.now()),
    });
  };
  /** True while the audio belongs to the answer to "Hello?" or overlaps the introduction. */
  const hearHello = (pcm: Uint8Array): boolean => {
    if (!awaitingHello) return Date.now() < introEndsAt - 300;
    const now = Date.now();
    if (now < agentPlaysUntil - 200) return true;
    if (frameRms(pcm) > 700) {
      awaitingHello.speech += 1;
      awaitingHello.quiet = 0;
    } else if (awaitingHello.speech >= 3) awaitingHello.quiet += 1;
    // 300 ms of quiet after their words, or 1.5 s of talking: answer now.
    if (awaitingHello.quiet >= 15 || awaitingHello.speech >= 75) {
      awaitingHello = undefined;
      playIntro();
      reportIntro();
      return true;
    }
    // Nobody answered: let the engine check "இருக்கீங்களா?" as usual.
    if (now > awaitingHello.until && !awaitingHello.speech) awaitingHello = undefined;
    return Boolean(awaitingHello);
  };
  const flushBatch = () => {
    if (!batch.length) return;
    const joined = new Uint8Array(batch.reduce((n, part) => n + part.length, 0));
    let at = 0;
    for (const part of batch) {
      joined.set(part, at);
      at += part.length;
    }
    batch = [];
    if (agentReady || !greeted) toEngine('message', joined);
    else if (early.length < 60) early.push(joined);
  };
  let streamSid = '';
  let callSid = '';
  let started = false;
  let running = false;
  let hungUp = false;
  /** Model audio not yet forming a whole 20 ms frame. */
  let carry = new Uint8Array();
  /** Filters the agent's voice before it is cut to 8 kHz; it keeps state between chunks. */
  let downsampler = new ModelAudioDownsampler();
  let markCount = 0;
  /** When the agent audio sent so far will have finished playing on the phone. */
  let agentPlaysUntil = 0;
  const pendingMarks = new Set<string>();
  /**
   * Reply time on the phone line: from the caller's last loud frame to the first agent audio sent
   * back. It includes the model's end-of-speech wait, but not the phone network either side.
   */
  let callerVoiceAt = 0;
  const replyMs: number[] = [];
  let finishDone: () => void = () => undefined;
  const done = new Promise<void>((resolve) => {
    finishDone = resolve;
  });
  // Frees the noise remover's memory once the call is over, whichever way it ended.
  void done.then(() => denoiser?.close());
  if (denoiser) gate('info', 'phone.denoise', 'started');

  const toTwilio = (message: Record<string, unknown>) => {
    if (twilio.readyState === OPEN) twilio.send(JSON.stringify({ ...message, streamSid }));
  };
  const sendAudio = (pcm24k: Uint8Array) => {
    const joined = new Uint8Array(carry.length + pcm24k.length);
    joined.set(carry);
    joined.set(pcm24k, carry.length);
    const whole = joined.length - (joined.length % FRAME_BYTES_24K);
    carry = joined.slice(whole);
    if (!whole) return;
    const now = Date.now();
    if (callerVoiceAt && now >= agentPlaysUntil) {
      const gap = now - callerVoiceAt;
      // Longer gaps are silence nudges, not replies.
      if (gap < 6_000) replyMs.push(gap);
      callerVoiceAt = 0;
    }
    const mulaw = convertModelAudio(joined.subarray(0, whole), downsampler);
    // 8 kHz mu-law: 8 bytes per millisecond of playback; audio arrives faster than it plays.
    agentPlaysUntil = Math.max(Date.now(), agentPlaysUntil) + mulaw.length / 8;
    toTwilio({ event: 'media', media: { payload: encodeBase64(mulaw) } });
  };
  const flushAudio = () => {
    if (!carry.length) return;
    sendAudio(new Uint8Array(FRAME_BYTES_24K - carry.length));
  };

  const hangUp = async () => {
    if (hungUp) return;
    hungUp = true;
    try {
      if (callSid) await options.hangup(callSid);
    } catch {
      gate('error', 'phone.hangup', 'failed', 'hangup_failed');
    }
    // Closing the stream also ends <Connect>, so the call ends even if the request above failed.
    twilio.close(1000, 'call ended');
  };

  /** The engine's view of the "browser": audio and control messages for the phone. */
  const engineSocket: WebVoiceSocket = {
    get readyState() {
      return OPEN;
    },
    send(data) {
      if (typeof data !== 'string') {
        if (!hungUp) sendAudio(data);
        return;
      }
      const message = JSON.parse(data) as { type?: string };
      if (message.type === 'ready') {
        agentReady = true;
        const held = early;
        early = [];
        for (const audio of held) toEngine('message', audio);
      } else if (message.type === 'interrupted') {
        carry = new Uint8Array();
        // The next reply starts afresh, without the end of the interrupted one in the filter.
        downsampler = new ModelAudioDownsampler();
        agentPlaysUntil = 0;
        // Twilio returns cleared marks at once; they do not mean the audio was heard.
        pendingMarks.clear();
        toTwilio({ event: 'clear' });
      } else if (message.type === 'agent_done') {
        flushAudio();
        const name = `agent-done-${(markCount += 1)}`;
        pendingMarks.add(name);
        toTwilio({ event: 'mark', mark: { name } });
      } else if (message.type === 'location_request') {
        command({ type: 'location_denied' });
      } else if (message.type === 'closing') {
        void hangUp();
      }
    },
    close() {
      void hangUp();
    },
    addEventListener(type, listener) {
      (listeners[type] ??= []).push(listener);
    },
  };

  const fail = async (name: string, reason: string) => {
    gate('error', name, 'failed', reason);
    await hangUp();
    finishDone();
  };

  const start = async (details: TwilioStart) => {
    if (started) return;
    started = true;
    gate('info', 'twilio.start', 'passed');
    if (!(await options.verify(details).catch(() => false))) {
      // Not a call NALAM placed: close without touching any provider or record.
      gate('error', 'stream.signature', 'failed', 'rejected');
      hungUp = true;
      twilio.close(1008, 'unauthorized');
      finishDone();
      return;
    }
    callSid = details.callSid;
    gate('info', 'stream.signature', 'passed');
    if (options.openingClip) {
      greeted = true;
      agentPlaysUntil = Date.now() + options.openingClip.length / 8;
      toTwilio({ event: 'media', media: { payload: encodeBase64(options.openingClip) } });
      gate('info', 'phone.opening_clip', 'passed');
      if (options.intro) awaitingHello = { until: agentPlaysUntil + 2_500, speech: 0, quiet: 0 };
    }
    let session: PhoneSession;
    try {
      session = await options.prepare(details);
    } catch {
      await fail('call.context', 'lookup_failed');
      return;
    }
    if (hungUp) {
      finishDone();
      return;
    }
    gate('info', 'call.context', 'passed');
    recipientName = session.recipientName;
    running = true;
    const engine = handleWebVoiceSocket(engineSocket, {
      authenticate: async () => session.userId,
      connectAgent: session.connectAgent,
      settings: session.settings,
      store: session.store,
      translator: session.translator,
      hospitals: session.hospitals,
      provider: 'gemini',
      demo: false,
      // One call per stream: the browser's one-session-per-user rule does not apply to calls.
      activeUsers: new Set(),
      limits: {
        ...PHONE_LIMITS,
        ...(session.maxSessionMs ? { maxSessionMs: session.maxSessionMs } : {}),
        ...(options.openingClip ? { openingPlayed: 'Hello?' } : {}),
        ...options.limits,
      },
      log: options.log,
    });
    command({ type: 'start', accessToken: 'phone-stream' });
    reportIntro();
    void engine.done.then(() => finishDone());
  };

  twilio.addEventListener('message', (event) => {
    let message: TwilioMessage;
    try {
      const text = textOf(event.data);
      if (text.length > MAX_TWILIO_MESSAGE_CHARS) throw new Error('too large');
      message = JSON.parse(text) as TwilioMessage;
    } catch {
      void fail('twilio.message', 'invalid_json');
      toEngine('close');
      return;
    }
    if (message.event === 'start' && message.start) {
      streamSid = message.start.streamSid ?? message.streamSid ?? '';
      void start({ ...message.start, streamSid });
    } else if (message.event === 'media' && message.media?.payload && (running || greeted)) {
      // The engine drops audio until the model is ready, so nothing stale is replayed.
      const raw = convertTwilioAudio(decodeBase64(message.media.payload));
      const pcm = denoiser ? denoiser.clean(raw) : raw;
      const gated = noiseGate ? noiseGate.process(pcm, Date.now() < agentPlaysUntil) : pcm;
      // The model must not hear the "hello" that the recorded introduction already answers.
      const muted = hearHello(pcm);
      if (!muted && Date.now() >= agentPlaysUntil && frameRms(gated) > 500)
        callerVoiceAt = Date.now();
      noticeCallerVoice(pcm, gated, muted);
      batch.push(muted ? new Uint8Array(gated.length) : gated);
      if (batch.length >= BATCH_FRAMES) flushBatch();
    } else if (message.event === 'mark' && message.mark?.name) {
      if (pendingMarks.delete(message.mark.name)) command({ type: 'playback_done' });
    } else if (message.event === 'stop') {
      gate('info', 'twilio.stop', 'event');
      hungUp = true;
      if (running) command({ type: 'end' });
      else finishDone();
    }
  });
  const disconnected = () => {
    // The caller hung up (or we did): finish and save.
    hungUp = true;
    if (running) toEngine('close');
    else finishDone();
  };
  twilio.addEventListener('close', disconnected);
  twilio.addEventListener('error', disconnected);

  // Call statistics, once, however the call ended (Twilio "stop", a hang-up, or the agent ending
  // it; the first real call ended by the agent and logged none). No audio or words are logged.
  void done.then(() => {
    if (noiseGate?.framesIn)
      log('info', {
        session_id: sessionId,
        gate: 'phone.noise_gate',
        status: 'event',
        passed_percent: Math.round((100 * noiseGate.framesPassed) / noiseGate.framesIn),
        background_rms: Math.round(noiseGate.backgroundLevel()),
      });
    if (!replyMs.length) return;
    const sorted = [...replyMs].sort((a, b) => a - b);
    log('info', {
      session_id: sessionId,
      gate: 'phone.reply_latency',
      status: 'event',
      turns: sorted.length,
      median_ms: sorted[Math.floor(sorted.length / 2)],
      max_ms: sorted[sorted.length - 1],
    });
  });

  return { done };
}
