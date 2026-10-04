import { getAuthorizedCall } from '../_shared/authorization.ts';
import { SupabaseRest } from '../_shared/database.ts';
import { runtimeEnv } from '../_shared/env.ts';
import { jsonResponse, serveEdge } from '../_shared/http.ts';
import { findFacilityTool } from '../_shared/health-tools.ts';
import { SupabaseHealthToolRepository } from '../_shared/health-repository.ts';

const env = runtimeEnv();
const supabaseUrl = env.get('SUPABASE_URL') ?? '';
const serviceKey = env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
const db = new SupabaseRest({ url: supabaseUrl, serviceKey });
const repository = new SupabaseHealthToolRepository(db);

serveEdge(async (request) => {
  const input = (await request.json()) as { callId?: unknown; args?: unknown };
  if (typeof input.callId !== 'string')
    return jsonResponse({ found: false, facilities: [] }, 400, request);
  const call = await getAuthorizedCall(db, request, input.callId, { supabaseUrl, serviceKey });
  const args =
    input.args && typeof input.args === 'object' ? (input.args as Record<string, unknown>) : {};
  return jsonResponse(await findFacilityTool(repository, call, args), 200, request);
});
