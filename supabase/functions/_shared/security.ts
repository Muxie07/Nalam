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
