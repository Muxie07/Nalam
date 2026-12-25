/**
 * Load-test entry for the phone relay. Runs the real supabase/functions/phone-stream/index.ts,
 * unchanged, under plain Deno (as the Cloud Run container does), with three additions:
 *
 * 1. Network guard: the Gemini Live WebSocket is redirected to the local fake Gemini server
 *    (LOADTEST_FAKE_GEMINI_URL); any other non-local WebSocket or fetch is refused. No request
 *    can reach Google, Twilio or Supabase.
 * 2. Deno.serve is given the port LOADTEST_RELAY_PORT.
 * 3. GET /__loadtest/metrics returns process CPU time, memory and event-loop lag since the last
 *    `?reset=1`, so the harness can measure each concurrency level separately.
 *
 * Started by scripts/load-test/run.ts; not part of `npm run verify`.
 */
import process from 'node:process';

const fakeGemini = Deno.env.get('LOADTEST_FAKE_GEMINI_URL') ?? '';
const port = Number(Deno.env.get('LOADTEST_RELAY_PORT') ?? '0');
if (!fakeGemini.startsWith('ws://127.0.0.1:') || !port)
  throw new Error(
    'LOADTEST_FAKE_GEMINI_URL (ws://127.0.0.1:...) and LOADTEST_RELAY_PORT are required.',
  );

const isLocal = (url: string) => /^(ws|http)s?:\/\/(127\.0\.0\.1|localhost)(:\d+)?\//.test(url);

// 1. Network guard.
const RealWebSocket = globalThis.WebSocket;
class GuardedWebSocket extends RealWebSocket {
  constructor(url: string | URL, protocols?: string | string[]) {
    const target = String(url);
    if (target.startsWith('wss://generativelanguage.googleapis.com/')) super(fakeGemini, protocols);
    else if (isLocal(target)) super(target, protocols);
    else throw new Error(`load test: refused WebSocket to ${new URL(target).host}`);
  }
}
globalThis.WebSocket = GuardedWebSocket as typeof WebSocket;
const realFetch = globalThis.fetch;
let refusedFetches = 0;
globalThis.fetch = ((input: string | URL | Request, init?: RequestInit) => {
  const url = input instanceof Request ? input.url : String(input);
  if (isLocal(url)) return realFetch(input, init);
  // The post-call Tamil translation (Gemini REST) lands here: it fails, as it may in production,
  // and the relay saves the original transcript instead.
  refusedFetches += 1;
  return Promise.resolve(new Response('load test: no external requests', { status: 503 }));
}) as typeof fetch;

// 3. Metrics, sampled every 20 ms (the Twilio frame period):
//    - queue delay: a message posted to a MessageChannel waits behind every task already queued
//      (socket messages, timers), so this is how late a Twilio frame would be handled. It is not
//      limited by the timer resolution (~15.6 ms on Windows).
//    - timer lag: how late a 20 ms interval fires; includes the OS timer resolution.
const LAG_TICK_MS = 20;
let lags: number[] = [];
let queueDelays: number[] = [];
const channel = new MessageChannel();
channel.port2.onmessage = (event: MessageEvent<number>) =>
  queueDelays.push(performance.now() - event.data);
let expected = performance.now() + LAG_TICK_MS;
setInterval(() => {
  const now = performance.now();
  lags.push(Math.max(0, now - expected));
  expected = now + LAG_TICK_MS;
  channel.port1.postMessage(performance.now());
}, LAG_TICK_MS);
let windowStart = performance.now();
let cpuStart = process.cpuUsage();

function percentile(sorted: number[], p: number): number {
  if (!sorted.length) return 0;
  return sorted[Math.min(sorted.length - 1, Math.floor((p / 100) * sorted.length))];
}

function metrics(reset: boolean) {
  const cpu = process.cpuUsage(cpuStart);
  const wallMs = performance.now() - windowStart;
  const sorted = [...lags].sort((a, b) => a - b);
  const queue = [...queueDelays].sort((a, b) => a - b);
  const memory = Deno.memoryUsage();
  const body = {
    wallMs,
    cpuUserMs: cpu.user / 1_000,
    cpuSystemMs: cpu.system / 1_000,
    cpuPercentOfOneCore: (100 * (cpu.user + cpu.system)) / 1_000 / wallMs,
    rssMb: memory.rss / 1_048_576,
    heapUsedMb: memory.heapUsed / 1_048_576,
    loopLagMs: {
      p50: percentile(sorted, 50),
      p99: percentile(sorted, 99),
      max: sorted.at(-1) ?? 0,
      samples: sorted.length,
    },
    queueDelayMs: {
      p50: percentile(queue, 50),
      p99: percentile(queue, 99),
      max: queue.at(-1) ?? 0,
    },
    refusedFetches,
  };
  if (reset) {
    lags = [];
    queueDelays = [];
    windowStart = performance.now();
    cpuStart = process.cpuUsage();
  }
  return body;
}

// 2. Port and the metrics route, around the relay's own handler.
type Handler = (request: Request) => Response | Promise<Response>;
const realServe = Deno.serve.bind(Deno) as (
  options: Deno.ServeTcpOptions,
  handler: Handler,
) => unknown;
(Deno as unknown as { serve: (handler: Handler) => unknown }).serve = (handler: Handler) =>
  realServe(
    {
      port,
      hostname: '127.0.0.1',
      onListen: () => console.info(JSON.stringify({ gate: 'loadtest.listening', port })),
    },
    (request) => {
      const url = new URL(request.url);
      if (url.pathname === '/__loadtest/metrics')
        return Response.json(metrics(url.searchParams.get('reset') === '1'));
      return handler(request);
    },
  );

await import('../../supabase/functions/phone-stream/index.ts');
