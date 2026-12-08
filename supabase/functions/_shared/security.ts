function toHex(bytes: ArrayBuffer): string {
  return [...new Uint8Array(bytes)].map((byte) => byte.toString(16).padStart(2, '0')).join('');
}

export async function signStreamCall(callId: string, secret: string): Promise<string> {
  if (!secret || !callId) throw new Error('A call id and signing secret are required.');
  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  return toHex(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(callId)));
}

export async function verifyStreamCall(
  callId: string,
  signature: string,
  secret: string,
): Promise<boolean> {
  if (!callId || !signature || !secret) return false;
  const expected = await signStreamCall(callId, secret);
  if (expected.length !== signature.length) return false;
  let mismatch = 0;
  for (let index = 0; index < expected.length; index += 1) {
    mismatch |= expected.charCodeAt(index) ^ signature.charCodeAt(index);
  }
  return mismatch === 0;
}

/** Checks a token from signStreamToken: right call, right secret and not expired. */
export async function verifyStreamToken(
  callId: string,
  token: string,
  secret: string,
  nowMs = Date.now(),
): Promise<boolean> {
  const match = /^(\d{9,12})\.([0-9a-f]{64})$/.exec(token);
  if (!callId || !secret || !match) return false;
  const expires = Number(match[1]);
  const now = Math.floor(nowMs / 1000);
  if (expires <= now || expires > now + 3600) return false;
  const expected = await signStreamToken(callId, secret, expires - now, now * 1000);
  let mismatch = expected.length === token.length ? 0 : 1;
  for (let index = 0; index < token.length; index += 1)
    mismatch |= token.charCodeAt(index) ^ (expected.charCodeAt(index) || 0);
  return mismatch === 0;
}

/**
 * Short-lived, call-bound token for the Deepgram stream service (services/deepgram-voice-agent).
 * Format: `<expiresEpochSeconds>.<hmacSha256Hex>` over `deepgram-stream:<callId>:<expires>`.
 * The Python service verifies the same format (nalam_server.check_stream_token) and accepts each
 * token once.
 */
export async function signStreamToken(
  callId: string,
  secret: string,
  ttlSeconds: number,
  nowMs = Date.now(),
): Promise<string> {
  if (!secret || !callId) throw new Error('A call id and signing secret are required.');
  if (!Number.isInteger(ttlSeconds) || ttlSeconds < 1 || ttlSeconds > 3600)
    throw new RangeError('ttlSeconds must be between 1 and 3600.');
  const expires = Math.floor(nowMs / 1000) + ttlSeconds;
  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  const mac = await crypto.subtle.sign(
    'HMAC',
    key,
    new TextEncoder().encode(`deepgram-stream:${callId}:${expires}`),
  );
  return `${expires}.${toHex(mac)}`;
}
