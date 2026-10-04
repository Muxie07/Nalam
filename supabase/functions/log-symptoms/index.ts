import { getAuthorizedCall } from '../_shared/authorization';
import { SupabaseRest } from '../_shared/database';
import { runtimeEnv } from '../_shared/env';
import { jsonResponse, serveEdge } from '../_shared/http';
import { logSymptomsTool, type SymptomPayload } from '../_shared/health-tools';
import { SupabaseHealthToolRepository } from '../_shared/health-repository';

const env = runtimeEnv();
const supabaseUrl = env.get('SUPABASE_URL') ?? '';
const serviceKey = env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
const db = new SupabaseRest({ url: supabaseUrl, serviceKey });
const repository = new SupabaseHealthToolRepository(db);

serveEdge(async (request) => {
  const input = (await request.json()) as { callId?: unknown; args?: unknown };
  if (typeof input.callId !== 'string')
    return jsonResponse({ error: 'invalid_call_id' }, 400, request);
  const call = await getAuthorizedCall(db, request, input.callId, { supabaseUrl, serviceKey });
  const args = input.args && typeof input.args === 'object' ? (input.args as SymptomPayload) : {};
  try {
    return jsonResponse(await logSymptomsTool(repository, call, args), 200, request);
  } catch (error) {
    if (error instanceof TypeError)
      return jsonResponse({ error: 'invalid_symptom_payload' }, 400, request);
    throw error;
  }
});
