/** Node HTTP/WebSocket host for the browser voice relay (local development and tests). */
import { createServer } from 'node:http';
import { WebSocket, WebSocketServer } from 'ws';
import {
  handleWebVoiceSocket,
  type WebVoiceDependencies,
  type WebVoiceSocket,
} from '../supabase/functions/_shared/web-voice-core.ts';

import {
  createGeminiAgentSocket,
  geminiLiveUrl,
  type RawSocket,
} from '../supabase/functions/_shared/gemini-live-adapter.ts';
import { isValidGeminiApiKey } from '../supabase/functions/_shared/env.ts';

export const DEEPGRAM_AGENT_URL = 'wss://agent.deepgram.com/v1/agent/converse';

/** Server-side Gemini Live session; the key is used only in this server-to-Google URL. */
export function connectGeminiAgent(
  apiKey: string | undefined,
  log?: (event: string, fields?: Record<string, unknown>) => void,
  trace?: (fields: string[]) => void,
): WebVoiceSocket {
  if (!isValidGeminiApiKey(apiKey)) throw new Error('GEMINI_API_KEY not found or malformed');
  const raw = new WebSocket(geminiLiveUrl(apiKey)) as unknown as RawSocket;
  return createGeminiAgentSocket(raw, { log, trace });
}

/** ["token", key] subprotocol authentication, verified live against the Voice Agent. */
export function connectDeepgramAgent(apiKey: string | undefined): WebVoiceSocket {
  if (!apiKey) throw new Error('DEEPGRAM_API_KEY not found');
  return new WebSocket(DEEPGRAM_AGENT_URL, ['token', apiKey]) as unknown as WebVoiceSocket;
}

export interface WebVoiceHostOptions {
  port: number;
  allowedOrigins: ReadonlySet<string>;
  dependencies: WebVoiceDependencies;
  health?: () => Record<string, unknown>;
}

export async function startWebVoiceHost(options: WebVoiceHostOptions) {
  const http = createServer((request, response) => {
    const origin = request.headers.origin;
    if (origin && !options.allowedOrigins.has(origin)) {
      response.writeHead(403).end();
      return;
    }
    if (origin) {
      response.setHeader('Access-Control-Allow-Origin', origin);
      response.setHeader('Vary', 'Origin');
    }
    if (request.method !== 'GET' || request.url !== '/health') {
      response.writeHead(404).end();
      return;
    }
    response.writeHead(200, { 'Content-Type': 'application/json' });
    response.end(JSON.stringify(options.health?.() ?? { ready: true }));
  });
  const sockets = new WebSocketServer({ noServer: true, maxPayload: 16 * 1024 });
  http.on('upgrade', (request, socket, head) => {
    // Browsers always send Origin on WebSocket upgrades; anything else is refused.
    const origin = request.headers.origin ?? '';
    if (request.url !== '/web-voice' || !options.allowedOrigins.has(origin)) {
      socket.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n');
      return;
    }
    sockets.handleUpgrade(request, socket, head, (browser) => {
      handleWebVoiceSocket(browser as unknown as WebVoiceSocket, options.dependencies);
    });
  });
  await new Promise<void>((resolve, reject) => {
    http.once('error', reject);
    http.listen(options.port, '127.0.0.1', () => resolve());
  });
  const address = http.address();
  if (!address || typeof address === 'string') throw new Error('Host did not bind.');
  return {
    port: address.port,
    async close() {
      for (const client of sockets.clients) client.close(1001, 'server stopping');
      sockets.close();
      await new Promise<void>((resolve) => http.close(() => resolve()));
    },
  };
}
