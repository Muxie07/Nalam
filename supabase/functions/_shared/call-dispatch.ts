/**
 * Turns queued call jobs into Twilio calls. Used by outbound-call (the first few jobs of a
 * request, at once) and by call-dispatcher (everything else: on a schedule and after each call
 * ends). The database decides what may be dialled (claim_call_jobs: per-tenant cap, one active
 * call per contact, retries); this module only checks calling hours, paces requests to the
 * provider's calls-per-second limit and reports the outcome back to the job.
 */
import type { SupabaseRest } from './database.ts';
import { signStreamCall, signStreamToken } from './security.ts';
import {
  buildStreamTwiML,
  type CallingWindow,
  demoRecordingParams,
  isE164,
  isWithinCallingHours,
} from './telephony.ts';

/** Stream tokens only need to outlive ringing plus connection setup. */
const STREAM_TOKEN_TTL_SECONDS = 600;

export interface DialConfig {
  accountSid: string;
  authToken: string;
  fromNumber: string;
  publicBase: string;
  streamUrl: string;
  signingSecret: string;
  streamSecret: string;
  demoRecordNumbers?: string;
}

/** One row returned by claim_call_jobs: the `calls` row and slot already exist. */
export interface ClaimedCall {
  job_id: string;
  call_id: string;
  user_id: string;
  contact_id: string;
  contact_name: string;
  to_number: string;
  voice: string;
  attempt: number;
}

export interface PlacementResult {
  contact_id: string;
  job_id: string;
  call_id: string;
  status: 'started' | 'failed';
  failure_code?: string;
  failure_stage?: string;
  failure_message?: string;
}

/**
 * Twilio errors that will not change on a retry: an invalid or unreachable number, a number
 * that opted out, or an account restriction. Anything else is retried (bounded by the job).
 */
const PERMANENT_TWILIO_CODES = new Set([21211, 21214, 21215, 21216, 21217, 21610, 13224]);

/** Reads the provider settings; null when any is missing, so nothing is dialled half-configured. */
export function dialConfigFromEnv(get: (name: string) => string | undefined): DialConfig | null {
  const config: DialConfig = {
    accountSid: get('TWILIO_ACCOUNT_SID') ?? '',
    authToken: get('TWILIO_AUTH_TOKEN') ?? '',
    fromNumber: get('TWILIO_PHONE_NUMBER') ?? '',
    publicBase: (get('PUBLIC_BASE_URL') ?? '').replace(/\/$/, ''),
    // Live audio runs through VOICE_STREAM_URL (phone-stream, Gemini Live); DEEPGRAM_STREAM_URL,
    // the older Deepgram bridge, is used when it is not set. Both are wss:// URLs.
    streamUrl: get('VOICE_STREAM_URL') || (get('DEEPGRAM_STREAM_URL') ?? ''),
    signingSecret: get('STREAM_SIGNING_SECRET') ?? get('SUPABASE_SERVICE_ROLE_KEY') ?? '',
    // The stream services only accept tokens signed with an explicitly configured secret.
    streamSecret: get('STREAM_SIGNING_SECRET') ?? '',
    demoRecordNumbers: get('DEMO_RECORD_NUMBERS'),
  };
  const complete =
    config.accountSid &&
    config.authToken &&
    isE164(config.fromNumber) &&
    config.publicBase.startsWith('https://') &&
    config.streamUrl.startsWith('wss://') &&
    config.streamSecret;
  return complete ? config : null;
}

export function safeTwilioMessage(message: string): string {
  return message
    .replace(/[\u0000-\u001f\u007f]/g, ' ')
    .replace(/\+?\d[\d\s().-]{6,}\d/g, '[phone number]')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 240);
}

class PlacementError extends Error {
  constructor(
    readonly stage: string,
    readonly code: string,
    readonly permanent = false,
    readonly safeMessage?: string,
  ) {
    super(code);
  }
}

async function twilioFailure(response: Response): Promise<PlacementError> {
  let code = `twilio_http_${response.status}`;
  let permanent = false;
  let message: string | undefined;
  const body = (await response.json().catch(() => null)) as {
    code?: unknown;
    message?: unknown;
    rest_exception?: { code?: unknown; message?: unknown };
  } | null;
  const twilioCode = body?.code ?? body?.rest_exception?.code;
  if (typeof twilioCode === 'number' && Number.isInteger(twilioCode) && twilioCode > 0) {
    code = `twilio_${twilioCode}`;
    permanent = PERMANENT_TWILIO_CODES.has(twilioCode);
  }
  const raw = body?.message ?? body?.rest_exception?.message;
  if (typeof raw === 'string') {
    message = safeTwilioMessage(raw);
    if (/trial accounts have limited parameter access/i.test(message)) {
      code = 'twilio_trial_parameters_restricted';
      permanent = true;
    }
  }
  return new PlacementError('twilio_create_call', code, permanent, message);
}

/** Places one claimed call. On failure the call is marked failed, which settles the job. */
export async function placeClaimedCall(
  db: SupabaseRest,
  config: DialConfig,
  claim: ClaimedCall,
  fetcher: typeof fetch = fetch,
): Promise<PlacementResult> {
  const base = { contact_id: claim.contact_id, job_id: claim.job_id, call_id: claim.call_id };
  let providerCallSid: string | null = null;
  try {
    const signature = await signStreamCall(claim.call_id, config.signingSecret);
    const body = new URLSearchParams({
      To: claim.to_number,
      From: config.fromNumber,
      Twiml: buildStreamTwiML(
        config.streamUrl,
        claim.call_id,
        signature,
        await signStreamToken(claim.call_id, config.streamSecret, STREAM_TOKEN_TTL_SECONDS),
      ),
      StatusCallback: `${config.publicBase}/call-status?callId=${encodeURIComponent(claim.call_id)}&signature=${encodeURIComponent(signature)}`,
      StatusCallbackMethod: 'POST',
      StatusCallbackEvent: 'initiated ringing answered completed',
      ...demoRecordingParams(
        claim.to_number,
        config.demoRecordNumbers,
        `${config.publicBase}/recording-callback`,
      ),
    });
    let response: Response;
    try {
      response = await fetcher(
        `https://api.twilio.com/2010-04-01/Accounts/${config.accountSid}/Calls.json`,
        {
          method: 'POST',
          headers: {
            Authorization: `Basic ${btoa(`${config.accountSid}:${config.authToken}`)}`,
            'Content-Type': 'application/x-www-form-urlencoded',
          },
          body,
        },
      );
    } catch {
      throw new PlacementError('twilio_create_call', 'twilio_request_unreachable');
    }
    if (!response.ok) throw await twilioFailure(response);
    const call = (await response.json()) as { sid?: unknown };
    if (typeof call.sid !== 'string')
      throw new PlacementError('twilio_create_call', 'twilio_call_sid_missing');
    providerCallSid = call.sid;
    try {
      await db.update(
        'calls',
        { id: `eq.${claim.call_id}`, user_id: `eq.${claim.user_id}` },
        { call_sid: call.sid },
      );
      await db.rpc<void>('mark_call_job_placed', { p_job_id: claim.job_id });
    } catch {
      throw new PlacementError('save_provider_call_id', 'database_operation_failed');
    }
    return { ...base, status: 'started' };
  } catch (error) {
    const failure =
      error instanceof PlacementError
        ? error
        : new PlacementError('prepare_call', 'internal_error');
    console.error(
      JSON.stringify({
        event: 'outbound_call_failed',
        call_id: claim.call_id,
        stage: failure.stage,
        code: failure.code,
        message: failure.safeMessage,
      }),
    );
    // The provider accepted the call: its status callback ends it; do not mark it failed here.
    if (!providerCallSid) {
      await db
        .rpc<void>('record_call_job_error', {
          p_job_id: claim.job_id,
          p_error: failure.code,
          p_permanent: failure.permanent,
        })
        .catch(() => undefined);
      await db
        .update(
          'calls',
          { id: `eq.${claim.call_id}`, user_id: `eq.${claim.user_id}`, status: 'eq.active' },
          { status: 'failed', ended_at: new Date().toISOString() },
        )
        .catch(() => undefined);
      await db
        .rpc<void>('release_outbound_call_slot', { p_call_id: claim.call_id })
        .catch(() => undefined);
    }
    return {
      ...base,
      status: 'failed',
      failure_code: failure.code,
      failure_stage: failure.stage,
      ...(failure.safeMessage ? { failure_message: failure.safeMessage } : {}),
    };
  }
}

export interface DispatchOptions {
  /** Only this tenant's jobs (outbound-call); every tenant when unset (the scheduler). */
  userId?: string;
  /** Most calls to claim in this run. */
  limit: number;
  /** Provider calls-per-second limit (Twilio's default is 1 per account). */
  callsPerSecond: number;
  window: CallingWindow;
  defaultVoice: string;
  now?: Date;
  fetcher?: typeof fetch;
  sleep?: (ms: number) => Promise<void>;
}

export interface DispatchResult {
  outsideCallingHours: boolean;
  results: PlacementResult[];
}

/** Claims ready jobs and places them, spacing provider requests to the CPS limit. */
export async function dispatchQueuedCalls(
  db: SupabaseRest,
  config: DialConfig,
  options: DispatchOptions,
): Promise<DispatchResult> {
  if (!isWithinCallingHours(options.now ?? new Date(), options.window))
    return { outsideCallingHours: true, results: [] };
  const claims = await db.rpc<ClaimedCall[]>('claim_call_jobs', {
    p_limit: Math.max(1, Math.min(200, Math.floor(options.limit))),
    p_from_number: config.fromNumber,
    p_default_voice: options.defaultVoice,
    p_user_id: options.userId ?? null,
  });
  const sleep =
    options.sleep ?? ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)));
  const spacingMs = Math.ceil(1_000 / Math.max(0.1, options.callsPerSecond));
  const placements: Array<Promise<PlacementResult>> = [];
  for (const [index, claim] of claims.entries()) {
    if (index > 0) await sleep(spacingMs);
    placements.push(placeClaimedCall(db, config, claim, options.fetcher));
  }
  return { outsideCallingHours: false, results: await Promise.all(placements) };
}
