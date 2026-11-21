export function isE164(value: unknown): value is string {
  return typeof value === 'string' && /^\+[1-9]\d{7,14}$/.test(value);
}

export function isWithinCallingHours(now = new Date()): boolean {
  const localMinutes = minutesInIndia(now);
  return localMinutes >= 9 * 60 && localMinutes < 23 * 60;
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

export function buildStreamTwiML(streamUrl: string, callId: string, signature: string): string {
  const url = xmlEscape(streamUrl);
  const id = xmlEscape(callId);
  const sig = xmlEscape(signature);
  return `<Response><Connect><Stream url="${url}"><Parameter name="callId" value="${id}"/><Parameter name="signature" value="${sig}"/></Stream></Connect></Response>`;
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
