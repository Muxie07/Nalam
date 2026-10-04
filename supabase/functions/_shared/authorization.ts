import { SupabaseRest } from './database.ts';
import type { HealthCallContext } from './health-tools.ts';

interface CallRow extends Record<string, unknown> {
  id: string;
  call_sid: string | null;
  contact_id: string | null;
  contact_name: string | null;
  user_id: string;
  consent_status: HealthCallContext['consentStatus'];
  recording_sid: string | null;
  status: string;
}

interface ContactRow extends Record<string, unknown> {
  pincode: string | null;
  ward: string | null;
  district: string | null;
}

export class AuthorizationError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
    this.name = 'AuthorizationError';
  }
}

async function authenticatedUserId(
  url: string,
  serviceKey: string,
  token: string,
): Promise<string> {
  const response = await fetch(`${url.replace(/\/$/, '')}/auth/v1/user`, {
    headers: { apikey: serviceKey, Authorization: `Bearer ${token}` },
  });
  if (!response.ok) throw new AuthorizationError(401, 'Authentication required.');
  const user = (await response.json()) as { id?: unknown };
  if (typeof user.id !== 'string') throw new AuthorizationError(401, 'Authentication required.');
  return user.id;
}

export async function getAuthorizedCall(
  db: SupabaseRest,
  request: Request,
  callId: string,
  config: { supabaseUrl: string; serviceKey: string },
): Promise<HealthCallContext> {
  if (!/^[0-9a-f-]{36}$/i.test(callId)) throw new AuthorizationError(400, 'Invalid call id.');
  const token = request.headers.get('authorization')?.replace(/^Bearer\s+/i, '') ?? '';
  if (!token) throw new AuthorizationError(401, 'Authentication required.');
  const isService = token === config.serviceKey;
  const userId = isService
    ? undefined
    : await authenticatedUserId(config.supabaseUrl, config.serviceKey, token);
  const filters: Record<string, string> = {
    id: `eq.${callId}`,
    status: 'eq.active',
    select: 'id,call_sid,contact_id,user_id,consent_status,recording_sid,status',
  };
  if (userId) filters.user_id = `eq.${userId}`;
  const call = await db.selectOne<CallRow>('calls', filters);
  if (!call) throw new AuthorizationError(404, 'Active call was not found.');
  let contact: ContactRow | null = null;
  if (call.contact_id) {
    contact = await db.selectOne<ContactRow>('contacts', {
      id: `eq.${call.contact_id}`,
      user_id: `eq.${call.user_id}`,
      select: 'pincode,ward,district',
    });
  }
  return {
    id: call.id,
    callSid: call.call_sid ?? undefined,
    userId: call.user_id,
    consentStatus: call.consent_status,
    recordingSid: call.recording_sid ?? undefined,
    pincode: contact?.pincode ?? undefined,
    ward: contact?.ward ?? undefined,
    district: contact?.district ?? undefined,
  };
}

export async function getRequestUserId(
  request: Request,
  config: { supabaseUrl: string; serviceKey: string },
): Promise<string> {
  const token = request.headers.get('authorization')?.replace(/^Bearer\s+/i, '') ?? '';
  if (!token || token === config.serviceKey)
    throw new AuthorizationError(401, 'User authentication required.');
  return await authenticatedUserId(config.supabaseUrl, config.serviceKey, token);
}
