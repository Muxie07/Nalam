import { createServer } from 'node:http';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import process from 'node:process';
import { WebSocket as WebSocketClient, WebSocketServer } from 'ws';
import { isValidGeminiApiKey } from '../supabase/functions/_shared/env.ts';
import { attachLocalVoiceTestSession } from './voice-test-core.ts';

const allowedOrigins = new Set(['http://localhost:5173', 'http://127.0.0.1:5173']);
const port = Number(process.env.VOICE_TEST_PORT ?? 8787);

const httpServer = createServer((request, response) => {
  const origin = request.headers.origin ?? '';
  if (!allowedOrigins.has(origin)) {
    response.writeHead(403, { 'Content-Type': 'application/json' });
    response.end(JSON.stringify({ error: 'origin_not_allowed' }));
    return;
  }
  response.setHeader('Access-Control-Allow-Origin', origin);
  response.setHeader('Vary', 'Origin');
  response.setHeader('Content-Type', 'application/json');
  if (request.method === 'OPTIONS') {
    response.writeHead(204, { 'Access-Control-Allow-Methods': 'GET, OPTIONS' });
    response.end();
    return;
  }
  if (request.method !== 'GET' || request.url !== '/health') {
    response.writeHead(404);
    response.end(JSON.stringify({ error: 'not_found' }));
    return;
  }
  const apiKey = serverValue('GEMINI_API_KEY');
  const modelName = serverValue('GEMINI_MODEL') || 'gemini-3.8-live';
  const validKey = isValidGeminiApiKey(apiKey);
  response.writeHead(validKey ? 200 : 503);
  response.end(
    JSON.stringify({
      ready: validKey,
      model: modelName,
      ...(validKey ? {} : { code: apiKey ? 'invalid_api_key_format' : 'missing_api_key' }),
    }),
  );
});

const webSocketServer = new WebSocketServer({ noServer: true, maxPayload: 64 * 1024 });
httpServer.on('upgrade', (request, socket, head) => {
  const origin = request.headers.origin ?? '';
  if (request.url !== '/voice-test' || !allowedOrigins.has(origin)) {
    socket.write('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n');
    socket.destroy();
    return;
  }
  webSocketServer.handleUpgrade(request, socket, head, (browserSocket) => {
    webSocketServer.emit('connection', browserSocket, request);
  });
});

webSocketServer.on('connection', (browserSocket) => {
  const apiKey = serverValue('GEMINI_API_KEY');
  const modelName = serverValue('GEMINI_MODEL') || 'gemini-3.8-live';
  attachLocalVoiceTestSession(browserSocket, {
    apiKey,
    modelName,
    voice: serverValue('GEMINI_VOICE') || 'Aoede',
    connectModel: (url) => new WebSocketClient(url),
  });
});

httpServer.listen(port, '127.0.0.1', () => {
  console.info(`NALAM local voice test backend listening at http://127.0.0.1:${port}`);
  console.info('Gemini credentials are read server-side and are never sent to the browser.');
});

function serverValue(name: string): string | undefined {
  const fromProcess = process.env[name]?.trim();
  if (fromProcess) return fromProcess;
  try {
    const contents = readFileSync(resolve(process.cwd(), 'supabase/functions/.env'), 'utf8');
    const line = contents.split(/\r?\n/).find((entry) => {
      const assignment = entry.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=/);
      return assignment?.[1] === name;
    });
    if (!line) return undefined;
    const rawValue = line.slice(line.indexOf('=') + 1).trim();
    const quoted = rawValue.match(/^(?:"([\s\S]*)"|'([\s\S]*)')$/);
    if (quoted) return (quoted[1] ?? quoted[2] ?? '').trim() || undefined;
    return rawValue.replace(/\s+#.*$/, '').trim() || undefined;
  } catch {
    return undefined;
  }
}

process.once('SIGINT', () => {
  for (const socket of webSocketServer.clients) socket.close(1001, 'server stopping');
  webSocketServer.close();
  httpServer.close(() => process.exit(0));
});
