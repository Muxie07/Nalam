/**
 * Phone calling is inactive unless TELEPHONY_ENABLED is exactly "true". NALAM currently runs as a
 * browser voice demo; the telephone path is kept for later use.
 */
export function isTelephonyEnabled(value: string | undefined): boolean {
  return value === 'true';
}

/**
 * Twilio recording, only for numbers listed in DEMO_RECORD_NUMBERS (comma-separated, E.164):
 * the owner's own phone, to make a demo clip. Every other call stays unrecorded, as before.
 */
export function demoRecordingParams(
  phone: string,
  allowList: string | undefined,
  callbackUrl: string,
): Record<string, string> {
  const numbers = (allowList ?? '')
    .split(',')
    .map((number) => number.trim())
    .filter(isE164);
  // The callback saves the recording on the call row so the dashboard can play it.
  return numbers.includes(phone)
    ? {
        Record: 'true',
        RecordingChannels: 'mono',
        RecordingStatusCallback: callbackUrl,
        RecordingStatusCallbackEvent: 'completed absent',
      }
    : {};
}

export function isE164(value: unknown): value is string {
  return typeof value === 'string' && /^\+[1-9]\d{7,14}$/.test(value);
}

export interface CallingWindow {
  /** Minutes after midnight IST, inclusive. */
  startMinutes: number;
  /** Minutes after midnight IST, exclusive. */
  endMinutes: number;
}

/** Conservative default until the calling window has been reviewed: 09:00-19:00 IST. */
export const DEFAULT_CALLING_WINDOW: CallingWindow = { startMinutes: 9 * 60, endMinutes: 19 * 60 };

function parseClock(value: string | undefined): number | undefined {
  const match = /^(\d{1,2}):(\d{2})$/.exec(value?.trim() ?? '');
  if (!match) return undefined;
  const minutes = Number(match[1]) * 60 + Number(match[2]);
  return Number(match[1]) <= 24 && Number(match[2]) < 60 && minutes <= 24 * 60
    ? minutes
    : undefined;
}

/** Reads "HH:MM" start/end values; any missing or invalid value falls back to the default. */
export function parseCallingWindow(start?: string, end?: string): CallingWindow {
  const startMinutes = parseClock(start);
  const endMinutes = parseClock(end);
  if (startMinutes === undefined || endMinutes === undefined || startMinutes >= endMinutes)
    return DEFAULT_CALLING_WINDOW;
  return { startMinutes, endMinutes };
}

export function isWithinCallingHours(
  now = new Date(),
  window: CallingWindow = DEFAULT_CALLING_WINDOW,
): boolean {
  const localMinutes = minutesInIndia(now);
  return localMinutes >= window.startMinutes && localMinutes < window.endMinutes;
}

export function isWithinTrialCallingHours(now = new Date()): boolean {
  const localMinutes = minutesInIndia(now);
  return localMinutes >= 9 * 60 && localMinutes < 19 * 60;
}

function minutesInIndia(now: Date): number {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Kolkata',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(now);
  const hour = Number(parts.find((part) => part.type === 'hour')?.value);
  const minute = Number(parts.find((part) => part.type === 'minute')?.value);
  return hour * 60 + minute;
}

/**
 * The URL Twilio signed: the configured public base plus the callback path and the raw
 * query string. Behind a proxy `request.url` may carry a different scheme or host, so it
 * must not be used for signature checks.
 */
export function publicCallbackUrl(publicBase: string, path: string, requestUrl: string): string {
  return `${publicBase.replace(/\/$/, '')}${path}${new URL(requestUrl).search}`;
}

export function xmlEscape(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('"', '&quot;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll("'", '&apos;');
}

export function buildStreamTwiML(
  streamUrl: string,
  callId: string,
  signature: string,
  streamToken?: string,
): string {
  const url = xmlEscape(streamUrl);
  const id = xmlEscape(callId);
  const sig = xmlEscape(signature);
  const token = streamToken
    ? `<Parameter name="streamToken" value="${xmlEscape(streamToken)}"/>`
    : '';
  return `<Response><Connect><Stream url="${url}"><Parameter name="callId" value="${id}"/><Parameter name="signature" value="${sig}"/>${token}</Stream></Connect></Response>`;
}

/** Ends a live call at Twilio. Used by the phone stream when the conversation is over. */
export async function hangupTwilioCall(
  credentials: { accountSid: string; authToken: string },
  callSid: string,
  fetcher: typeof fetch = fetch,
): Promise<void> {
  if (!credentials.accountSid || !credentials.authToken || !/^CA[0-9a-zA-Z_]{1,64}$/.test(callSid))
    throw new Error('Twilio hangup is not configured.');
  const response = await fetcher(
    `https://api.twilio.com/2010-04-01/Accounts/${credentials.accountSid}/Calls/${callSid}.json`,
    {
      method: 'POST',
      headers: {
        Authorization: `Basic ${btoa(`${credentials.accountSid}:${credentials.authToken}`)}`,
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: new URLSearchParams({ Status: 'completed' }),
    },
  );
  if (!response.ok) throw new Error(`Twilio hangup failed with status ${response.status}.`);
}

export async function verifyTwilioSignature(
  url: string,
  params: URLSearchParams,
  authToken: string,
  signature: string,
): Promise<boolean> {
  if (!authToken || !signature) return false;
  const keys = [...new Set([...params.keys()])].sort();
  let payload = url;
  for (const key of keys) {
    for (const value of params.getAll(key)) payload += key + value;
  }
  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(authToken),
    { name: 'HMAC', hash: 'SHA-1' },
    false,
    ['sign'],
  );
  const digest = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(payload));
  const bytes = new Uint8Array(digest);
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  const expected = btoa(binary);
  if (expected.length !== signature.length) return false;
  let mismatch = 0;
  for (let index = 0; index < expected.length; index += 1)
    mismatch |= expected.charCodeAt(index) ^ signature.charCodeAt(index);
  return mismatch === 0;
}
