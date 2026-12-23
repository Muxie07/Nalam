/**
 * Relay between a signed-in browser and the Deepgram Voice Agent. Platform neutral: the
 * local Node server and the Edge Function both host it. Nothing here touches Twilio.
 *
 * Browser -> relay: JSON `start` {accessToken}, binary PCM16 16 kHz audio, JSON `mute`,
 *                   `playback_done`, `end`.
 * Relay -> browser: JSON `ready`, `state`, `transcript`, `interrupted`, `agent_done`,
 *                   `consent`, `urgent`, `result`, `error`, `ended`; binary PCM16 24 kHz audio.
 */
import {
  findFacilityTool,
  flagUrgentTool,
  getAdvisoryTool,
  type HealthCallContext,
  logSymptomsTool,
  type SymptomPayload,
  type SymptomReportRecord,
} from './health-tools.ts';
import { type AreaMatch, exactAreasIn, matchArea } from './area-match.ts';
import { type FinderDependencies, findNearbyGovernmentHospitals } from './hospital-finder.ts';
import { logGate } from './logger.ts';
import {
  type ConversationLine,
  scriptLanguage,
  type TamilTranslation,
  type TranscriptTranslator,
} from './transcript-translator.ts';
import type { WebVoiceStore } from './web-voice-store.ts';
import { assessSurvey } from './web-voice-triage.ts';

const OPEN = 1;
/** How long to wait for the agent's own goodbye before answering end_call. */
const END_CALL_SPEECH_WAIT_MS = 1_500;
/** Caller turns in a row in another language before the agent switches to it. */
const ENGLISH_TURNS_TO_SWITCH = 2;
const LANGUAGE_NAMES: Record<string, string> = {
  hi: 'Hindi',
  te: 'Telugu',
  kn: 'Kannada',
  ml: 'Malayalam',
};
const switchTo = (name: string) =>
  `Language update: the caller is speaking ${name}. From your next reply, speak only natural, everyday spoken ${name} (with common English words, the way people really talk) for the whole rest of the conversation, until the caller changes language. Translate the Tamil example lines; all other rules are unchanged.`;
const SWITCH_TO_ENGLISH =
  'Language update: the caller is speaking English. From your next reply, speak only simple, friendly Indian English (no Tamil words) until the caller speaks Tamil again. All other rules are unchanged.';
const SWITCH_TO_TANGLISH =
  'Language update: the caller is speaking Tamil again. Go back to the Tanglish style. All other rules are unchanged.';
/** 24 kHz PCM16 speech: 48 bytes per millisecond of playback. */
const OUTPUT_BYTES_PER_MS = 48;
const MAX_AUDIO_FRAME_BYTES = 8_192;
/** 16 kHz PCM16 from the caller: 32 bytes per millisecond. */
const INPUT_BYTES_PER_MS = 32;
/** Root-mean-square level above which caller audio counts as speech, not line noise. */
const CALLER_SPEECH_RMS = 800;
/** This much continuous speech-level audio means the caller is talking. */
const CALLER_SPEECH_MIN_MS = 150;
/** After noticing speech, ignore further sound for this long (one hold per utterance). */
const CALLER_SPEECH_HOLD_MS = 1_000;

function isSpeechLevel(audio: Uint8Array): boolean {
  const samples = Math.floor(audio.length / 2);
  if (!samples) return false;
  const view = new DataView(audio.buffer, audio.byteOffset, samples * 2);
  let sum = 0;
  for (let i = 0; i < samples; i += 1) sum += view.getInt16(i * 2, true) ** 2;
  return Math.sqrt(sum / samples) > CALLER_SPEECH_RMS;
}
const MAX_CONTROL_MESSAGE_CHARS = 8_192;
const SILENCE_NUDGE =
  '(The line has been quiet. Gently repeat or rephrase your last question once, in the language the person is using, then wait.)';
const WRAP_UP_NUDGE =
  '(The call time limit is almost reached. If the person agreed to the note and you have not saved their answers yet, call log_symptoms FIRST with everything they said so far. Then in one short sentence thank them warmly, say goodbye, and call end_call with outcome "time_limit" now.)';
const OPENING_NUDGES = [
  '(No answer yet. Say only "Hello, இருக்கீங்களா?" and wait.)',
  '(Still no answer. Say only "Hello, கேக்குதுங்களா?" and wait.)',
];

/**
 * A real call starts with "Hello?". If nobody answers, ask twice whether anyone is there, then
 * hang up. Each wait counts from when the agent's last words finish playing.
 */
export const OPENING_CHECK_LIMITS = {
  openingWaitsMs: [3_000, 2_000, 2_000],
  /** After a sound from the caller with no words, check again this long later (noise). */
  openingNoiseRetryMs: 5_000,
} as const;

/** How long the browser has to return a location after the caller agreed to share it. */
const GPS_WAIT_MS = 20_000;
/** Reminders per call to save the fever days: one after the early save, one if it was missed. */
const MAX_DAYS_REMINDERS = 2;

type GpsReply = { lat: number; lng: number } | null;

export interface WebVoiceSocket {
  readonly readyState: number;
  binaryType?: string;
  send(data: string | Uint8Array): void;
  close(code?: number, reason?: string): void;
  addEventListener(
    type: 'message' | 'close' | 'error' | 'open',
    listener: (event: { data?: unknown }) => void,
  ): void;
}

export interface WebVoiceLimits {
  startTimeoutMs: number;
  setupTimeoutMs: number;
  maxSessionMs: number;
  keepAliveMs: number;
  /** Longest wait for the goodbye to finish playing after the agent ends the session. */
  endGraceMs: number;
  /** If no more audio arrives this long after `end_call`, the goodbye was already sent. */
  endQuietMs: number;
  /** Phone calls: ask the agent to speak again after this much silence. Off when unset. */
  silenceNudgeMs?: number;
  /** Phone calls: ask the agent to close this long before the time limit. Off when unset. */
  wrapUpMs?: number;
  /** Phone calls: end if no agent audio this long after setup, never leaving silence. */
  firstAudioMs?: number;
  /**
   * Until the caller first speaks: wait this long after the agent's opening, ask "இருக்கீங்களா?",
   * wait the second value, ask "கேக்குதுங்களா?", wait the third, then hang up. Off when unset.
   */
  openingWaitsMs?: readonly number[];
  /** A sound without words (noise) restarts the current wait with this delay. */
  openingNoiseRetryMs?: number;
  /** The phone already played this recorded opening, so the agent does not speak first. */
  openingPlayed?: string;
  /** Longest wait for the Tamil translation after the call; then the originals are saved. */
  translationTimeoutMs?: number;
}

export const DEFAULT_LIMITS: WebVoiceLimits = {
  startTimeoutMs: 10_000,
  setupTimeoutMs: 15_000,
  maxSessionMs: 240_000,
  keepAliveMs: 8_000,
  endGraceMs: 15_000,
  endQuietMs: 4_000,
};

export interface WebVoiceDependencies {
  /** Resolves the signed-in user id or throws. Runs before any Deepgram session. */
  authenticate(accessToken: string): Promise<string>;
  connectAgent(): WebVoiceSocket;
  settings(): unknown;
  store: WebVoiceStore;
  /** Translates turns into Tamil before they are stored; without it turns are stored as spoken. */
  translator?: TranscriptTranslator;
  /** False for real calls, where an urgent flag does reach the health team's queue. */
  demo?: boolean;
  /** Voice provider name shown to the user ("gemini" or "deepgram"). */
  provider?: string;
  /** Verified government facility search; without it the tool reports it is unavailable. */
  hospitals?: FinderDependencies;
  /** Users with a running session; shared by all connections of one host process. */
  activeUsers: Set<string>;
  limits?: Partial<WebVoiceLimits>;
  log?: (level: 'info' | 'warn' | 'error', fields: Parameters<typeof logGate>[1]) => void;
}

/** Verifies a Supabase access token with Supabase Auth (existing NALAM check). */
export function createSupabaseAuthenticator(supabaseUrl: string, apiKey: string) {
  return async (accessToken: string): Promise<string> => {
    if (!supabaseUrl || !apiKey) throw new Error('auth_not_configured');
    // The project key on its own is not a user session.
    if (accessToken === apiKey) throw new Error('project_key_is_not_a_session');
    let response: Response;
    try {
      response = await fetch(`${supabaseUrl.replace(/\/$/, '')}/auth/v1/user`, {
        headers: { apikey: apiKey, Authorization: `Bearer ${accessToken}` },
        signal: AbortSignal.timeout(10_000),
      });
    } catch (error) {
      throw new Error(`auth_unreachable: ${error instanceof Error ? error.name : 'error'}`);
    }
    if (!response.ok) {
      // Supabase's error code (e.g. bad_jwt, session_not_found) says why; it holds no secrets.
      const body = (await response.json().catch(() => ({}))) as {
        error_code?: string;
        msg?: string;
      };
      throw new Error(`auth_rejected_${response.status}: ${body.error_code ?? body.msg ?? ''}`);
    }
    const user = (await response.json()) as { id?: unknown };
    if (typeof user.id !== 'string') throw new Error('auth_no_user');
    return user.id;
  };
}

interface AgentMessage {
  type?: string;
  role?: string;
  content?: string;
  code?: string;
  functions?: Array<{ id?: string; name?: string; arguments?: string; client_side?: boolean }>;
}

/** Symptoms that make a report a red flag when the model does not say so itself. */
const RED_FLAG_SYMPTOMS = new Set(['breathlessness', 'bleeding', 'unusual_sleepiness']);

/**
 * The tool schema requires only consent_given, but the shared validation also needs
 * anyone_with_fever and red_flag. Models often omit them (seen live with gpt-4.1 and Gemini), and
 * the whole report was then rejected and not saved. Missing flags are derived from what the
 * caller reported; values the model sent are kept.
 */
/** Household details the agent noted earlier in the call; a report missing them reuses them. */
/** A head count in the caller's words: "நாலு பேர்", "3 people", "நான் மட்டும்", "alone". */
const HEADCOUNT =
  /(\d+|ஒரு|ஒருத்தர்|ரெண்டு|இரண்டு|மூணு|மூன்று|நாலு|நான்கு|அஞ்சு|ஐந்து|ஆறு|ஏழு|எட்டு|ஒம்பது|பத்து|one|two|three|four|five|six|seven|eight|nine|ten)\s*(பேர்|பேரு|people|members|persons)|தனியா|நான் மட்டும்|alone/i;

export const HOUSEHOLD_FIELDS = ['area', 'pincode', 'household_size', 'members'] as const;

function isMissing(value: unknown): boolean {
  return (
    value === undefined || value === null || value === '' || (Array.isArray(value) && !value.length)
  );
}

/** What the agent should say after check_area, in one line. */
export function areaAdvice(match: AreaMatch): string {
  if (match.status === 'found') return `Use "${match.area}" from now on.`;
  if (match.status === 'corrected' && !match.confirm)
    return `They meant ${match.area} (${match.area_ta ?? match.area}), next to ${match.near}. Use "${match.area}" from now on; do not mention the mishearing.`;
  if (match.status === 'corrected')
    return `Most likely ${match.area}. Ask once, short: "${match.area_ta ?? match.area}-ஆ?" If yes, use it. If no, ask for a nearby landmark and call check_area again with it as nearby.`;
  if (match.status === 'choose')
    return `Could be ${match.options?.join(' or ')}. Ask which one, short.`;
  return 'Not in the Chennai area list. Keep what they said; ask once for a nearby landmark or main road, then go on.';
}

export function withHousehold(
  args: Record<string, unknown>,
  household: Record<string, unknown>,
): Record<string, unknown> {
  if (args.consent_only === true) return args;
  const merged = { ...args };
  for (const field of HOUSEHOLD_FIELDS)
    if (isMissing(merged[field]) && !isMissing(household[field])) merged[field] = household[field];
  return merged;
}

const TAMIL_NUMBERS: Record<string, number> = {
  ஒரு: 1,
  ஒன்னு: 1,
  ஒன்று: 1,
  ரெண்டு: 2,
  இரண்டு: 2,
  மூணு: 3,
  மூன்று: 3,
  நாலு: 4,
  நான்கு: 4,
  அஞ்சு: 5,
  ஐந்து: 5,
  ஆறு: 6,
  ஏழு: 7,
  எட்டு: 8,
  ஒன்பது: 9,
  பத்து: 10,
};
const ENGLISH_NUMBERS: Record<string, number> = {
  one: 1,
  two: 2,
  three: 3,
  four: 4,
  five: 5,
  six: 6,
  seven: 7,
  eight: 8,
  nine: 9,
  ten: 10,
};

/**
 * The number of fever days in the caller's answer, for Tamil and English answers such as
 * "ரெண்டு நாளா", "ஒரு வாரமா", "since yesterday" or "4 days". Undefined when no count is clear.
 */
export function parseFeverDays(text: string): number | undefined {
  const words = { ...TAMIL_NUMBERS, ...ENGLISH_NUMBERS };
  const count = (word: string) => (/^\d+$/.test(word) ? Number(word) : words[word.toLowerCase()]);
  const number = `(\\d+|${Object.keys(words).join('|')})`;
  const days = new RegExp(`${number}\\s*(நாள|நாட்கள|days?\\b)`, 'i').exec(text);
  if (days) return count(days[1]);
  const weeks = new RegExp(`${number}\\s*(வாரம|வாரமா|weeks?\\b)`, 'i').exec(text);
  if (weeks) return count(weeks[1]) * 7;
  if (/நேத்து|நேற்று|yesterday/i.test(text)) return 1;
  return undefined;
}

export function withDerivedFlags(args: Record<string, unknown>): SymptomPayload {
  if (args.consent_only === true) return args as SymptomPayload;
  const people = Array.isArray(args.affected_people)
    ? (args.affected_people as Array<Record<string, unknown> | null>)
    : [];
  const symptoms = people.flatMap((person) =>
    Array.isArray(person?.symptoms) ? (person.symptoms as unknown[]) : [],
  );
  const hasFever =
    symptoms.includes('fever') ||
    people.some((person) => typeof person?.fever_days === 'number' && person.fever_days > 0);
  return {
    ...args,
    anyone_with_fever:
      typeof args.anyone_with_fever === 'boolean' ? args.anyone_with_fever : hasFever,
    red_flag:
      typeof args.red_flag === 'boolean'
        ? args.red_flag
        : symptoms.some((symptom) => RED_FLAG_SYMPTOMS.has(String(symptom))),
  } as SymptomPayload;
}

function toBytes(data: unknown): Uint8Array | null {
  if (data instanceof Uint8Array) return data;
  if (data instanceof ArrayBuffer) return new Uint8Array(data);
  return null;
}

export function handleWebVoiceSocket(
  browser: WebVoiceSocket,
  dependencies: WebVoiceDependencies,
): { readonly done: Promise<void> } {
  const limits = { ...DEFAULT_LIMITS, ...dependencies.limits };
  const logSessionId = crypto.randomUUID();
  const timers = new Set<ReturnType<typeof setTimeout>>();
  let keepAliveTimer: ReturnType<typeof setInterval> | undefined;
  let agent: WebVoiceSocket | undefined;
  let call: HealthCallContext | undefined;
  let ownedUser: string | undefined;
  let started = false;
  let ready = false;
  let muted = false;
  let ended = false;
  let pendingEnd: string | undefined;
  let goodbyeSent = false;
  let endQuietTimer: ReturnType<typeof setTimeout> | undefined;
  /** When the audio sent so far will have finished playing. It arrives faster than it plays. */
  let playbackEndsAt = 0;
  let urgentShown = false;
  /** Whether the agent has said anything since the caller last spoke. */
  let agentSpokeThisTurn = false;
  let onAgentSpeech: (() => void) | undefined;
  /** Language the agent was last told to speak ("ta" = the default Tanglish). */
  let speaking = 'ta';
  let otherLanguage = '';
  let otherTurns = 0;
  /** The conversation so far; stored (in Tamil) once it has ended. */
  const conversation: ConversationLine[] = [];
  const everythingCallerSaid = () =>
    conversation
      .filter((turn) => turn.role === 'user')
      .map((turn) => turn.text)
      .join(' ');
  /**
   * The area to save: the model's place name only when it is the place check_area settled, or
   * one the caller said themselves; else the checked place; else nothing.
   */
  const verifiedArea = (proposed: string): string | undefined => {
    const said = everythingCallerSaid();
    const match = matchArea(proposed, said);
    const named =
      match.status === 'found' || (match.status === 'corrected' && !match.confirm)
        ? match.area
        : undefined;
    const spoken = new Set(exactAreasIn(said).map((row) => row[0]));
    const parts = (area: string) => area.split(',').map((part) => part.trim());
    if (named && (named === checkedArea || parts(named).some((part) => spoken.has(part))))
      return named;
    return checkedArea;
  };
  /** Set when the caller agreed to the note during this call; nothing is stored without it. */
  let noteAgreed = false;
  /** Area, pincode, household size and members, kept for every later symptom report. */
  let household: Record<string, unknown> = {};
  /** The place check_area settled with the caller; the only area saved besides one they said. */
  let checkedArea: string | undefined;
  /** The last symptom report saved in this call, and whether the agent just asked for fever days. */
  let lastReport: SymptomReportRecord | undefined;
  let askedDays = false;
  /** The caller has spoken since the agent last spoke. */
  let callerSpokeLast = false;
  /**
   * Whether the caller has said a day count. Only Tamil and English are parsed; for callers in
   * other scripts the model's count is trusted.
   */
  const callerSaidDays = () =>
    conversation.some(
      (turn) =>
        turn.role === 'user' &&
        (parseFeverDays(turn.text) !== undefined || /[^\s\p{P}\p{N}஀-௿A-Za-z]/u.test(turn.text)),
    );
  // Same rule for how many live at home: a test call saved household_size 1 that nobody said
  // (2026-12-10). Kept only when the caller gave a head count; other scripts are trusted.
  const callerSaidHeadcount = () =>
    conversation.some(
      (turn) =>
        turn.role === 'user' &&
        (HEADCOUNT.test(turn.text) || /[^\s\p{P}\p{N}\u0B80-\u0BFFA-Za-z]/u.test(turn.text)),
    );
  /** How often the model was reminded to save the fever days (see MAX_DAYS_REMINDERS). */
  let daysReminders = 0;
  let audioSinceKeepAlive = false;
  let silenceTimer: ReturnType<typeof setTimeout> | undefined;
  let firstAudioTimer: ReturnType<typeof setTimeout> | undefined;
  let heardAgent = false;
  /** How many "anyone there?" checks were said; undefined once the caller has spoken. */
  let openingStep: number | undefined = limits.openingWaitsMs?.length ? 0 : undefined;
  let openingTimer: ReturnType<typeof setTimeout> | undefined;
  /** Resolves a pending GPS request; the position is used once and never stored. */
  let onGps: ((reply: GpsReply) => void) | undefined;
  let state = '';
  // Tool calls and transcript writes run one at a time, so consent is recorded before
  // anything that depends on it.
  let work: Promise<void> = Promise.resolve();
  let finishDone: () => void = () => undefined;
  const done = new Promise<void>((resolve) => {
    finishDone = resolve;
  });

  const log = (
    level: 'info' | 'warn' | 'error',
    gate: string,
    status: 'started' | 'passed' | 'failed' | 'event',
    extra: Record<string, unknown> = {},
  ) => (dependencies.log ?? logGate)(level, { session_id: logSessionId, gate, status, ...extra });

  const toBrowser = (message: Record<string, unknown>) => {
    if (browser.readyState === OPEN) browser.send(JSON.stringify(message));
  };
  const toAgent = (message: Record<string, unknown>) => {
    if (agent?.readyState === OPEN) agent.send(JSON.stringify(message));
  };
  const setState = (next: 'connecting' | 'listening' | 'thinking' | 'speaking') => {
    if (state === next) return;
    state = next;
    toBrowser({ type: 'state', state: next });
  };
  const after = (ms: number, action: () => void) => {
    const timer = setTimeout(action, ms);
    timers.add(timer);
    return timer;
  };

  /** Restarts the silence clock; it counts from when the audio already sent has played. */
  const armSilence = () => {
    if (!limits.silenceNudgeMs || !ready || ended) return;
    if (silenceTimer) clearTimeout(silenceTimer);
    const stillPlaying = Math.max(0, playbackEndsAt - Date.now());
    silenceTimer = after(stillPlaying + limits.silenceNudgeMs, () => {
      if (ended || pendingEnd) return;
      log('warn', 'web_voice.silence_nudge', 'event');
      toAgent({ type: 'Nudge', text: SILENCE_NUDGE });
    });
  };

  /** Waits, after the agent's words finish playing, for the caller's first reply. */
  const armOpening = (delayMs?: number) => {
    const waits = limits.openingWaitsMs;
    if (openingStep === undefined || !waits || ended || pendingEnd) return;
    if (openingTimer) clearTimeout(openingTimer);
    const stillPlaying = Math.max(0, playbackEndsAt - Date.now());
    openingTimer = after(stillPlaying + (delayMs ?? waits[openingStep]), () => {
      if (openingStep === undefined || ended || pendingEnd) return;
      if (openingStep >= OPENING_NUDGES.length) {
        log('warn', 'web_voice.no_answer', 'event');
        void end('no_answer');
        return;
      }
      log('info', 'web_voice.opening_check', 'event', { step: openingStep + 1 });
      toAgent({ type: 'Nudge', text: OPENING_NUDGES[openingStep] });
      openingStep += 1;
      // If the agent stays silent, still move on after the usual wait plus speaking time.
      armOpening((waits[openingStep] ?? 2_000) + 3_000);
    });
  };
  /**
   * The voice service does not always say when the caller starts talking, so the opening check
   * also listens to the caller's audio: a short stretch of speech-level sound holds the next
   * "anyone there?" while the agent is silent (it never counts the agent's own echo).
   */
  let loudMs = 0;
  const noticeCallerSound = (audio: Uint8Array) => {
    if (openingStep === undefined || Date.now() < playbackEndsAt) return;
    loudMs = isSpeechLevel(audio) ? loudMs + audio.length / INPUT_BYTES_PER_MS : 0;
    if (loudMs < CALLER_SPEECH_MIN_MS) return;
    loudMs = -CALLER_SPEECH_HOLD_MS;
    armOpening(limits.openingNoiseRetryMs ?? 5_000);
  };
  const callerAnswered = () => {
    if (openingStep === undefined) return;
    openingStep = undefined;
    if (openingTimer) clearTimeout(openingTimer);
  };

  let introPlayed: { text?: string; next?: string; endsInMs?: number } | undefined;
  /** Runs once, when both the recorded introduction has played and the model is ready. */
  const continueFromIntro = () => {
    if (!introPlayed?.next || !ready || ended) return;
    const { text, next, endsInMs } = introPlayed;
    introPlayed = undefined;
    callerAnswered();
    if (text) conversation.push({ role: 'assistant', text });
    playbackEndsAt = Math.max(playbackEndsAt, Date.now() + (endsInMs ?? 0));
    toAgent({ type: 'Nudge', text: next });
  };

  const showUrgent = (reason: string) => {
    urgentShown = true;
    toBrowser({ type: 'urgent', reason });
    toBrowser({ type: 'result', level: 'urgent', reasons: ['danger sign reported'] });
  };

  const end = async (reason: string, error?: { code: string; message: string }) => {
    if (ended) return;
    ended = true;
    for (const timer of timers) clearTimeout(timer);
    if (keepAliveTimer) clearInterval(keepAliveTimer);
    agent?.close(1000, 'session ended');
    if (error) toBrowser({ type: 'error', ...error });
    // The conversation is over now; saving below can take a while (a phone hangs up here).
    toBrowser({ type: 'closing', reason });
    // Release a pending end_call or GPS wait: their timers were cleared above.
    onAgentSpeech?.();
    onGps?.(null);
    await work.catch(() => undefined);
    await storeConversation();
    if (call) {
      try {
        await dependencies.store.finishSession(call.id, call.userId, {
          endReason: reason,
          consentStatus: call.consentStatus,
        });
      } catch {
        log('error', 'web_voice.finalize', 'failed', { reason: 'write_failed' });
      }
    }
    if (ownedUser) dependencies.activeUsers.delete(ownedUser);
    toBrowser({ type: 'ended', reason });
    browser.close(1000, reason.slice(0, 100));
    log('info', 'web_voice.end', 'passed', { reason });
    finishDone();
  };
  const fail = (code: string, message: string) => {
    log('error', 'web_voice.session', 'failed', { reason: code });
    void end(code, { code, message });
  };

  const runTool = async (name: string, args: Record<string, unknown>): Promise<unknown> => {
    if (!call) throw new Error('No session.');
    const health = dependencies.store.health;
    if (name === 'get_advisory') {
      // A browser session has no contact record. The only area used is the district the caller
      // states, looked up by exact name; none is guessed.
      const stated = typeof args.district === 'string' ? args.district.trim().slice(0, 60) : '';
      const district = stated ? stated.charAt(0).toUpperCase() + stated.slice(1) : undefined;
      return await getAdvisoryTool(health, { ...call, district }, {});
    }
    // A browser session has no contact area, so this reports found=false.
    if (name === 'find_facility') return await findFacilityTool(health, call, {});
    if (name === 'find_nearby_government_hospitals') {
      // After a danger sign no hospital is named: a wrong or far one can cost a life, and 108
      // knows where to take the patient (user decision, 2026-12-10).
      if (urgentShown)
        return {
          status: 'emergency_no_search',
          message:
            'Danger sign: do not name any hospital. Say only: go to the nearest hospital you know right now, or call one-zero-eight; they will take the patient to the right hospital.',
        };
      if (!dependencies.hospitals)
        return { status: 'unavailable', message: 'Facility search is not configured.' };
      let gps: GpsReply = null;
      if (args.use_gps === true) {
        // The caller agreed in the conversation; the browser asks for its own permission too.
        gps = await new Promise<GpsReply>((resolve) => {
          onGps = resolve;
          toBrowser({ type: 'location_request' });
          after(GPS_WAIT_MS, () => resolve(null));
        });
        onGps = undefined;
        if (!gps)
          return {
            status: 'gps_not_shared',
            message:
              'The location was not shared. Ask for their area or a nearby landmark instead.',
          };
      }
      const result = await findNearbyGovernmentHospitals(
        dependencies.hospitals,
        args,
        gps ?? undefined,
      );
      if (result.status === 'ok' && 'results' in result)
        toBrowser({ type: 'facilities', origin: result.origin, results: result.results });
      return result;
    }
    if (name === 'check_area') {
      // Stores nothing: a lookup in the public Chennai place list. Everything the caller said so
      // far counts as a "nearby" hint, so "near Nungambakkam" settles a misheard Choolaimedu.
      const nearby = `${args.nearby ?? ''} ${everythingCallerSaid()}`;
      const fromModel = matchArea(String(args.heard ?? ''), nearby);
      // The model sometimes shortens the place ("Avadi" for "ஆவடி JB Estate"). The caller's own
      // last words win when they hold the same place and more (2026-12-10 test call).
      const lastSaid = [...conversation].reverse().find((turn) => turn.role === 'user')?.text;
      const fromCaller = lastSaid ? matchArea(lastSaid, nearby) : undefined;
      const match =
        fromCaller?.status === 'found' &&
        fromModel.area &&
        fromCaller.area?.includes(fromModel.area.split(',')[0])
          ? fromCaller
          : fromModel;
      log('info', 'web_voice.area', match.status === 'not_found' ? 'failed' : 'passed', {
        reason: match.status,
      });
      if (match.area && (match.status === 'found' || !match.confirm)) checkedArea = match.area;
      return { ...match, next: areaAdvice(match) };
    }
    if (name === 'note_household') {
      if (call.consentStatus !== 'given')
        throw new Error('Household details need a yes to the note question first.');
      if (typeof args.area === 'string' && args.area.trim()) {
        const area = verifiedArea(args.area);
        if (area) args = { ...args, area };
        else {
          // A place nobody said or confirmed must not reach the map (a live call put a dot in
          // Ambattur, 2026-12-13). The area is left out rather than guessed.
          const { area: _unverified, ...rest } = args;
          args = rest;
          log('warn', 'web_voice.area', 'failed', { reason: 'not_said_or_checked' });
        }
      }
      if (args.household_size !== undefined && !callerSaidHeadcount()) delete args.household_size;
      for (const field of HOUSEHOLD_FIELDS)
        if (!isMissing(args[field])) household = { ...household, [field]: args[field] };
      return { noted: true };
    }
    if (name === 'log_symptoms') {
      // A clear "no" to the note question, recorded when it is said: by the end of the call the
      // model often ends with "completed" and the refusal was lost (eval, 2026-12-08).
      if (args.consent_only === true && args.consent_given === false) {
        if (call.consentStatus === 'unknown') {
          call.consentStatus = 'declined';
          toBrowser({ type: 'consent', status: 'declined' });
          log('info', 'web_voice.consent', 'passed', { reason: 'declined' });
        }
        return {
          saved: false,
          consent: call.consentStatus,
          next: 'Nothing will be saved. Carry on with the awareness talk only; never call log_symptoms again.',
        };
      }
      // Consent only counts as an answer: the caller must have spoken since the agent asked. The
      // model once recorded a "yes" right after asking, before the caller replied (eval, 2026-12-08).
      if (args.consent_given === true && call.consentStatus === 'unknown' && !callerSpokeLast) {
        log('warn', 'web_voice.consent', 'failed', { reason: 'not_answered_yet' });
        return {
          saved: false,
          error:
            'The caller has not answered the note question yet. Wait for their answer, then record it.',
        };
      }
      args = withHousehold(args, household);
      // A "0" day count was seen as a placeholder before the caller had answered; a count the
      // caller never said (the model once saved "1 day" unprompted) is dropped. Both are unknown.
      if (args.household_size !== undefined && !callerSaidHeadcount()) delete args.household_size;
      const daysSaid = callerSaidDays();
      if (Array.isArray(args.affected_people))
        args.affected_people = (args.affected_people as Array<Record<string, unknown> | null>).map(
          (person) =>
            person?.fever_days === 0 || (person?.fever_days !== undefined && !daysSaid)
              ? { ...person, fever_days: undefined }
              : person,
        );
      args.affected_people = withSpokenDays(args.affected_people);
      if (
        call.consentStatus === 'unknown' &&
        args.consent_given === true &&
        args.consent_only !== true
      ) {
        // The model asked for consent and reports the caller agreed, but skipped the separate
        // consent-only step (seen live in Hindi). Record the consent first, then save the
        // report, instead of losing it.
        await logSymptomsTool(health, call, { consent_given: true, consent_only: true });
        log('info', 'web_voice.consent', 'passed', { reason: 'recorded_with_report' });
      }
      let saved: SymptomReportRecord | undefined;
      const repository = {
        ...health,
        saveSymptoms: async (owner: HealthCallContext, report: SymptomReportRecord) => {
          await health.saveSymptoms(owner, report);
          saved = report;
        },
      };
      const result = await logSymptomsTool(repository, call, withDerivedFlags(args));
      if (call.consentStatus === 'given') {
        toBrowser({ type: 'consent', status: 'given' });
        // Agreeing to the note covers the whole call, so the transcript starts at "Hello?".
        noteAgreed = true;
      }
      if (!saved) return result;
      lastReport = saved;
      const assessment = assessSurvey(saved);
      if (assessment.level === 'urgent') {
        const reason = assessment.reasons.join(', ') || 'danger sign reported';
        if (!urgentShown) showUrgent(reason);
        // The danger sign may come only from the saved symptoms, without a flag_urgent call:
        // staff must still get the alert. The store skips a second open alert for the call.
        await flagUrgentTool(health, call, reason).catch(() =>
          log('error', 'web_voice.urgent', 'failed', { reason: 'write_failed' }),
        );
      } else toBrowser({ type: 'result', ...assessment });
      // The early "fever" save has no day count yet; remind the model to save the answer.
      // At most twice a call: when the caller's count was misheard (eval fever07, 2026-12-23:
      // "ஒரு வாரமா" heard as "ஒரு வரமா"), the code drops it every time and the reminder made the
      // model save again and again for 150 s in silence. The count the caller said is still
      // parsed from their words before the call ends (saveMissedDays).
      const daysMissing =
        daysReminders < MAX_DAYS_REMINDERS &&
        saved.affected_people.some(
          (person) => person.symptoms.includes('fever') && !person.fever_days,
        );
      if (daysMissing) daysReminders += 1;
      return {
        ...result,
        ...(daysMissing
          ? {
              next: 'The number of fever days is not saved yet. Ask it if you have not, WAIT for the answer, then call log_symptoms again with fever_days before anything else.',
            }
          : {}),
        visit_doctor_today: assessment.level === 'see_doctor_today',
        urgent: assessment.level === 'urgent',
        reasons: assessment.reasons,
      };
    }
    if (name === 'flag_urgent') {
      // Show the warning first: it must not depend on storage succeeding.
      showUrgent(String(args.reason ?? '').slice(0, 500));
      const result = await flagUrgentTool(health, call, args.reason);
      // A demo session notifies nobody, and the agent must not claim otherwise.
      if (dependencies.demo === false) return result;
      return { ...result, notification_recorded: false, demo_only: true };
    }
    if (name === 'end_call') {
      await saveMissedDays();
      const outcome = String(args.outcome ?? 'completed');
      if (outcome === 'declined' && call.consentStatus === 'unknown') {
        call.consentStatus = 'declined';
        toBrowser({ type: 'consent', status: 'declined' });
      }
      pendingEnd = `agent_${outcome.replace(/[^a-z_]/g, '').slice(0, 40)}`;
      // The goodbye may already have been sent before end_call, or may still follow.
      endQuietTimer = after(limits.endQuietMs, () => {
        goodbyeSent = true;
        toBrowser({ type: 'agent_done' });
      });
      // Fallback in case the browser never confirms playback. A long closing must not be cut
      // off, so it waits until the audio sent has had time to play.
      const fallback = () => {
        const wait = playbackEndsAt + limits.endGraceMs - Date.now();
        if (wait > 0) after(wait, fallback);
        else void end(pendingEnd ?? 'agent_completed');
      };
      after(limits.endGraceMs, fallback);
      return { ended: true, outcome };
    }
    return { error: `Unknown function: ${name}` };
  };

  const dispatchTools = (message: AgentMessage) => {
    for (const request of message.functions ?? []) {
      if (request.client_side === false) continue;
      // Answering end_call after the agent has spoken (or while it is still speaking) its
      // closing makes Deepgram generate the closing a second time (seen in live tests). The
      // session still ends after playback. If no speech follows shortly, the answer prompts
      // the goodbye.
      const isEnd = request.name === 'end_call';
      let answer = !(isEnd && agentSpokeThisTurn);
      const spoken =
        isEnd && answer
          ? new Promise<void>((resolve) => {
              onAgentSpeech = () => {
                answer = false;
                resolve();
              };
              after(END_CALL_SPEECH_WAIT_MS, resolve);
            })
          : undefined;
      armSilence();
      work = work.then(async () => {
        const name = request.name ?? '';
        let result: unknown;
        try {
          const args = JSON.parse(request.arguments || '{}') as Record<string, unknown>;
          result = await runTool(name, args);
          log('info', 'web_voice.tool', 'passed', { tool: name });
        } catch {
          result = { error: 'tool_unavailable' };
          log('error', 'web_voice.tool', 'failed', { tool: name });
        }
        await spoken;
        onAgentSpeech = undefined;
        if (!answer) return;
        toAgent({
          type: 'FunctionCallResponse',
          id: request.id,
          name,
          content: JSON.stringify(result),
        });
      });
    }
  };

  // The prompt alone did not make the model switch language (live tests), so the relay tells
  // it when the caller has clearly changed language: two turns in a row of at least two words.
  const followCallerLanguage = (text: string) => {
    const language = scriptLanguage(text);
    if (language === 'ta') {
      // One word ("ஆ", a misheard noise) is no reason to leave the caller's language.
      if (text.trim().split(/\s+/).length < 2) return;
      otherTurns = 0;
      if (speaking !== 'ta') {
        speaking = 'ta';
        toAgent({ type: 'UpdatePrompt', prompt: SWITCH_TO_TANGLISH });
      }
      return;
    }
    // One-word answers such as a district name say little about the caller's language.
    if (!(language in LANGUAGE_NAMES) && language !== 'en') return;
    if (text.trim().split(/\s+/).length < 2) return;
    otherTurns = language === otherLanguage ? otherTurns + 1 : 1;
    otherLanguage = language;
    if (speaking !== language && otherTurns >= ENGLISH_TURNS_TO_SWITCH) {
      speaking = language;
      toAgent({
        type: 'UpdatePrompt',
        prompt: language === 'en' ? SWITCH_TO_ENGLISH : switchTo(LANGUAGE_NAMES[language]),
      });
    }
  };

  /**
   * Scripted test calls showed the model often asks "எத்தனை நாளா?" but forgets to save the answer
   * (11 of 20 day counts saved). When the caller answers that question with a clear count and the
   * report has none yet, the count is saved from their own words.
   */
  /**
   * A day count the caller gave before being asked ("ரெண்டு நாளா இருக்கு") was lost when the
   * report left it out (eval danger03, 2026-12-10). It is filled in only when it cannot land on
   * the wrong person: one person with fever, no count, and exactly one count in the caller's words.
   */
  const withSpokenDays = (people: unknown) => {
    if (!Array.isArray(people)) return people;
    const fever = people.filter(
      (person: { symptoms?: unknown; fever_days?: unknown } | null) =>
        Array.isArray(person?.symptoms) && person.symptoms.includes('fever'),
    );
    if (fever.length !== 1 || fever[0].fever_days) return people;
    const counts = new Set(
      conversation
        .filter((turn) => turn.role === 'user')
        .map((turn) => parseFeverDays(turn.text))
        .filter((days): days is number => typeof days === 'number' && days > 0),
    );
    if (counts.size !== 1) return people;
    const [days] = counts;
    return people.map((person) => (person === fever[0] ? { ...person, fever_days: days } : person));
  };

  /**
   * Eval fever02 (2026-12-13): the caller gave the day count to "யாருக்கு இருக்கு?" and the model
   * never saved it. Before the call ends, a fever report with no count gets the one count the
   * caller said, under the same rule as withSpokenDays.
   */
  const saveMissedDays = async () => {
    if (call?.consentStatus !== 'given' || !lastReport?.anyone_with_fever) return;
    const people: unknown[] = lastReport.affected_people.length
      ? lastReport.affected_people
      : [{ symptoms: ['fever'] }];
    const filled = withSpokenDays(people);
    if (filled === people) return;
    try {
      await runTool('log_symptoms', {
        consent_given: true,
        anyone_with_fever: true,
        affected_people: filled,
        ...(lastReport.red_flag ? { red_flag: true } : {}),
      });
      log('info', 'web_voice.fever_days', 'passed', { reason: 'saved_at_end' });
    } catch {
      log('warn', 'web_voice.fever_days', 'failed', { reason: 'save_failed' });
    }
  };

  const saveFeverDays = async (callerWords: string) => {
    if (!askedDays) return;
    askedDays = false;
    const days = parseFeverDays(callerWords);
    if (days === undefined || call?.consentStatus !== 'given') return;
    const people = lastReport?.affected_people ?? [];
    const missing = people.findIndex(
      (person) => person.symptoms.includes('fever') && !person.fever_days,
    );
    // Everyone already has a count: nothing to add. A report that says "fever" but names nobody
    // (seen in the eval, 2026-12-09) gets one person with the count, instead of losing it.
    if (people.length && missing < 0) return;
    const affected_people = people.length
      ? people.map((person, index) =>
          index === missing ? { ...person, fever_days: days } : person,
        )
      : [{ symptoms: ['fever'], fever_days: days }];
    try {
      await runTool('log_symptoms', {
        consent_given: true,
        anyone_with_fever: true,
        affected_people,
        ...(lastReport?.red_flag ? { red_flag: true } : {}),
      });
      log('info', 'web_voice.fever_days', 'passed', { reason: 'from_caller_words' });
    } catch {
      log('warn', 'web_voice.fever_days', 'failed', { reason: 'save_failed' });
    }
  };

  const onTranscript = (message: AgentMessage) => {
    if ((message.role !== 'user' && message.role !== 'assistant') || !message.content) return;
    const turn = { role: message.role, content: message.content } as const;
    agentSpokeThisTurn = turn.role === 'assistant';
    callerSpokeLast = turn.role === 'user';
    // Recorded first: the day-count check in log_symptoms reads the conversation so far.
    conversation.push({ role: turn.role, text: turn.content });
    if (agentSpokeThisTurn) onAgentSpeech?.();
    if (turn.role === 'user') {
      followCallerLanguage(turn.content);
      void saveFeverDays(turn.content);
    } else if (/நாள|days?/i.test(turn.content)) askedDays = true;
    toBrowser({ type: 'transcript', role: turn.role, text: turn.content });
    armSilence();
  };

  /**
   * After the conversation: translate it into Tamil in one request (with the whole conversation as
   * context) and store it for the Tamil-speaking staff who review it. Nothing is stored unless the
   * caller agreed to the note; then the whole call is. The original words are kept as evidence.
   */
  const storeConversation = async () => {
    if (!call || call.consentStatus !== 'given' || !noteAgreed) return;
    const lines = conversation;
    if (!lines.length) return;
    let translations: TamilTranslation[] | undefined;
    if (dependencies.translator) {
      try {
        // Bounded: on Supabase the 150 s limit counts from the call's start, and a slow
        // translation once used it up before anything was saved (live call, 2026-12-02).
        // When it runs out, the original words are saved instead.
        const budget = limits.translationTimeoutMs;
        translations = await (budget
          ? Promise.race([
              dependencies.translator.translateConversation(lines),
              new Promise<undefined>((resolve) => setTimeout(() => resolve(undefined), budget)),
            ])
          : dependencies.translator.translateConversation(lines));
      } catch {
        translations = undefined;
      }
      const failed = translations
        ? translations.filter((t) => t.status === 'failed').length
        : lines.length;
      if (failed) log('warn', 'web_voice.translation', 'failed', { lines: failed });
    }
    for (const [index, line] of lines.entries()) {
      const tamil = translations?.[index];
      if (tamil?.status === 'translated')
        toBrowser({ type: 'translation', role: line.role, text: line.text, tamil: tamil.tamil });
      try {
        await dependencies.store.addTurn(call.id, call.userId, {
          role: line.role,
          content: tamil?.tamil ?? line.text,
          original: tamil?.status === 'translated' ? line.text : undefined,
          language: tamil?.language ?? scriptLanguage(line.text),
          translation: dependencies.translator ? (tamil?.status ?? 'failed') : undefined,
        });
      } catch {
        log('error', 'web_voice.transcript', 'failed', { reason: 'write_failed' });
      }
    }
  };

  const onReady = () => {
    if (ready || !call) return;
    ready = true;
    toBrowser({
      type: 'ready',
      sessionId: call.id,
      saving: dependencies.store.persistent,
      maxSessionMs: limits.maxSessionMs,
      provider: dependencies.provider,
    });
    setState('listening');
    if (limits.openingPlayed) {
      heardAgent = true;
      conversation.push({ role: 'assistant', text: limits.openingPlayed });
      armOpening();
    }
    continueFromIntro();
    after(limits.maxSessionMs, () => void end('time_limit'));
    if (limits.wrapUpMs && limits.wrapUpMs < limits.maxSessionMs)
      after(limits.maxSessionMs - limits.wrapUpMs, () => {
        if (!pendingEnd) toAgent({ type: 'Nudge', text: WRAP_UP_NUDGE });
      });
    if (limits.firstAudioMs && !heardAgent)
      firstAudioTimer = after(limits.firstAudioMs, () => {
        fail('no_agent_audio', 'The voice service did not speak.');
      });
    armSilence();
    keepAliveTimer = setInterval(() => {
      if (!audioSinceKeepAlive) toAgent({ type: 'KeepAlive' });
      audioSinceKeepAlive = false;
    }, limits.keepAliveMs);
  };

  const onAgentMessage = (data: unknown) => {
    if (ended) return;
    if (typeof data !== 'string') {
      const audio = toBytes(data);
      if (!audio || browser.readyState !== OPEN) return;
      // After the goodbye has finished, anything more (seen live: "The call has been concluded.")
      // is not for the caller.
      if (pendingEnd && goodbyeSent) return;
      if (endQuietTimer) clearTimeout(endQuietTimer);
      setState('speaking');
      playbackEndsAt = Math.max(Date.now(), playbackEndsAt) + audio.length / OUTPUT_BYTES_PER_MS;
      browser.send(audio);
      if (!heardAgent) {
        heardAgent = true;
        if (firstAudioTimer) clearTimeout(firstAudioTimer);
        log('info', 'web_voice.first_audio', 'passed');
      }
      armSilence();
      return;
    }
    let message: AgentMessage;
    try {
      message = JSON.parse(data) as AgentMessage;
    } catch {
      fail('agent_message_invalid', 'The voice service sent an unreadable message.');
      return;
    }
    switch (message.type) {
      case 'SettingsApplied':
        onReady();
        break;
      case 'UserStartedSpeaking':
        // Counted in the logs (no words) so noisy calls can be diagnosed.
        log('info', 'web_voice.interrupted', 'event');
        toBrowser({ type: 'interrupted' });
        state = '';
        setState('listening');
        break;
      case 'AgentThinking':
        setState('thinking');
        break;
      case 'AgentAudioDone':
        if (pendingEnd) goodbyeSent = true;
        toBrowser({ type: 'agent_done' });
        state = '';
        armOpening();
        break;
      case 'CallerActivity':
        // Possibly the caller, possibly noise: wait for words before the next check.
        if (openingStep !== undefined) armOpening(limits.openingNoiseRetryMs ?? 5_000);
        break;
      case 'ConversationText':
        if (message.role === 'user' && message.content?.trim()) callerAnswered();
        onTranscript(message);
        break;
      case 'FunctionCallRequest':
        dispatchTools(message);
        break;
      case 'Warning':
        log('warn', 'web_voice.agent_warning', 'event', { code: message.code });
        break;
      case 'Error':
        log('error', 'web_voice.agent_error', 'failed', { code: message.code });
        fail('agent_error', `The voice service reported an error (${message.code ?? 'unknown'}).`);
        break;
      default:
        break;
    }
  };

  const connect = () => {
    try {
      agent = dependencies.connectAgent();
    } catch {
      fail('agent_unavailable', 'The voice service is not configured on the server.');
      return;
    }
    agent.binaryType = 'arraybuffer';
    agent.addEventListener('message', (event) => onAgentMessage(event.data));
    agent.addEventListener('error', () => {
      if (!ended) fail('agent_socket_failed', 'Could not reach the voice service.');
    });
    agent.addEventListener('close', () => {
      if (ended) return;
      if (pendingEnd) void end(pendingEnd);
      else fail('agent_closed', 'The voice service closed the session.');
    });
    const sendSettings = () => toAgent(dependencies.settings() as Record<string, unknown>);
    if (agent.readyState === OPEN) sendSettings();
    else agent.addEventListener('open', sendSettings);
    after(limits.setupTimeoutMs, () => {
      if (!ready) fail('agent_setup_timeout', 'The voice service did not become ready.');
    });
  };

  const start = async (accessToken: unknown) => {
    if (started || ended) return;
    started = true;
    setState('connecting');
    let userId: string;
    try {
      if (typeof accessToken !== 'string' || !accessToken) throw new Error('missing_token');
      userId = await dependencies.authenticate(accessToken);
    } catch (error) {
      // Why sign-in failed (never the token itself), so a wrong setup is visible in the log.
      log('warn', 'web_voice.auth', 'failed', {
        reason: error instanceof Error ? error.message.slice(0, 120) : 'unknown',
        token_shape:
          typeof accessToken !== 'string' || !accessToken
            ? 'none'
            : accessToken.startsWith('eyJ')
              ? `jwt(${accessToken.split('.').length} parts)`
              : 'not_a_jwt',
      });
      fail('unauthorized', 'Sign in again to use the voice demo.');
      return;
    }
    if (ended) return;
    if (dependencies.activeUsers.has(userId)) {
      fail('session_in_progress', 'You already have a voice session open.');
      return;
    }
    dependencies.activeUsers.add(userId);
    ownedUser = userId;
    try {
      const id = await dependencies.store.createSession(userId);
      call = { id, userId, consentStatus: 'unknown' };
    } catch {
      fail('storage_unavailable', 'The session could not be created.');
      return;
    }
    if (ended) {
      // The browser left while the session row was being created.
      await dependencies.store
        .finishSession(call.id, userId, {
          endReason: 'browser_disconnected',
          consentStatus: 'unknown',
        })
        .catch(() => undefined);
      dependencies.activeUsers.delete(userId);
      return;
    }
    connect();
  };

  after(limits.startTimeoutMs, () => {
    if (!started) fail('start_timeout', 'The session was not started in time.');
  });

  browser.binaryType = 'arraybuffer';
  browser.addEventListener('message', (event) => {
    if (ended) return;
    if (typeof event.data !== 'string') {
      const audio = toBytes(event.data);
      if (!audio || audio.length > MAX_AUDIO_FRAME_BYTES || audio.length % 2 !== 0) {
        fail('invalid_audio', 'The browser sent invalid audio.');
        return;
      }
      if (!ready || muted || agent?.readyState !== OPEN) return;
      agent.send(audio);
      audioSinceKeepAlive = true;
      noticeCallerSound(audio);
      return;
    }
    let message: {
      type?: unknown;
      accessToken?: unknown;
      muted?: unknown;
      text?: string;
      next?: string;
      endsInMs?: number;
      lat?: unknown;
      lng?: unknown;
    };
    try {
      if (event.data.length > MAX_CONTROL_MESSAGE_CHARS) throw new Error('too large');
      message = JSON.parse(event.data) as typeof message;
    } catch {
      fail('invalid_message', 'The browser sent an invalid message.');
      return;
    }
    if (message.type === 'start') void start(message.accessToken);
    else if (message.type === 'mute') muted = message.muted === true;
    else if (message.type === 'intro_played') {
      // The caller answered "Hello?" and heard the recorded introduction: carry on from it.
      introPlayed = message as { text?: string; next?: string; endsInMs?: number };
      continueFromIntro();
    } else if (message.type === 'playback_done') {
      if (pendingEnd && goodbyeSent) void end(pendingEnd);
    } else if (message.type === 'end') void end('ended_by_user');
    else if (message.type === 'location' || message.type === 'location_denied') {
      const lat = Number(message.lat);
      const lng = Number(message.lng);
      const valid =
        message.type === 'location' &&
        Math.abs(lat) <= 90 &&
        Math.abs(lng) <= 180 &&
        !(lat === 0 && lng === 0);
      // Only an outstanding request is answered; unsolicited positions are ignored.
      onGps?.(valid ? { lat, lng } : null);
    }
  });
  browser.addEventListener('close', () => void end('browser_disconnected'));
  browser.addEventListener('error', () => void end('browser_socket_failed'));

  return { done };
}
