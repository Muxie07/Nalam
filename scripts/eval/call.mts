// One simulated phone call against the REAL Gemini Live model.
//
// A fake Twilio media stream (mu-law 8 kHz, real time, playback marks echoed back) drives the
// real phone bridge and the real conversation engine, exactly as the phone-stream function does.
// The caller's lines are spoken by a second Gemini voice (Aoede) and cached in voice-cache/.
// Database tables live in memory; no Twilio, no phone and no real database are touched.
//
// Usage: tsx scripts/eval/call.mts <scenario-id> <scenarios.json> <log-dir>
// Prints one line "RESULT {json}" with what was expected and what was actually saved.
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import process from 'node:process';
import { fileURLToPath, pathToFileURL } from 'node:url';

/* eslint-disable @typescript-eslint/no-explicit-any -- the fake database stores loose rows. */

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '../..');
const cache = join(here, 'voice-cache');
mkdirSync(cache, { recursive: true });
const load = (path: string) => import(pathToFileURL(join(root, path)).href);
const shared = 'supabase/functions/_shared/';
const audio = await load(shared + 'audio.ts');
const { handlePhoneStream } = await load(shared + 'phone-bridge.ts');
const { loadPhoneCall, PhoneCallStore } = await load(shared + 'phone-session.ts');
const { SupabaseRest } = await load(shared + 'database.ts');
const { buildGeminiLiveSetup, withoutOpening } = await load(shared + 'gemini-live-settings.ts');
const { HELLO_CLIP_BASE64 } = await load(shared + 'hello-clip.ts');
const { GeminiTranscriptTranslator } = await load(shared + 'transcript-translator.ts');
const { StaticFacilityDirectory } = await load(shared + 'hospital-finder.ts');
const { createHospitalFinder } = await load(shared + 'hospital-finder-setup.ts');
const { createGeminiAgentSocket, geminiLiveUrl } = await load(shared + 'gemini-live-adapter.ts');

/** The key comes from the environment or the local functions .env; it is never printed. */
function envValue(name: string): string {
  if (process.env[name]) return process.env[name]!;
  const file = join(root, 'supabase/functions/.env');
  const line = existsSync(file)
    ? readFileSync(file, 'utf8')
        .split(/\r?\n/)
        .find((l) => l.startsWith(`${name}=`))
    : undefined;
  if (line)
    return line
      .slice(name.length + 1)
      .trim()
      .replace(/^"|"$/g, '');
  throw new Error(`${name} missing: set it in the environment or supabase/functions/.env`);
}
const geminiKey = envValue('GEMINI_API_KEY');
const model = process.env.WEB_VOICE_GEMINI_MODEL ?? 'gemini-3.8-live';

const [, , name, scenarioFile, logDir] = process.argv;
const scenario = JSON.parse(readFileSync(scenarioFile, 'utf8')).find(
  (x: { id: string }) => x.id === name,
);
if (!scenario) throw new Error(`unknown scenario ${name}`);

/** The caller's line read aloud by a different Gemini voice (24 kHz PCM16). */
function synthesise24k(phrase: string): Promise<Buffer> {
  return new Promise((done, fail) => {
    const ws = new WebSocket(geminiLiveUrl(geminiKey));
    const chunks: Buffer[] = [];
    const timer = setTimeout(() => fail(new Error('caller voice timeout')), 30_000);
    ws.addEventListener('open', () =>
      ws.send(
        JSON.stringify({
          setup: {
            model: `models/${model}`,
            generationConfig: {
              responseModalities: ['AUDIO'],
              speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: 'Aoede' } } },
            },
            systemInstruction: {
              parts: [{ text: 'Read the given line aloud word for word, casually. Add nothing.' }],
            },
          },
        }),
      ),
    );
    ws.addEventListener('message', async (event) => {
      const text =
        typeof event.data === 'string' ? event.data : await new Response(event.data).text();
      const m = JSON.parse(text);
      if (m.setupComplete)
        return void ws.send(JSON.stringify({ realtimeInput: { text: `Read exactly: ${phrase}` } }));
      for (const part of m.serverContent?.modelTurn?.parts ?? [])
        if (part.inlineData?.data) chunks.push(Buffer.from(part.inlineData.data, 'base64'));
      if (m.serverContent?.turnComplete) {
        clearTimeout(timer);
        ws.close();
        done(Buffer.concat(chunks));
      }
    });
    ws.addEventListener('error', () => fail(new Error('caller voice socket error')));
  });
}

/** Cached as 16 kHz PCM16; returned as 8 kHz mu-law, the way a phone line carries it. */
async function callerMulaw(phrase: string): Promise<Uint8Array> {
  const file = join(cache, `${createHash('sha1').update(phrase).digest('hex').slice(0, 12)}.pcm`);
  if (!existsSync(file)) {
    const raw = await synthesise24k(phrase);
    const pcm16k = Buffer.alloc(Math.floor(raw.length / 6) * 4);
    for (let i = 0; i * 6 + 5 < raw.length; i += 1) {
      pcm16k.writeInt16LE(raw.readInt16LE(i * 6), i * 4);
      pcm16k.writeInt16LE(
        Math.trunc((raw.readInt16LE(i * 6 + 2) + raw.readInt16LE(i * 6 + 4)) / 2),
        i * 4 + 2,
      );
    }
    writeFileSync(file, pcm16k);
  }
  const raw = readFileSync(file);
  const pcm8 = new Int16Array(Math.floor(raw.length / 4));
  for (let i = 0; i < pcm8.length; i += 1)
    pcm8[i] = (raw.readInt16LE(i * 4) + raw.readInt16LE(i * 4 + 2)) >> 1;
  if (pcm8.reduce((m, v) => Math.max(m, Math.abs(v)), 0) < 500)
    throw new Error(`caller audio is silent for: ${phrase}`);
  return audio.encodeMulaw(pcm8);
}

// In-memory stand-in for the Supabase REST API (only the filters the phone path uses).
const CALL = '75b6ac8e-64ec-4a60-a56b-d34a87dd0504';
const USER = '11111111-1111-4111-8111-111111111111';
const tables: Record<string, any[]> = {
  calls: [
    {
      id: CALL,
      user_id: USER,
      status: 'active',
      call_sid: null,
      contact_id: 'c1',
      contact_name: 'NALAM Test',
      voice_used: 'Charon',
      consent_status: 'unknown',
      urgent: false,
    },
  ],
  contacts: [{ id: 'c1', user_id: USER, name: 'NALAM Test' }],
  settings: [{ user_id: USER, call_time_limit_seconds: 240 }],
  symptom_reports: [],
  urgent_flags: [],
  call_reports: [],
};
const db = new SupabaseRest({ url: 'https://db.test', serviceKey: 'k' }, (async (
  input: string,
  init: RequestInit = {},
) => {
  const url = new URL(input);
  const rows = (tables[url.pathname.split('/').pop()!] ??= []);
  const match = (row: any) =>
    [...url.searchParams].every(([k, f]) => {
      if (['select', 'limit', 'order', 'on_conflict'].includes(k)) return true;
      if (f === 'is.null') return row[k] == null;
      if (f === 'not.is.null') return row[k] != null;
      return String(row[k]) === f.replace(/^eq\./, '');
    });
  const method = init.method ?? 'GET';
  if (method === 'GET') return Response.json(rows.filter(match));
  const body = JSON.parse(String(init.body));
  if (method === 'PATCH') {
    rows.filter(match).forEach((r) => Object.assign(r, body));
    return new Response(null, { status: 204 });
  }
  rows.push({ id: `row-${rows.length + 1}`, ...body });
  return Response.json([rows.at(-1)], { status: 201 });
}) as typeof fetch);

const turns: string[] = scenario.lines;
const speechFiles: Uint8Array[] = [];
for (const line of turns) speechFiles.push(await callerMulaw(line));

// Optional TV-like background (other voices) looped under the call. NOISE=0.4 = 40% loudness.
const noiseLevel = Number(process.env.NOISE ?? 0);
const TV_LINES = [
  'இன்னைக்கு சென்னையில லேசான மழை பெய்ய வாய்ப்பு இருக்குன்னு வானிலை மையம் சொல்லியிருக்கு',
  'அடுத்ததா விளையாட்டு செய்திகள், இந்திய அணி நேத்து நடந்த போட்டியில வெற்றி பெற்றது',
  'இந்த வாரம் புது படம் ரிலீஸ் ஆகுது, ரசிகர்கள் ரொம்ப ஆர்வமா காத்திருக்காங்க',
  'காய்கறி விலை இன்னைக்கு கொஞ்சம் குறைஞ்சிருக்கு, தக்காளி கிலோ முப்பது ரூபாய்',
];
let background = new Int16Array(0);
if (noiseLevel > 0 && process.env.NOISE_KIND === 'street') {
  // Steady street-like noise (pink noise that swells like passing traffic), as loud as the
  // caller's speech before NOISE scales it. Fixed seed, so every run hears the same noise.
  const speech = speechFiles.flatMap((f) => Array.from(audio.decodeMulaw(f) as Int16Array));
  const voiced = speech.filter((s) => Math.abs(s) > 300);
  const speechRms = Math.sqrt(voiced.reduce((a, s) => a + s * s, 0) / Math.max(1, voiced.length));
  const raw = new Float64Array(8000 * 30);
  let seed = 12345;
  let [b0, b1, b2] = [0, 0, 0];
  for (let i = 0; i < raw.length; i += 1) {
    seed = (seed * 1103515245 + 12345) % 2 ** 31;
    const white = seed / 2 ** 31 - 0.5;
    b0 = 0.99765 * b0 + white * 0.099046;
    b1 = 0.963 * b1 + white * 0.2965164;
    b2 = 0.57 * b2 + white * 1.0526913;
    raw[i] = (b0 + b1 + b2 + white * 0.1848) * (0.7 + 0.3 * Math.sin((2 * Math.PI * i) / 8000 / 6));
  }
  const rawRms = Math.sqrt(raw.reduce((a, s) => a + s * s, 0) / raw.length);
  background = Int16Array.from(raw, (s) => Math.round((s / rawRms) * speechRms));
} else if (noiseLevel > 0) {
  const parts: Int16Array[] = [];
  for (const line of TV_LINES)
    parts.push(audio.decodeMulaw(await callerMulaw(line)), new Int16Array(4000));
  background = new Int16Array(parts.reduce((n, part) => n + part.length, 0));
  let at = 0;
  for (const part of parts) {
    background.set(part, at);
    at += part.length;
  }
}
let bgAt = 0;

// Fake Twilio socket: plays agent audio in real time and echoes marks once "played".
const log: string[] = [`######## phone / ${name}`];
const t0 = Date.now();

/**
 * Timestamps of each stage of a turn ("@<ms> ..." lines), for the latency breakdown: the model's
 * end of turn, tool calls and answers, nudges, and its first audio after each turn.
 */
function timeGemini(raw: WebSocket) {
  const at = (what: string) => log.push(`   @${Date.now() - t0} ${what}`);
  let audioThisTurn = false;
  raw.addEventListener('message', (event) => {
    if (typeof event.data !== 'string' && !(event.data instanceof ArrayBuffer)) return;
    const m = JSON.parse(
      typeof event.data === 'string' ? event.data : Buffer.from(event.data).toString(),
    );
    if (m.voiceActivity?.type) at(`vad ${m.voiceActivity.type}`);
    if (m.toolCall) at(`tool_call ${m.toolCall.functionCalls.map((f: any) => f.name).join('+')}`);
    if (m.serverContent?.modelTurn && !audioThisTurn) {
      audioThisTurn = true;
      at('model_audio');
    }
    if (m.serverContent?.turnComplete || m.serverContent?.interrupted || m.toolCall)
      audioThisTurn = false;
  });
  const send = raw.send.bind(raw);
  raw.send = (data: string) => {
    if (data.includes('"toolResponse"')) at('tool_response');
    else if (data.includes('"audioStreamEnd"')) at('audio_stream_end');
    else if (data.includes('"realtimeInput":{"text"')) at('text_prompt');
    send(data);
  };
}
const listeners: Record<string, Array<(e: { data?: unknown }) => void>> = {};
const emit = (type: string, data?: unknown) => (listeners[type] ?? []).forEach((l) => l({ data }));
const fromTwilio = (m: unknown) => emit('message', JSON.stringify(m));
let twilioOpen = 1;
let playEndsAt = 0;
let lastAudioAt = 0;
let speechEndedAt = 0;
let frames = 0;
let clears = 0;
const delays: number[] = [];
const marks = new Map<string, NodeJS.Timeout>();
const twilio = {
  get readyState() {
    return twilioOpen;
  },
  send(text: string) {
    const m = JSON.parse(text);
    if (m.event === 'media') {
      const bytes = Buffer.from(m.media.payload, 'base64');
      if (bytes.length % 160) log.push(`!! media not frame aligned: ${bytes.length}`);
      const now = Date.now();
      if (now - lastAudioAt > 1500 || !lastAudioAt) log.push(`   audio burst starts t+${now - t0}`);
      frames += bytes.length / 160;
      if (speechEndedAt) {
        delays.push(now - speechEndedAt);
        log.push(`   @${now - t0} reply_audio_to_phone ${now - speechEndedAt}`);
        speechEndedAt = 0;
      }
      lastAudioAt = now;
      playEndsAt = Math.max(playEndsAt, now) + bytes.length / 8;
    } else if (m.event === 'mark') {
      const id = m.mark.name;
      marks.set(
        id,
        setTimeout(
          () => {
            marks.delete(id);
            fromTwilio({ event: 'mark', mark: { name: id } });
          },
          Math.max(0, playEndsAt - Date.now()) + 50,
        ),
      );
    } else if (m.event === 'clear') {
      clears += 1;
      playEndsAt = Date.now();
      for (const [id, timer] of marks) {
        clearTimeout(timer);
        marks.delete(id);
        setTimeout(() => fromTwilio({ event: 'mark', mark: { name: id } }), 5);
      }
    }
  },
  close() {
    if (twilioOpen !== 1) return;
    twilioOpen = 3;
    setTimeout(() => emit('close'), 5);
  },
  addEventListener(type: string, l: (e: { data?: unknown }) => void) {
    (listeners[type] ??= []).push(l);
  },
};

// Same organisation setting as production: none unless EVAL_ORG is given.
const authorizedOrg = process.env.EVAL_ORG || undefined;
const directory = StaticFacilityDirectory.fromDataset(
  readFileSync(join(root, 'research/chennai-facilities/data/chennai_gov_facilities.json'), 'utf8'),
);
// DENOISE=rnnoise: the same RNNoise noise remover the Cloud Run relay uses.
const createDenoiser =
  process.env.DENOISE === 'rnnoise'
    ? await (
        await load(shared + 'denoiser.ts')
      ).loadRnnoise(() => import('@shiguredo/rnnoise-wasm'))
    : undefined;
/**
 * A/B variants tried against the production setup without changing it:
 *   EVAL_LANGUAGE=ta-IN   speechConfig.languageCode (voices otherwise default to en-US)
 *   BLOCKING_TOOLS=1      every tool but end_call BLOCKING, as on 3.8, for models that would
 *                         default to NON_BLOCKING (gemini-live-1, gemini-4-live)
 */
function evalVariant(setup: any) {
  const config = setup.setup;
  if (process.env.EVAL_LANGUAGE)
    config.generationConfig.speechConfig.languageCode = process.env.EVAL_LANGUAGE;
  if (process.env.BLOCKING_TOOLS)
    for (const tool of config.tools[0].functionDeclarations)
      tool.behavior = tool.name === 'end_call' ? 'NON_BLOCKING' : 'BLOCKING';
  return setup;
}

const handle = handlePhoneStream(twilio, {
  openingClip: new Uint8Array(Buffer.from(HELLO_CLIP_BASE64, 'base64')),
  createDenoiser,
  verify: async () => true,
  prepare: async (start: any) => {
    const call = await loadPhoneCall(db, CALL, start.callSid);
    return {
      userId: call.userId,
      recipientName: call.recipientName,
      maxSessionMs: call.maxSessionMs,
      store: new PhoneCallStore(db, call),
      hospitals: createHospitalFinder({ directory }),
      translator: new GeminiTranscriptTranslator(geminiKey),
      connectAgent: () => {
        const raw = new WebSocket(geminiLiveUrl(geminiKey));
        const agent = createGeminiAgentSocket(raw, {
          log: (event: string) => log.push(`   @${Date.now() - t0} adapter ${event}`),
        });
        timeGemini(raw);
        agent.addEventListener('message', (e: { data?: unknown }) => {
          if (typeof e.data !== 'string') return;
          const m = JSON.parse(e.data);
          if (m.type === 'ConversationText')
            log.push(`${m.role === 'user' ? 'HEARD ' : 'AGENT '}: ${m.content}`);
          if (m.type === 'FunctionCallRequest')
            for (const f of m.functions) log.push(`TOOL  : ${f.name} ${f.arguments}`);
        });
        return agent;
      },
      settings: () =>
        evalVariant(
          withoutOpening(
            buildGeminiLiveSetup(
              { model, voice: call.voice },
              { channel: 'phone', recipientName: call.recipientName, authorizedOrg },
            ),
          ),
        ),
    };
  },
  hangup: async () => {
    log.push(`   >> hangup requested at t+${Date.now() - t0}`);
  },
  log: (level: string, f: any) => {
    if (level !== 'info' || /first_audio|end|reply_latency/.test(f.gate))
      log.push(`   [${level}] ${f.gate} ${f.status} ${f.reason ?? ''} t+${Date.now() - t0}`);
  },
});

fromTwilio({
  event: 'start',
  start: { callSid: `CA${'a'.repeat(32)}`, streamSid: 'MZeval', customParameters: {} },
});

// The caller's microphone: silence, their current line, plus optional background.
let speech: Uint8Array | null = null;
let offset = 0;
const mic = setInterval(() => {
  if (twilioOpen !== 1) return;
  const frame = Buffer.alloc(160, 0xff);
  if (speech) {
    frame.set(speech.subarray(offset, offset + 160));
    offset += 160;
    if (offset >= speech.length) {
      speech = null;
      speechEndedAt = Date.now();
      log.push(`   @${speechEndedAt - t0} speech_end`);
    }
  }
  let out = frame;
  if (background.length) {
    const pcm = audio.decodeMulaw(new Uint8Array(frame));
    for (let i = 0; i < pcm.length; i += 1) {
      const mixed = pcm[i] + noiseLevel * background[bgAt];
      pcm[i] = Math.max(-32768, Math.min(32767, Math.round(mixed)));
      bgAt = (bgAt + 1) % background.length;
    }
    out = Buffer.from(audio.encodeMulaw(pcm));
  }
  fromTwilio({ event: 'media', media: { payload: out.toString('base64') } });
}, 20);

// Say the next line once the agent has finished speaking and 1.8 s of quiet has passed.
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
let turn = 0;
await sleep(800);
log.push(`CALLER: ${turns[0]}  (t+${Date.now() - t0})`);
speech = speechFiles[0];
turn = 1;
const deadline = Date.now() + 230_000;
while (twilioOpen === 1 && Date.now() < deadline) {
  await sleep(200);
  const quiet = lastAudioAt && Date.now() > playEndsAt + 1_800 && Date.now() - lastAudioAt > 1_800;
  if (speech || !quiet || turn >= turns.length) {
    if (turn >= turns.length && quiet && Date.now() > playEndsAt + 8_000) {
      fromTwilio({ event: 'stop' });
      break;
    }
    continue;
  }
  log.push(`CALLER: ${turns[turn]}  (t+${Date.now() - t0})`);
  speech = speechFiles[turn];
  offset = 0;
  lastAudioAt = 0;
  turn += 1;
}
await Promise.race([handle.done, sleep(90_000)]);
clearInterval(mic);

delays.sort((a, b) => a - b);
log.push(`audio frames to phone: ${frames} (${(frames * 0.02).toFixed(1)} s), clears: ${clears}`);
const { calls, symptom_reports, urgent_flags, call_reports } = tables;
log.push(`DB calls: ${JSON.stringify(calls[0])}`);
log.push(`DB symptom_reports: ${JSON.stringify(symptom_reports)}`);
log.push(`DB urgent_flags: ${urgent_flags.length}`);
log.push(
  call_reports[0]
    ? `DB call_report summary: ${call_reports[0].summary}\ntranscript:\n${call_reports[0].transcript}`
    : 'DB call_reports: none',
);
mkdirSync(logDir, { recursive: true });
writeFileSync(join(logDir, `${name}.log`), log.join('\n'));
const report = symptom_reports.at(-1);
console.log(
  'RESULT ' +
    JSON.stringify({
      id: name,
      expect: scenario.expect,
      got: {
        consent: calls[0].consent_status,
        fever: report ? report.anyone_with_fever : null,
        days: report?.affected_people?.find((p: any) => p.fever_days != null)?.fever_days ?? null,
        urgent: Boolean(calls[0].urgent || urgent_flags.length),
        area: report?.area ?? null,
        outcome: calls[0].outcome,
      },
      replyMs: delays,
    }),
);
process.exit(0);
