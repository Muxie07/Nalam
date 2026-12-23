/**
 * Phone relay load test (local only, never part of `npm run verify`).
 *
 *   npx tsx scripts/load-test/run.ts [--levels 1,2,4,8,16,32] [--seconds 30]
 *                                    [--modes off,rnnoise] [--pin-core] [--out file.json]
 *
 * Starts the real phone-stream relay under Deno (scripts/load-test/relay-entry.ts) against a fake
 * Gemini Live server and a fake Supabase REST API, then opens N fake Twilio media streams that
 * send 20 ms mu-law frames on a fixed clock, like Twilio does. Each call alternates agent speech
 * (fake Gemini streams 24 kHz PCM in 40 ms chunks, at real time) and caller speech (recorded
 * Tamil speech from voice-samples/ over low background noise). Nothing leaves 127.0.0.1: no Twilio, no
 * Gemini, no Supabase, no cost.
 *
 * Per level it reports relay CPU (% of one core), memory, event-loop lag, agent-audio latency
 * (fake Gemini chunk sent -> Twilio media received), caller-audio gaps at Gemini, caller speech
 * onset latency, first-audio latency (Twilio start -> recorded "Hello?") and dropped streams.
 * The harness's own clock lag is reported too, so a saturated harness is not blamed on the relay.
 */
import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { readFileSync, writeFileSync } from 'node:fs';
import { cpus } from 'node:os';
import { WebSocket, WebSocketServer } from 'ws';
import { encodeMulaw } from '../../supabase/functions/_shared/audio';
import { signStreamCall, signStreamToken } from '../../supabase/functions/_shared/security';

// ---------- options ----------
const args = new Map<string, string>();
for (let i = 2; i < process.argv.length; i += 1) {
  const key = process.argv[i].replace(/^--/, '');
  const next = process.argv[i + 1];
  if (next && !next.startsWith('--')) {
    args.set(key, next);
    i += 1;
  } else args.set(key, 'true');
}
const LEVELS = (args.get('levels') ?? '1,2,4,8,16,32').split(',').map(Number);
const SECONDS = Number(args.get('seconds') ?? '30');
const MODES = (args.get('modes') ?? 'off,rnnoise').split(',') as Array<'off' | 'rnnoise'>;
const PIN_CORE = args.get('pin-core') === 'true';
const OUT = args.get('out');
/** Calls start this far apart, as a dialler would place them. */
const STAGGER_MS = 150;
/** Measurements ignore the setup of the last call plus this settle time. */
const WARMUP_MS = 4_000;
const SECRET = 'load-test-signing-secret-not-real';
const USER = '11111111-1111-4111-8111-111111111111';

// ---------- small helpers ----------
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const pct = (values: number[], p: number) => {
  if (!values.length) return NaN;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.floor((p / 100) * sorted.length))];
};
const round = (value: number, digits = 1) =>
  Number.isFinite(value) ? Number(value.toFixed(digits)) : null;
/** Letters only: the relay strips digits from names before they reach the model. */
const tag = (n: number) =>
  `Zqx${String.fromCharCode(97 + Math.floor(n / 26))}${String.fromCharCode(97 + (n % 26))}`;
const uuid = (n: number) => `75b6ac8e-64ec-4a60-a56b-${String(n).padStart(12, '0')}`;

// ---------- audio fixtures ----------
/** Recorded Tamil speech (voice-samples/, 24 kHz mono PCM16) brought to 8 kHz by averaging. */
const VOICES = ['Kore', 'Puck', 'Charon', 'Aoede', 'Leda', 'Umbriel', 'Despina', 'Achird'];
function speech8k(name: string): Int16Array {
  const wav = readFileSync(`voice-samples/${name}.wav`);
  let at = 12;
  while (at < wav.length - 8 && wav.toString('ascii', at, at + 4) !== 'data')
    at += 8 + wav.readUInt32LE(at + 4);
  const start = at + 8;
  const count = Math.floor(Math.min(wav.readUInt32LE(at + 4), wav.length - start) / 6);
  const out = new Int16Array(count);
  for (let i = 0; i < count; i += 1)
    out[i] = Math.round(
      (wav.readInt16LE(start + i * 6) +
        wav.readInt16LE(start + i * 6 + 2) +
        wav.readInt16LE(start + i * 6 + 4)) /
        3,
    );
  // Start at the first clearly voiced 20 ms, so "speech onset" is a known frame.
  for (let f = 0; f + 160 <= out.length; f += 160) {
    let sum = 0;
    for (let i = f; i < f + 160; i += 1) sum += out[i] ** 2;
    if (Math.sqrt(sum / 160) > 1_500) return out.subarray(f);
  }
  return out;
}

/**
 * 10 s of caller audio, 500 frames of 20 ms: 2 s of recorded speech starting at 2.5 s of every
 * 5 s, over a low background noise that never stops (RNNoise processes every frame).
 */
function callerFrames(seed: number): { frames: string[]; loudStarts: Set<number> } {
  const voice = speech8k(VOICES[seed % VOICES.length]);
  const frames: string[] = [];
  const loudStarts = new Set<number>();
  let random = seed * 9301 + 49297;
  const noise = () => {
    random = (random * 9301 + 49297) % 233280;
    return random / 233280 - 0.5;
  };
  for (let f = 0; f < 500; f += 1) {
    const pcm = new Int16Array(160);
    const cycleMs = (f * 20) % 5_000;
    const speaking = cycleMs >= 2_500 && cycleMs < 4_500;
    if (speaking && cycleMs === 2_500) loudStarts.add(f);
    const offset = ((cycleMs - 2_500) / 20) * 160;
    for (let i = 0; i < 160; i += 1) {
      let sample = noise() * 400; // background, RMS ~115
      if (speaking) sample += voice[(offset + i) % voice.length];
      pcm[i] = Math.max(-32768, Math.min(32767, Math.round(sample)));
    }
    frames.push(Buffer.from(encodeMulaw(pcm)).toString('base64'));
  }
  return { frames, loudStarts };
}
/** 40 ms of 24 kHz PCM16 agent speech (a 180 Hz tone): 960 samples, 1,920 bytes. */
const AGENT_CHUNK = (() => {
  const pcm = Buffer.alloc(1_920);
  for (let i = 0; i < 960; i += 1)
    pcm.writeInt16LE(Math.round(Math.sin((2 * Math.PI * 180 * i) / 24_000) * 6_000), i * 2);
  return pcm.toString('base64');
})();
const pcmRms = (base64: string) => {
  const bytes = Buffer.from(base64, 'base64');
  let sum = 0;
  const count = Math.floor(bytes.length / 2);
  for (let i = 0; i < count; i += 1) sum += bytes.readInt16LE(i * 2) ** 2;
  return Math.sqrt(sum / Math.max(1, count));
};

// ---------- per-call measurement state ----------
interface CallState {
  n: number;
  callId: string;
  startSentAt: number;
  helloAt?: number;
  setupAt?: number;
  /** Fake Gemini send times of agent chunks not yet seen at Twilio. */
  agentSent: number[];
  agentLatency: number[];
  /** Twilio send time of the first loud frame of each utterance, awaiting detection at Gemini. */
  onsetSentAt?: number;
  onsetLatency: number[];
  geminiAudioAt: number[];
  callerFramesSent: number;
  callerMessages: number;
  closedEarly: boolean;
  closeCode?: number;
  gemini?: WebSocket;
  twilio?: WebSocket;
  frameIndex: number;
}
let calls = new Map<string, CallState>();
const byTag = new Map<string, CallState>();

// ---------- fake Supabase REST ----------
type Row = Record<string, unknown>;
const tables: Record<string, Row[]> = {
  calls: [],
  contacts: [],
  settings: [{ user_id: USER, call_time_limit_seconds: 240 }],
};
function rest(request: IncomingMessage, response: ServerResponse) {
  let body = '';
  request.on('data', (chunk) => (body += chunk));
  request.on('end', () => {
    const url = new URL(request.url ?? '/', 'http://127.0.0.1');
    const parts = url.pathname.split('/').filter(Boolean); // rest, v1, table | rpc, name
    const send = (status: number, value?: unknown) => {
      response.writeHead(status, { 'content-type': 'application/json' });
      response.end(value === undefined ? undefined : JSON.stringify(value));
    };
    if (parts[2] === 'rpc')
      return send(200, parts[3] === 'heartbeat_outbound_call_slot' ? true : null);
    const rows = (tables[parts[2]] ??= []);
    const matches = (row: Row) =>
      [...url.searchParams].every(([key, filter]) => {
        if (['select', 'limit', 'order', 'on_conflict', 'offset'].includes(key)) return true;
        if (filter === 'is.null') return row[key] == null;
        return String(row[key]) === filter.replace(/^eq\./, '');
      });
    if (request.method === 'GET') return send(200, rows.filter(matches));
    if (request.method === 'PATCH') {
      const patch = JSON.parse(body || '{}') as Row;
      for (const row of rows.filter(matches)) Object.assign(row, patch);
      return send(204);
    }
    if (request.method === 'DELETE') return send(204);
    const inserted = JSON.parse(body || '{}') as Row | Row[];
    const list = Array.isArray(inserted) ? inserted : [inserted];
    for (const row of list) rows.push({ id: `${parts[2]}-${rows.length + 1}`, ...row });
    return send(201, list);
  });
}

// ---------- fake Gemini Live ----------
function handleGemini(socket: WebSocket) {
  let call: CallState | undefined;
  let timer: NodeJS.Timeout | undefined;
  let lastAudioRms = 0;
  socket.on('message', (data) => {
    const text = data.toString();
    if (!call && text.includes('"setup"')) {
      const match = /Zqx[a-z]{2}/.exec(text);
      call = match ? byTag.get(match[0]) : undefined;
      if (call) {
        call.setupAt = Date.now();
        call.gemini = socket;
      }
      socket.send(JSON.stringify({ setupComplete: {} }));
      // Conversation clock: agent speaks 0-2 s of every 5 s, then hears the caller.
      let tick = 0;
      timer = setInterval(() => {
        const ms = (tick * 40) % 5_000;
        tick += 1;
        if (socket.readyState !== WebSocket.OPEN) return;
        if (ms < 2_000) {
          call?.agentSent.push(Date.now());
          socket.send(
            JSON.stringify({
              serverContent: {
                modelTurn: {
                  parts: [{ inlineData: { mimeType: 'audio/pcm;rate=24000', data: AGENT_CHUNK } }],
                },
                ...(ms === 0
                  ? {
                      outputTranscription: {
                        text: 'வணக்கம், உங்க வீட்டுல யாருக்காவது காய்ச்சல் இருக்கா?',
                      },
                    }
                  : {}),
              },
            }),
          );
        } else if (ms === 2_000) {
          socket.send(JSON.stringify({ serverContent: { turnComplete: true } }));
        } else if (ms === 4_600) {
          socket.send(
            JSON.stringify({
              serverContent: {
                inputTranscription: { text: 'இல்லைங்க, எல்லாரும் நல்லா இருக்காங்க' },
              },
            }),
          );
        }
      }, 40);
      return;
    }
    if (!call || !text.includes('"realtimeInput"') || !text.includes('"audio"')) return;
    const now = Date.now();
    call.callerMessages += 1;
    call.geminiAudioAt.push(now);
    const payload = /"data":"([^"]+)"/.exec(text)?.[1];
    if (!payload) return;
    const rms = pcmRms(payload);
    if (call.onsetSentAt && rms > 1_000 && lastAudioRms <= 1_000) {
      call.onsetLatency.push(now - call.onsetSentAt);
      call.onsetSentAt = undefined;
    }
    lastAudioRms = rms;
  });
  socket.on('close', () => timer && clearInterval(timer));
}

// ---------- relay process ----------
async function startRelay(
  mode: 'off' | 'rnnoise',
  geminiUrl: string,
  restUrl: string,
  port: number,
) {
  const env: NodeJS.ProcessEnv = {
    PATH: process.env.PATH,
    SystemRoot: process.env.SystemRoot,
    DENO_DIR: process.env.DENO_DIR,
    LOCALAPPDATA: process.env.LOCALAPPDATA,
    USERPROFILE: process.env.USERPROFILE,
    LOADTEST_FAKE_GEMINI_URL: geminiUrl,
    LOADTEST_RELAY_PORT: String(port),
    TELEPHONY_ENABLED: 'true',
    MOCK_MODE: 'true', // hang-up requests to Twilio are skipped
    SUPABASE_URL: restUrl,
    SUPABASE_SERVICE_ROLE_KEY: 'load-test-service-key-not-real',
    STREAM_SIGNING_SECRET: SECRET,
    GEMINI_API_KEY: 'load-test-fake-gemini-key-0000',
    PHONE_STREAM_MAX_SECONDS: '300',
    CALL_TIME_LIMIT_SECONDS: '240',
    ...(mode === 'rnnoise' ? { NOISE_SUPPRESSION: 'rnnoise' } : {}),
  };
  const child = spawn(
    'deno',
    [
      'run',
      '--allow-net',
      '--allow-env',
      '--allow-read',
      '--node-modules-dir=manual',
      'scripts/load-test/relay-entry.ts',
    ],
    { env, stdio: ['ignore', 'pipe', 'pipe'] },
  );
  let logLines = 0;
  let errors = 0;
  const ready = new Promise<void>((resolve, reject) => {
    const timeout = setTimeout(() => reject(new Error('relay did not start in 60 s')), 60_000);
    const onData = (chunk: Buffer) => {
      const text = chunk.toString();
      logLines += text.split('\n').length - 1;
      errors += (text.match(/"level":"error"|\berror\b/gi) ?? []).length;
      if (text.includes('loadtest.listening')) {
        clearTimeout(timeout);
        resolve();
      }
    };
    child.stdout?.on('data', onData);
    child.stderr?.on('data', (chunk: Buffer) => {
      errors += 1;
      if (process.env.LOADTEST_VERBOSE) process.stderr.write(chunk);
      onData(chunk);
    });
    child.once('exit', (code) => reject(new Error(`relay exited early with code ${code}`)));
  });
  await ready;
  if (PIN_CORE && process.platform === 'win32' && child.pid) {
    // One logical core, so the relay cannot borrow a second core for GC or WASM: closer to 1 vCPU.
    spawnSync('powershell', [
      '-NoProfile',
      '-Command',
      `(Get-Process -Id ${child.pid}).ProcessorAffinity = 1`,
    ]);
  }
  return { child, logs: () => ({ logLines, errors }) };
}

async function relayMetrics(port: number, reset: boolean) {
  const response = await fetch(
    `http://127.0.0.1:${port}/__loadtest/metrics${reset ? '?reset=1' : ''}`,
  );
  return (await response.json()) as {
    wallMs: number;
    cpuPercentOfOneCore: number;
    rssMb: number;
    heapUsedMb: number;
    loopLagMs: { p50: number; p99: number; max: number; samples: number };
    queueDelayMs: { p50: number; p99: number; max: number };
    refusedFetches: number;
  };
}

// ---------- fake Twilio ----------
async function openCall(n: number, relayUrl: string) {
  const callId = uuid(n);
  const name = `${tag(n)} Kumar`;
  tables.calls.push({
    id: callId,
    user_id: USER,
    status: 'active',
    call_sid: null,
    contact_id: null,
    contact_name: name,
    voice_used: 'Charon',
    consent_status: 'unknown',
    urgent: false,
  });
  const state: CallState = {
    n,
    callId,
    startSentAt: 0,
    agentSent: [],
    agentLatency: [],
    onsetLatency: [],
    geminiAudioAt: [],
    callerFramesSent: 0,
    callerMessages: 0,
    closedEarly: false,
    frameIndex: 0,
  };
  calls.set(callId, state);
  byTag.set(tag(n), state);
  const socket = new WebSocket(relayUrl);
  state.twilio = socket;
  await new Promise<void>((resolve, reject) => {
    socket.once('open', () => resolve());
    socket.once('error', reject);
  });
  socket.on('message', (data) => {
    const message = JSON.parse(data.toString()) as {
      event?: string;
      media?: { payload?: string };
      mark?: { name?: string };
    };
    if (message.event === 'media' && message.media?.payload) {
      const bytes = Buffer.from(message.media.payload, 'base64').length;
      if (!state.helloAt) state.helloAt = Date.now();
      // Agent audio: each 40 ms Gemini chunk becomes one 320-byte media message.
      if (bytes === 320 && state.agentSent.length)
        state.agentLatency.push(Date.now() - state.agentSent.shift()!);
    } else if (message.event === 'mark' && message.mark?.name) {
      // Twilio echoes a mark once the audio before it has played.
      setTimeout(
        () =>
          socket.readyState === WebSocket.OPEN &&
          socket.send(JSON.stringify({ event: 'mark', streamSid: `MZ${n}`, mark: message.mark })),
        200,
      );
    } else if (message.event === 'clear') {
      state.agentSent = [];
    }
  });
  socket.on('close', (code) => {
    if (!stopping.has(callId)) {
      state.closedEarly = true;
      state.closeCode = code;
    }
  });
  state.startSentAt = Date.now();
  socket.send(
    JSON.stringify({
      event: 'start',
      streamSid: `MZ${n}`,
      start: {
        callSid: `CA${String(n).padStart(32, '0')}`,
        streamSid: `MZ${n}`,
        customParameters: {
          callId,
          signature: await signStreamCall(callId, SECRET),
          streamToken: await signStreamToken(callId, SECRET, 600),
        },
      },
    }),
  );
  return state;
}
const stopping = new Set<string>();

/** One clock for all streams: every 20 ms, each live stream sends its next frame. */
function startTwilioClock(fixtures: ReturnType<typeof callerFrames>[]) {
  const harnessLag: number[] = [];
  let next = performance.now() + 20;
  let running = true;
  const loop = () => {
    if (!running) return;
    const now = performance.now();
    harnessLag.push(Math.max(0, now - next));
    // Catch up without bursting: at most one frame per stream per tick.
    next = Math.max(next + 20, now + 1);
    for (const state of calls.values()) {
      const socket = state.twilio;
      if (!socket || socket.readyState !== WebSocket.OPEN || stopping.has(state.callId)) continue;
      const fixture = fixtures[state.n % fixtures.length];
      const index = state.frameIndex % fixture.frames.length;
      if (fixture.loudStarts.has(index)) state.onsetSentAt = Date.now();
      socket.send(
        `{"event":"media","streamSid":"MZ${state.n}","media":{"payload":"${fixture.frames[index]}"}}`,
      );
      state.frameIndex += 1;
      state.callerFramesSent += 1;
    }
    setTimeout(loop, Math.max(0, next - performance.now()));
  };
  setTimeout(loop, 20);
  return { stop: () => (running = false), harnessLag };
}

// ---------- one level ----------
async function runLevel(
  mode: 'off' | 'rnnoise',
  level: number,
  relayPort: number,
  fixtures: ReturnType<typeof callerFrames>[],
  base: number,
) {
  calls = new Map();
  byTag.clear();
  stopping.clear();
  tables.calls = [];
  const clock = startTwilioClock(fixtures);
  const relayUrl = `ws://127.0.0.1:${relayPort}/`;
  const states: CallState[] = [];
  for (let i = 0; i < level; i += 1) {
    states.push(await openCall(base + i, relayUrl));
    await sleep(STAGGER_MS);
  }
  await sleep(WARMUP_MS);
  // Measurement window starts now.
  for (const state of states) {
    state.agentLatency = [];
    state.onsetLatency = [];
    state.geminiAudioAt = [];
    state.callerMessages = 0;
    state.callerFramesSent = 0;
  }
  clock.harnessLag.length = 0;
  await relayMetrics(relayPort, true);
  await sleep(SECONDS * 1_000);
  const relay = await relayMetrics(relayPort, true);
  const harnessLag = [...clock.harnessLag];
  for (const state of states) {
    stopping.add(state.callId);
    if (state.twilio?.readyState === WebSocket.OPEN) {
      state.twilio.send(JSON.stringify({ event: 'stop', streamSid: `MZ${state.n}` }));
      state.twilio.close();
    }
  }
  clock.stop();
  // Let the relay save and release every call before the next level.
  await sleep(3_000);
  const after = await relayMetrics(relayPort, true);

  const agent = states.flatMap((s) => s.agentLatency);
  const gaps = states.flatMap((s) =>
    s.geminiAudioAt.slice(1).map((t, i) => t - s.geminiAudioAt[i]),
  );
  const onset = states.flatMap((s) => s.onsetLatency);
  const firstAudio = states.filter((s) => s.helloAt).map((s) => s.helloAt! - s.startSentAt);
  const modelConnect = states.filter((s) => s.setupAt).map((s) => s.setupAt! - s.startSentAt);
  const framesSent = states.reduce((sum, s) => sum + s.callerFramesSent, 0);
  const messages = states.reduce((sum, s) => sum + s.callerMessages, 0);
  const dropped = states.filter((s) => s.closedEarly || !s.setupAt || !s.helloAt).length;
  return {
    mode,
    calls: level,
    relayCpuPercentOfOneCore: round(relay.cpuPercentOfOneCore),
    relayCpuPercentPerCall: round(relay.cpuPercentOfOneCore / level, 2),
    relayRssMb: round(relay.rssMb),
    relayHeapMb: round(relay.heapUsedMb),
    relayRssAfterMb: round(after.rssMb),
    queueDelayP50Ms: round(relay.queueDelayMs.p50, 2),
    queueDelayP99Ms: round(relay.queueDelayMs.p99, 2),
    queueDelayMaxMs: round(relay.queueDelayMs.max, 1),
    timerLagP99Ms: round(relay.loopLagMs.p99),
    timerLagMaxMs: round(relay.loopLagMs.max),
    agentAudioP50Ms: round(pct(agent, 50)),
    agentAudioP99Ms: round(pct(agent, 99)),
    agentAudioLateOver20Ms: agent.length
      ? round((100 * agent.filter((v) => v > 20).length) / agent.length, 2)
      : null,
    callerGapP99Ms: round(pct(gaps, 99)),
    callerGapsOver100Ms: gaps.filter((v) => v > 100).length,
    callerFramesDelivered: framesSent ? round((100 * messages * 2) / framesSent, 1) : null,
    callerOnsetP50Ms: round(pct(onset, 50)),
    callerOnsetP95Ms: round(pct(onset, 95)),
    firstAudioP50Ms: round(pct(firstAudio, 50)),
    firstAudioMaxMs: round(Math.max(...firstAudio)),
    modelConnectP50Ms: round(pct(modelConnect, 50)),
    modelConnectMaxMs: round(Math.max(...modelConnect)),
    droppedStreams: dropped,
    harnessLagP99Ms: round(pct(harnessLag, 99)),
  };
}

// ---------- main ----------
async function main() {
  const restServer = createServer(rest);
  await new Promise<void>((resolve) => restServer.listen(0, '127.0.0.1', resolve));
  const restPort = (restServer.address() as { port: number }).port;
  const gemini = new WebSocketServer({ port: 0, host: '127.0.0.1' });
  await new Promise<void>((resolve) => gemini.once('listening', resolve));
  gemini.on('connection', handleGemini);
  const geminiUrl = `ws://127.0.0.1:${(gemini.address() as { port: number }).port}`;
  const fixtures = Array.from({ length: 8 }, (_, i) => callerFrames(i + 1));
  const results: Array<Record<string, unknown>> = [];
  console.log(
    `CPU: ${cpus()[0]?.model} (${cpus().length} logical cores); pin-core=${PIN_CORE}; ${SECONDS}s per level`,
  );
  let base = 0;
  for (const mode of MODES) {
    const port = 18_000 + Math.floor(Math.random() * 1_000);
    const relay = await startRelay(mode, geminiUrl, `http://127.0.0.1:${restPort}`, port);
    try {
      for (const level of LEVELS) {
        const row = await runLevel(mode, level, port, fixtures, base);
        base += level;
        row.relayLogLines = relay.logs().logLines;
        results.push(row);
        console.log(JSON.stringify(row));
      }
    } finally {
      relay.child.kill();
    }
  }
  for (const client of gemini.clients) client.terminate();
  gemini.close();
  restServer.close();
  if (OUT)
    writeFileSync(
      OUT,
      `${JSON.stringify({ cpu: cpus()[0]?.model, cores: cpus().length, pinCore: PIN_CORE, secondsPerLevel: SECONDS, ranAt: new Date().toISOString(), results }, null, 2)}\n`,
    );
}

main().catch((error: unknown) => {
  console.error(error);
  process.exit(1);
});
