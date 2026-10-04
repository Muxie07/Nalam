import { runtimeEnv } from './env.ts';
import { AuthorizationError } from './authorization.ts';
import { logGate } from './logger.ts';

interface DenoHttpRuntime {
  serve(handler: (request: Request) => Response | Promise<Response>): void;
}

export function jsonResponse(body: unknown, status = 200, request?: Request): Response {
  const origin = request?.headers.get('origin');
  const allowedOrigin = runtimeEnv().get('DASHBOARD_ORIGIN') ?? 'http://localhost:5173';
  const headers = new Headers({ 'Content-Type': 'application/json; charset=utf-8' });
  if (origin && origin === allowedOrigin) {
    headers.set('Access-Control-Allow-Origin', origin);
    headers.set('Vary', 'Origin');
    headers.set('Access-Control-Allow-Headers', 'authorization, apikey, content-type');
    headers.set('Access-Control-Allow-Methods', 'POST, OPTIONS');
  }
  return new Response(JSON.stringify(body), { status, headers });
}

export function serveEdge(handler: (request: Request) => Promise<Response>): void {
  const deno = (globalThis as unknown as { Deno?: DenoHttpRuntime }).Deno;
  if (!deno) throw new Error('This edge function must run in Deno.');
  deno.serve(async (request) => {
    if (request.method === 'OPTIONS') return jsonResponse({ ok: true }, 200, request);
    if (request.method !== 'POST')
      return jsonResponse({ error: 'method_not_allowed' }, 405, request);
    const origin = request.headers.get('origin');
    const allowedOrigin = runtimeEnv().get('DASHBOARD_ORIGIN') ?? 'http://localhost:5173';
    if (origin && origin !== allowedOrigin)
      return jsonResponse({ error: 'origin_not_allowed' }, 403);
    try {
      return await handler(request);
    } catch (error) {
      if (error instanceof AuthorizationError) {
        return jsonResponse(
          { error: error.status === 404 ? 'not_found' : 'not_authorized' },
          error.status,
          request,
        );
      }
      const sessionId = crypto.randomUUID();
      logGate('error', {
        session_id: sessionId,
        gate: 'edge.request',
        status: 'failed',
        reason: 'request_failed',
      });
      return jsonResponse({ error: 'request_failed' }, 500, request);
    }
  });
}
