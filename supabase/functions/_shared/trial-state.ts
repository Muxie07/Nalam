export interface TrialState {
  exp: number;
  turnId: string;
  turn: number;
  consent: 'unknown' | 'given' | 'declined';
  turns: Array<{ role: 'user' | 'assistant'; text: string }>;
}

const MAX_TURNS = 16;
const encoder = new TextEncoder();
const decoder = new TextDecoder();
function encode(bytes: Uint8Array): string {
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '');
}
function decode(value: string): Uint8Array {
  const binary = atob(
    value.replaceAll('-', '+').replaceAll('_', '/') + '='.repeat((4 - (value.length % 4)) % 4),
  );
  return Uint8Array.from(binary, (char) => char.charCodeAt(0));
}
async function importAesKey(secret: string): Promise<CryptoKey> {
  const raw = decode(secret);
  if (raw.length !== 32) throw new Error('trial_state_key_invalid');
  return await crypto.subtle.importKey(
    'raw',
    new Uint8Array(raw).buffer as ArrayBuffer,
    'AES-GCM',
    false,
    ['encrypt', 'decrypt'],
  );
}
export async function encryptTrialState(
  state: TrialState,
  callSid: string,
  secret: string,
): Promise<string> {
  if (!callSid) throw new Error('trial_call_sid_missing');
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const encrypted = await crypto.subtle.encrypt(
    {
      name: 'AES-GCM',
      iv: new Uint8Array(iv).buffer as ArrayBuffer,
      additionalData: encoder.encode(callSid) as BufferSource,
      tagLength: 128,
    },
    await importAesKey(secret),
    encoder.encode(JSON.stringify(state)),
  );
  return `${encode(iv)}.${encode(new Uint8Array(encrypted))}`;
}
export async function decryptTrialState(
  token: string,
  callSid: string,
  secret: string,
  now = Date.now(),
): Promise<TrialState> {
  const [ivPart, cipherPart, extra] = token.split('.');
  if (!ivPart || !cipherPart || extra || !callSid) throw new Error('trial_state_invalid');
  let plaintext: ArrayBuffer;
  try {
    plaintext = await crypto.subtle.decrypt(
      {
        name: 'AES-GCM',
        iv: new Uint8Array(decode(ivPart)).buffer as ArrayBuffer,
        additionalData: encoder.encode(callSid) as BufferSource,
        tagLength: 128,
      },
      await importAesKey(secret),
      new Uint8Array(decode(cipherPart)).buffer as ArrayBuffer,
    );
  } catch {
    throw new Error('trial_state_invalid');
  }
  const state = JSON.parse(decoder.decode(plaintext)) as TrialState;
  if (!Number.isSafeInteger(state.exp) || state.exp <= now) throw new Error('trial_state_expired');
  if (
    !Number.isSafeInteger(state.turn) ||
    !/^[0-9a-f-]{36}$/i.test(state.turnId) ||
    state.turn < 0 ||
    state.turn > MAX_TURNS ||
    !Array.isArray(state.turns) ||
    state.turns.length > MAX_TURNS * 2
  )
    throw new Error('trial_state_invalid');
  return state;
}
export const TRIAL_MAX_TURNS = MAX_TURNS;

export async function encryptTrialResult(
  result: string,
  callSid: string,
  turnId: string,
  secret: string,
): Promise<string> {
  if (!callSid || !/^[0-9a-f-]{36}$/i.test(turnId)) throw new Error('trial_result_binding_invalid');
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const aad = encoder.encode(`${callSid}:${turnId}:result`);
  const encrypted = await crypto.subtle.encrypt(
    {
      name: 'AES-GCM',
      iv: new Uint8Array(iv).buffer as ArrayBuffer,
      additionalData: aad as BufferSource,
      tagLength: 128,
    },
    await importAesKey(secret),
    encoder.encode(result),
  );
  return `${encode(iv)}.${encode(new Uint8Array(encrypted))}`;
}

export async function decryptTrialResult(
  token: string,
  callSid: string,
  turnId: string,
  secret: string,
): Promise<string> {
  const [ivPart, cipherPart, extra] = token.split('.');
  if (!ivPart || !cipherPart || extra || !callSid || !/^[0-9a-f-]{36}$/i.test(turnId))
    throw new Error('trial_result_invalid');
  try {
    const plaintext = await crypto.subtle.decrypt(
      {
        name: 'AES-GCM',
        iv: new Uint8Array(decode(ivPart)).buffer as ArrayBuffer,
        additionalData: encoder.encode(`${callSid}:${turnId}:result`) as BufferSource,
        tagLength: 128,
      },
      await importAesKey(secret),
      new Uint8Array(decode(cipherPart)).buffer as ArrayBuffer,
    );
    return decoder.decode(plaintext);
  } catch {
    throw new Error('trial_result_invalid');
  }
}
