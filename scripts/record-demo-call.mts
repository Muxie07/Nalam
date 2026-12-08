// Records a two-voice demo call for the portfolio: the real conversation engine and Gemini voice,
// with a synthetic caller. Neutral greeting (no organisation, no contact name). Nothing is saved.
// Usage: npx tsx scripts/record-demo-call.mts <out.wav>
import { readFileSync, writeFileSync } from 'node:fs';
import process from 'node:process';
import { WebSocket } from 'ws';
import {
  createGeminiAgentSocket,
  geminiLiveUrl,
} from '../supabase/functions/_shared/gemini-live-adapter.ts';
import { buildGeminiLiveSetup } from '../supabase/functions/_shared/gemini-live-settings.ts';
import { handleWebVoiceSocket } from '../supabase/functions/_shared/web-voice-core.ts';
import { MemoryWebVoiceStore } from '../supabase/functions/_shared/web-voice-store.ts';

const key = readFileSync('supabase/functions/.env', 'utf8')
  .split(/\r?\n/)
  .find((line) => line.startsWith('GEMINI_API_KEY='))!
  .slice('GEMINI_API_KEY='.length)
  .trim()
  .replace(/^"|"$/g, '');
const LINES = [
  'ஹலோ',
  'ஆமா, சொல்லுங்க',
  'நான் அண்ணா நகர்ல இருக்கேன்',
  'சரி, பண்ணிக்கோங்க',
  'ஆமா, என் husband-க்கு fever இருக்கு',
  'நாலு நாளா இருக்கு',
  'இல்ல, அதெல்லாம் இல்ல',
];
const RATE = 24_000;

/** The caller's line, read by a different voice. Returns 24 kHz PCM16. */
function readAloud(phrase: string): Promise<Int16Array> {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(geminiLiveUrl(key));
    const chunks: Buffer[] = [];
    const timer = setTimeout(() => reject(new Error('caller voice timeout')), 30_000);
    ws.on('open', () =>
      ws.send(
        JSON.stringify({
          setup: {
            model: 'models/gemini-3.8-live',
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
    ws.on('message', (data) => {
      const m = JSON.parse(data.toString());
      if (m.setupComplete)
        return void ws.send(JSON.stringify({ realtimeInput: { text: `Read exactly: ${phrase}` } }));
      for (const part of m.serverContent?.modelTurn?.parts ?? [])
        if (part.inlineData?.data) chunks.push(Buffer.from(part.inlineData.data, 'base64'));
      if (m.serverContent?.turnComplete) {
        clearTimeout(timer);
        ws.close();
        const raw = Buffer.concat(chunks);
        resolve(new Int16Array(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.length)));
      }
    });
    ws.on('error', reject);
  });
}

const callerLines: Int16Array[] = [];
for (const line of LINES) callerLines.push(await readAloud(line));

const timeline = new Float32Array(RATE * 240);
let end = 0;
const t0 = Date.now();
const now = () => Math.floor(((Date.now() - t0) / 1000) * RATE);
const place = (pcm: Int16Array, at: number) => {
  for (let i = 0; i < pcm.length && at + i < timeline.length; i += 1) timeline[at + i] += pcm[i];
  end = Math.max(end, at + pcm.length);
};

const listeners: Record<string, Array<(e: { data?: unknown }) => void>> = {};
const emit = (type: string, data?: unknown) => (listeners[type] ?? []).forEach((l) => l({ data }));
let agentUntil = 0;
let heardSinceCaller = false;
let closed = false;
const log: string[] = [];
const socket = {
  readyState: 1,
  send(data: string | Uint8Array) {
    if (typeof data !== 'string') {
      const pcm = new Int16Array(data.buffer.slice(data.byteOffset, data.byteOffset + data.length));
      const at = Math.max(now(), agentUntil);
      place(pcm, at);
      agentUntil = at + pcm.length;
      heardSinceCaller = true;
      return;
    }
    const m = JSON.parse(data);
    if (m.type === 'transcript') log.push(`${m.role === 'user' ? 'Caller' : 'AI'}: ${m.text}`);
    if (m.type === 'agent_done')
      setTimeout(() => emit('message', JSON.stringify({ type: 'playback_done' })), 300);
  },
  close() {
    closed = true;
  },
  addEventListener(type: string, listener: (e: { data?: unknown }) => void) {
    (listeners[type] ??= []).push(listener);
  },
};

const handle = handleWebVoiceSocket(socket, {
  authenticate: async () => 'demo',
  connectAgent: () => createGeminiAgentSocket(new WebSocket(geminiLiveUrl(key)) as never),
  settings: () => buildGeminiLiveSetup({}, { channel: 'phone' }),
  store: new MemoryWebVoiceStore(),
  activeUsers: new Set(),
  provider: 'gemini',
  log: () => undefined,
});
emit('message', JSON.stringify({ type: 'start', accessToken: 'demo' }));

// 20 ms of 16 kHz audio at a time: the caller's line when speaking, silence otherwise.
let speaking: Int16Array | undefined;
let offset = 0;
const mic = setInterval(() => {
  const frame = new Int16Array(320);
  if (speaking) {
    for (let i = 0; i < 320; i += 1) frame[i] = speaking[Math.floor((offset + i) * 1.5)] ?? 0;
    offset += 320;
    if (offset * 1.5 >= speaking.length) speaking = undefined;
  }
  emit('message', new Uint8Array(frame.buffer));
}, 20);

let turn = 0;
while (!closed && Date.now() - t0 < 200_000) {
  await new Promise((resolve) => setTimeout(resolve, 100));
  // Answer 0.7 s after the AI's words have finished playing.
  if (
    !speaking &&
    heardSinceCaller &&
    turn < callerLines.length &&
    now() > agentUntil + 0.7 * RATE
  ) {
    speaking = callerLines[turn];
    offset = 0;
    place(callerLines[turn], now());
    turn += 1;
    heardSinceCaller = false;
  }
}
clearInterval(mic);
emit('close');
await Promise.race([handle.done, new Promise((resolve) => setTimeout(resolve, 5_000))]);

const length = Math.min(Math.max(end, agentUntil) + RATE / 2, timeline.length);
const pcm = Buffer.alloc(length * 2);
for (let i = 0; i < length; i += 1)
  pcm.writeInt16LE(Math.max(-32768, Math.min(32767, Math.round(timeline[i]))), i * 2);
const header = Buffer.alloc(44);
header.write('RIFF', 0);
header.writeUInt32LE(36 + pcm.length, 4);
header.write('WAVEfmt ', 8);
header.writeUInt32LE(16, 16);
header.writeUInt16LE(1, 20);
header.writeUInt16LE(1, 22);
header.writeUInt32LE(RATE, 24);
header.writeUInt32LE(RATE * 2, 28);
header.writeUInt16LE(2, 32);
header.writeUInt16LE(16, 34);
header.write('data', 36);
header.writeUInt32LE(pcm.length, 40);
writeFileSync(process.argv[2] ?? 'demo-call.wav', Buffer.concat([header, pcm]));
console.log(log.join('\n'));
console.log(`seconds ${(length / RATE).toFixed(1)}, caller turns ${turn}/${LINES.length}`);
process.exit(0);
