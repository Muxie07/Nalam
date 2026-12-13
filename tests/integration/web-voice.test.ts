/**
 * Browser voice relay against a fake Deepgram agent. Automated only: no real Deepgram,
 * microphone or database is involved.
 */
import { afterEach, describe, expect, it } from 'vitest';
import { WebSocket } from 'ws';
import { MockVoiceAgentServer } from '../../mock/deepgram-voice-agent-server';
import { startWebVoiceHost } from '../../scripts/web-voice-host';
import type {
  WebVoiceDependencies,
  WebVoiceLimits,
  WebVoiceSocket,
} from '../../supabase/functions/_shared/web-voice-core';
import {
  createGeminiAgentSocket,
  type RawSocket,
} from '../../supabase/functions/_shared/gemini-live-adapter';
import { buildWebVoiceSettings } from '../../supabase/functions/_shared/web-voice-settings';
import { MemoryWebVoiceStore } from '../../supabase/functions/_shared/web-voice-store';

const ORIGIN = 'http://localhost:5173';
const cleanups: Array<() => Promise<unknown> | unknown> = [];

afterEach(async () => {
  for (const cleanup of cleanups.splice(0).reverse()) await cleanup();
});

async function waitUntil(check: () => boolean, timeoutMs = 3_000): Promise<void> {
  const started = Date.now();
  while (!check()) {
    if (Date.now() - started > timeoutMs) throw new Error('Timed out waiting for state.');
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
}
const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

interface Options {
  limits?: Partial<WebVoiceLimits>;
  connectAgent?: WebVoiceDependencies['connectAgent'];
  store?: MemoryWebVoiceStore;
}

async function createHost(options: Options = {}) {
  const agent = new MockVoiceAgentServer();
  cleanups.push(() => agent.close());
  const agentUrl = await agent.listen();
  const store = options.store ?? new MemoryWebVoiceStore();
  const activeUsers = new Set<string>();
  const host = await startWebVoiceHost({
    port: 0,
    allowedOrigins: new Set([ORIGIN]),
    dependencies: {
      authenticate: async (token) => {
        if (!token.startsWith('good-')) throw new Error('bad token');
        return token.slice(5);
      },
      connectAgent:
        options.connectAgent ??
        (() => new WebSocket(agentUrl, ['token', 'test']) as unknown as WebVoiceSocket),
      settings: () => buildWebVoiceSettings(),
      store,
      activeUsers,
      limits: options.limits,
      log: () => undefined,
    },
  });
  cleanups.push(() => host.close());
  return { agent, store, activeUsers, host };
}

async function openBrowser(port: number, origin = ORIGIN) {
  const socket = new WebSocket(`ws://127.0.0.1:${port}/web-voice`, { origin });
  const messages: Array<Record<string, unknown>> = [];
  const audio: Buffer[] = [];
  let closed = false;
  socket.on('message', (data, isBinary) => {
    if (isBinary) audio.push(Buffer.from(data as Buffer));
    else messages.push(JSON.parse(data.toString()) as Record<string, unknown>);
  });
  socket.on('close', () => {
    closed = true;
  });
  await new Promise<void>((resolve, reject) => {
    socket.once('open', resolve);
    socket.once('error', reject);
  });
  cleanups.push(() => socket.terminate());
  const find = (type: string) => messages.find((message) => message.type === type);
  return {
    socket,
    messages,
    audio,
    find,
    isClosed: () => closed,
    send: (message: Record<string, unknown>) => socket.send(JSON.stringify(message)),
    waitFor: (type: string) => waitUntil(() => Boolean(find(type))),
  };
}

async function readySession(options: Options = {}, user = 'user-1') {
  const context = await createHost(options);
  const browser = await openBrowser(context.host.port);
  browser.send({ type: 'start', accessToken: `good-${user}` });
  await browser.waitFor('ready');
  const session = () => [...context.store.sessions.values()][0];
  return { ...context, browser, session };
}

/** A session on the Gemini settings, with the given agent socket. */
async function readySessionWith(connectAgent: () => WebVoiceSocket, onSettings: () => void) {
  const context = await createHost({
    connectAgent: () => {
      const socket = connectAgent();
      // The setup reaches the fake Google socket synchronously; answer it once sent.
      setTimeout(onSettings, 0);
      return socket;
    },
  });
  const browser = await openBrowser(context.host.port);
  browser.send({ type: 'start', accessToken: 'good-user-1' });
  await browser.waitFor('ready');
  return { ...context, browser };
}

describe('access control', () => {
  it('refuses other origins before any session exists', async () => {
    const { host, agent } = await createHost();
    await expect(openBrowser(host.port, 'https://evil.example')).rejects.toThrow('403');
    expect(agent.connectionsTotal).toBe(0);
  });

  it('never opens a Deepgram session for a bad or missing token', async () => {
    const { host, agent, store } = await createHost();
    for (const accessToken of ['stolen', '', 42]) {
      const browser = await openBrowser(host.port);
      browser.send({ type: 'start', accessToken });
      await browser.waitFor('ended');
      expect(browser.find('error')?.code).toBe('unauthorized');
    }
    expect(agent.connectionsTotal).toBe(0);
    expect(store.sessions.size).toBe(0);
  });

  it('closes a connection that never starts', async () => {
    const { host, agent } = await createHost({ limits: { startTimeoutMs: 40 } });
    const browser = await openBrowser(host.port);
    await browser.waitFor('ended');
    expect(browser.find('error')?.code).toBe('start_timeout');
    expect(agent.connectionsTotal).toBe(0);
  });

  it('allows one session per user and frees it when the session ends', async () => {
    const { host, browser, agent, activeUsers } = await readySession();
    const second = await openBrowser(host.port);
    second.send({ type: 'start', accessToken: 'good-user-1' });
    await second.waitFor('ended');
    expect(second.find('error')?.code).toBe('session_in_progress');
    expect(activeUsers.has('user-1')).toBe(true);
    browser.send({ type: 'end' });
    await browser.waitFor('ended');
    const third = await openBrowser(host.port);
    third.send({ type: 'start', accessToken: 'good-user-1' });
    await third.waitFor('ready');
    expect(agent.connectionsTotal).toBe(2);
  });
});

describe('conversation', () => {
  it('sends the server-controlled settings and passes audio unchanged both ways', async () => {
    const { agent, browser } = await readySession();
    expect(agent.text[0]).toEqual(JSON.parse(JSON.stringify(buildWebVoiceSettings())));
    expect(browser.find('ready')).toMatchObject({ saving: false });
    const up = Buffer.from(Array.from({ length: 640 }, (_, index) => index % 251));
    browser.socket.send(up);
    await waitUntil(() => agent.audio.length === 1);
    expect(agent.audio[0]).toEqual(up);
    const down = Buffer.alloc(1_001, 7);
    agent.sendAudio(down);
    await waitUntil(() => browser.audio.length === 1);
    expect(browser.audio[0]).toEqual(down);
    expect(browser.messages).toContainEqual({ type: 'state', state: 'speaking' });
  });

  it('reports thinking, interruption and end of agent audio', async () => {
    const { agent, browser } = await readySession();
    agent.send({ type: 'AgentThinking', content: '' });
    agent.sendAudio(Buffer.alloc(100));
    agent.send({ type: 'UserStartedSpeaking' });
    agent.send({ type: 'AgentAudioDone' });
    await browser.waitFor('agent_done');
    const types = browser.messages.map((message) => message.state ?? message.type);
    expect(types).toEqual(
      expect.arrayContaining(['thinking', 'speaking', 'interrupted', 'agent_done']),
    );
    expect(types.lastIndexOf('listening')).toBeGreaterThan(types.indexOf('interrupted'));
  });

  it('stops forwarding while muted and keeps the agent session alive', async () => {
    const { agent, browser } = await readySession({ limits: { keepAliveMs: 30 } });
    browser.send({ type: 'mute', muted: true });
    browser.socket.send(Buffer.alloc(640, 1));
    await waitUntil(() => agent.text.filter((message) => message.type === 'KeepAlive').length > 1);
    expect(agent.audio).toHaveLength(0);
    browser.send({ type: 'mute', muted: false });
    browser.socket.send(Buffer.alloc(640, 2));
    await waitUntil(() => agent.audio.length === 1);
  });

  it('rejects malformed audio and control messages', async () => {
    const first = await readySession();
    first.browser.socket.send(Buffer.alloc(3));
    await first.browser.waitFor('ended');
    expect(first.browser.find('error')?.code).toBe('invalid_audio');
    const second = await readySession();
    second.browser.socket.send('not json');
    await second.browser.waitFor('ended');
    expect(second.browser.find('error')?.code).toBe('invalid_message');
  });
});

describe('consent and health tools', () => {
  it('stores no health data or transcript before spoken consent', async () => {
    const { agent, browser, session } = await readySession();
    agent.send({ type: 'ConversationText', role: 'assistant', content: 'greeting' });
    agent.callFunction('a', 'log_symptoms', {
      consent_given: false,
      anyone_with_fever: true,
      red_flag: false,
    });
    agent.callFunction('b', 'get_advisory', {});
    await waitUntil(() => Boolean(agent.functionResult('b')));
    expect(agent.functionResult('a')).toEqual({ error: 'tool_unavailable' });
    expect(agent.functionResult('b')).toMatchObject({ found: false });
    expect(session().turns).toEqual([]);
    expect(session().symptomReport).toBeUndefined();
    expect(browser.find('transcript')).toMatchObject({ role: 'assistant', text: 'greeting' });
  });

  it('records consent first, then saves later turns and the symptom report', async () => {
    const { agent, browser, session } = await readySession();
    agent.callFunction('c', 'log_symptoms', { consent_given: true, consent_only: true });
    agent.send({ type: 'ConversationText', role: 'user', content: 'fever' });
    agent.callFunction('d', 'log_symptoms', {
      consent_given: true,
      anyone_with_fever: true,
      red_flag: false,
      affected_people: [{ symptoms: ['fever', 'not-a-symptom'] }],
    });
    await waitUntil(() => Boolean(agent.functionResult('d')));
    expect(browser.find('consent')).toMatchObject({ status: 'given' });
    expect(session().symptomReport?.affected_people[0].symptoms).toEqual(['fever']);
    // The conversation is stored when it ends (after translation, when configured).
    expect(session().turns).toEqual([]);
    browser.send({ type: 'end' });
    await browser.waitFor('ended');
    await waitUntil(() => session().endReason === 'ended_by_user');
    expect(session().turns).toEqual([{ role: 'user', content: 'fever', language: 'en' }]);
    expect(session().consentStatus).toBe('given');
  });

  it('replays the 2026-12-09 call: a misheard Choolaimedu near Nungambakkam is saved correctly', async () => {
    const { agent, session } = await readySession();
    agent.send({ type: 'ConversationText', role: 'user', content: 'துளைமேடு' });
    agent.callFunction('a', 'check_area', { heard: 'துளைமேடு' });
    await waitUntil(() => Boolean(agent.functionResult('a')));
    // Stores nothing, so it works before the note question; with no hint yet it asks once.
    expect(agent.functionResult('a')).toMatchObject({ area: 'Choolaimedu', confirm: true });
    agent.send({ type: 'ConversationText', role: 'user', content: 'நியர்பை நுங்கம்பாக்கம்' });
    agent.callFunction('b', 'check_area', { heard: 'துளைமேடு' });
    await waitUntil(() => Boolean(agent.functionResult('b')));
    expect(agent.functionResult('b')).toMatchObject({
      area: 'Choolaimedu',
      near: 'Nungambakkam',
      confirm: false,
    });
    agent.send({ type: 'ConversationText', role: 'user', content: 'நோட் பண்ணிக்கோங்க.' });
    agent.callFunction('c', 'log_symptoms', { consent_given: true, consent_only: true });
    // The model passes the name as it first wrote it; the real place is saved.
    agent.callFunction('h', 'note_household', { area: 'Tholai Medu' });
    agent.callFunction('r', 'log_symptoms', { consent_given: true, anyone_with_fever: false });
    await waitUntil(() => Boolean(agent.functionResult('r')));
    expect(session().symptomReport).toMatchObject({ area: 'Choolaimedu' });
  });

  it('never saves an area the caller did not say or confirm (map dot in Ambattur, 2026-12-13)', async () => {
    const { agent, session } = await readySession();
    agent.send({ type: 'ConversationText', role: 'user', content: 'நான் அண்ணா நகர்ல இருக்கேன்' });
    agent.callFunction('a', 'check_area', { heard: 'Anna Nagar' });
    await waitUntil(() => Boolean(agent.functionResult('a')));
    agent.send({ type: 'ConversationText', role: 'user', content: 'சரி, நோட் பண்ணிக்கோங்க' });
    agent.callFunction('c', 'log_symptoms', { consent_given: true, consent_only: true });
    // The model names a different place than the one checked with the caller.
    agent.callFunction('h', 'note_household', { area: 'Ambattur' });
    agent.callFunction('r', 'log_symptoms', { consent_given: true, anyone_with_fever: false });
    await waitUntil(() => Boolean(agent.functionResult('r')));
    expect(session().symptomReport).toMatchObject({ area: 'Anna Nagar' });
  });

  it('saves no area when nothing was said or checked', async () => {
    const { agent, session } = await readySession();
    agent.send({ type: 'ConversationText', role: 'user', content: 'சரி' });
    agent.callFunction('c', 'log_symptoms', { consent_given: true, consent_only: true });
    agent.callFunction('h', 'note_household', { area: 'Ambattur' });
    agent.callFunction('r', 'log_symptoms', { consent_given: true, anyone_with_fever: false });
    await waitUntil(() => Boolean(agent.functionResult('r')));
    expect(session().symptomReport?.area ?? null).toBeNull();
  });

  it('keeps a day count the caller gave before being asked (eval danger03)', async () => {
    const { agent, session } = await readySession();
    agent.send({ type: 'ConversationText', role: 'user', content: 'சரி' });
    agent.callFunction('c', 'log_symptoms', { consent_given: true, consent_only: true });
    agent.send({ type: 'ConversationText', role: 'user', content: 'என் பொண்ணுக்கு fever இருக்கு' });
    agent.send({ type: 'ConversationText', role: 'user', content: 'ரெண்டு நாளா இருக்கு' });
    agent.callFunction('r', 'log_symptoms', {
      consent_given: true,
      anyone_with_fever: true,
      red_flag: true,
      affected_people: [{ symptoms: ['fever', 'fits'] }],
    });
    await waitUntil(() => Boolean(agent.functionResult('r')));
    expect(session().symptomReport?.affected_people[0]?.fever_days).toBe(2);
  });

  it('drops a household size the caller never said, keeps one they did', async () => {
    const { agent, session } = await readySession();
    agent.send({ type: 'ConversationText', role: 'user', content: 'சரி' });
    agent.callFunction('c', 'log_symptoms', { consent_given: true, consent_only: true });
    agent.send({ type: 'ConversationText', role: 'user', content: 'அப்பாவுக்கு fever' });
    agent.callFunction('r', 'log_symptoms', {
      consent_given: true,
      anyone_with_fever: true,
      household_size: 1,
    });
    await waitUntil(() => Boolean(agent.functionResult('r')));
    expect(session().symptomReport?.household_size ?? null).toBeNull();
    agent.send({ type: 'ConversationText', role: 'user', content: 'வீட்ல நாலு பேர் இருக்கோம்' });
    agent.callFunction('s', 'log_symptoms', {
      consent_given: true,
      anyone_with_fever: true,
      household_size: 4,
    });
    await waitUntil(() => session().symptomReport?.household_size === 4);
  });

  it("uses the caller's full words when the model shortens the area (Avadi JB Estate)", async () => {
    const { agent } = await readySession();
    agent.send({
      type: 'ConversationText',
      role: 'user',
      content: 'நான் ஆவடி ஜேபி எஸ்டேட்ல இருக்கேன்.',
    });
    agent.callFunction('a', 'check_area', { heard: 'Avadi' });
    await waitUntil(() => Boolean(agent.functionResult('a')));
    expect(agent.functionResult('a')).toMatchObject({ status: 'found', area: 'JB Estate, Avadi' });
  });

  it('keeps the noted household for every later report, and refuses it before consent', async () => {
    const { agent, session } = await readySession();
    agent.callFunction('early', 'note_household', { area: 'Anna Nagar' });
    await waitUntil(() => Boolean(agent.functionResult('early')));
    expect(JSON.stringify(agent.functionResult('early'))).toContain('error');
    agent.send({ type: 'ConversationText', role: 'user', content: 'நான் அண்ணா நகர்ல இருக்கேன்' });
    agent.send({ type: 'ConversationText', role: 'user', content: 'சரி' });
    agent.callFunction('c', 'log_symptoms', { consent_given: true, consent_only: true });
    agent.send({
      type: 'ConversationText',
      role: 'user',
      content: 'வீட்ல ரெண்டு பேர், Ravi, Meena',
    });
    agent.callFunction('h', 'note_household', {
      area: 'Anna Nagar',
      pincode: '600040',
      household_size: 2,
      members: [
        { name: 'Ravi', age: 45 },
        { name: 'Meena', age: 40 },
      ],
    });
    // The final report leaves the household out; it is filled in from the note.
    agent.callFunction('r', 'log_symptoms', { consent_given: true, anyone_with_fever: false });
    await waitUntil(() => Boolean(agent.functionResult('r')));
    expect(session().symptomReport).toMatchObject({
      area: 'Anna Nagar',
      pincode: '600040',
      household_size: 2,
      members: [
        { name: 'Ravi', age: 45 },
        { name: 'Meena', age: 40 },
      ],
      anyone_with_fever: false,
    });
  });

  it('shows an urgent warning without claiming anyone was notified', async () => {
    const { agent, browser, session } = await readySession();
    agent.callFunction('u', 'flag_urgent', { reason: 'breathing difficulty' });
    await waitUntil(() => Boolean(agent.functionResult('u')));
    expect(browser.find('urgent')).toMatchObject({ reason: 'breathing difficulty' });
    expect(agent.functionResult('u')).toMatchObject({
      notification_recorded: false,
      demo_only: true,
    });
    expect(session().urgentReason).toBe('breathing difficulty');
  });

  it('never guesses an area for facility lookup', async () => {
    const store = new MemoryWebVoiceStore();
    let lookups = 0;
    store.health.facilities = async () => {
      lookups += 1;
      return [];
    };
    const { agent } = await readySession({ store });
    agent.callFunction('c', 'log_symptoms', { consent_given: true, consent_only: true });
    agent.callFunction('f', 'find_facility', { district: 'Thanjavur' });
    await waitUntil(() => Boolean(agent.functionResult('f')));
    expect(agent.functionResult('f')).toMatchObject({ found: false, facilities: [] });
    expect(lookups).toBe(0);
  });

  it('answers unknown tools with an error', async () => {
    const { agent } = await readySession();
    agent.callFunction('x', 'delete_everything', {});
    await waitUntil(() => Boolean(agent.functionResult('x')));
    expect(agent.functionResult('x')).toEqual({ error: 'Unknown function: delete_everything' });
  });
});

describe('opening "Hello?" check', () => {
  const opening = { openingWaitsMs: [60, 40, 40], openingNoiseRetryMs: 150 };
  const nudges = (agent: MockVoiceAgentServer) =>
    agent.text.filter((m) => m.type === 'Nudge').map((m) => String(m.text));

  it('asks twice whether anyone is there, then hangs up when nobody answers', async () => {
    const { agent, browser } = await readySession({ limits: opening });
    agent.send({ type: 'AgentAudioDone' });
    await waitUntil(() => nudges(agent).length === 1);
    expect(nudges(agent)[0]).toContain('Hello, இருக்கீங்களா?');
    agent.send({ type: 'AgentAudioDone' });
    await waitUntil(() => nudges(agent).length === 2);
    expect(nudges(agent)[1]).toContain('Hello, கேக்குதுங்களா?');
    agent.send({ type: 'AgentAudioDone' });
    await browser.waitFor('ended');
    expect(browser.find('ended')?.reason).toBe('no_answer');
  });

  it('stops checking once the caller says anything', async () => {
    const { agent, browser } = await readySession({ limits: opening });
    agent.send({ type: 'AgentAudioDone' });
    agent.send({ type: 'ConversationText', role: 'user', content: 'ஹலோ' });
    await pause(250);
    expect(nudges(agent)).toEqual([]);
    expect(browser.find('ended')).toBeUndefined();
  });

  it('waits longer after a sound without words, then checks again', async () => {
    const { agent } = await readySession({ limits: opening });
    agent.send({ type: 'AgentAudioDone' });
    agent.send({ type: 'CallerActivity' });
    await pause(100);
    expect(nudges(agent)).toEqual([]);
    await waitUntil(() => nudges(agent).length === 1);
  });

  it('holds the check while the caller is audibly talking, even before any words arrive', async () => {
    const { agent, browser } = await readySession({ limits: opening });
    agent.send({ type: 'AgentAudioDone' });
    const speech = Buffer.alloc(6_400); // 200 ms of 16 kHz PCM at speech level
    for (let i = 0; i < speech.length; i += 2) speech.writeInt16LE(i % 4 ? 5_000 : -5_000, i);
    browser.socket.send(speech);
    await pause(100);
    expect(nudges(agent)).toEqual([]);
    const quiet = Buffer.alloc(6_400); // silence does not hold it
    browser.socket.send(quiet);
    await waitUntil(() => nudges(agent).length === 1);
  });

  it('is off unless configured', async () => {
    const { agent } = await readySession();
    agent.send({ type: 'AgentAudioDone' });
    await pause(150);
    expect(nudges(agent)).toEqual([]);
  });
});

describe('ending and cleanup', () => {
  it('lets the goodbye finish playing before an agent-requested end', async () => {
    const { agent, browser, session } = await readySession();
    agent.callFunction('e', 'end_call', { outcome: 'declined' });
    await waitUntil(() => Boolean(agent.functionResult('e')));
    // A late confirmation for earlier speech must not cut the goodbye off.
    browser.send({ type: 'playback_done' });
    agent.sendAudio(Buffer.alloc(100));
    await pause(40);
    expect(browser.isClosed()).toBe(false);
    agent.send({ type: 'AgentAudioDone' });
    await browser.waitFor('agent_done');
    browser.send({ type: 'playback_done' });
    await browser.waitFor('ended');
    expect(browser.find('ended')).toMatchObject({ reason: 'agent_declined' });
    await waitUntil(() => session().consentStatus === 'declined');
    expect(session().turns).toEqual([]);
  });

  it('refuses consent the caller has not answered yet', async () => {
    const { agent, session } = await readySession();
    agent.send({ type: 'ConversationText', role: 'assistant', content: 'Note பண்ணிக்கலாமா?' });
    agent.callFunction('early', 'log_symptoms', { consent_given: true, consent_only: true });
    await waitUntil(() => Boolean(agent.functionResult('early')));
    expect(JSON.stringify(agent.functionResult('early'))).toContain('not answered');
    expect(session().consentStatus).toBe('unknown');
    agent.send({ type: 'ConversationText', role: 'user', content: 'சரி' });
    agent.callFunction('c', 'log_symptoms', { consent_given: true, consent_only: true });
    await waitUntil(() => session().consentStatus === 'given');
  });

  it('saves the day count from the caller when the report named nobody', async () => {
    const { agent, session } = await readySession();
    agent.send({ type: 'ConversationText', role: 'user', content: 'சரி' });
    agent.callFunction('c', 'log_symptoms', { consent_given: true, consent_only: true });
    await waitUntil(() => session().consentStatus === 'given');
    agent.send({ type: 'ConversationText', role: 'user', content: 'என் பாட்டிக்கு fever இருக்கு' });
    agent.callFunction('r', 'log_symptoms', { consent_given: true, anyone_with_fever: true });
    await waitUntil(() => Boolean(agent.functionResult('r')));
    agent.send({
      type: 'ConversationText',
      role: 'assistant',
      content: 'எத்தனை நாளா fever இருக்கு?',
    });
    agent.send({ type: 'ConversationText', role: 'user', content: 'நாலு நாளா இருக்கு' });
    await waitUntil(() => session().symptomReport?.affected_people[0]?.fever_days === 4);
  });

  it('drops a fever day count the caller never said', async () => {
    const { agent, session } = await readySession();
    agent.send({ type: 'ConversationText', role: 'user', content: 'சரி' });
    agent.callFunction('c', 'log_symptoms', { consent_given: true, consent_only: true });
    await waitUntil(() => session().consentStatus === 'given');
    agent.send({
      type: 'ConversationText',
      role: 'user',
      content: 'எனக்கு fever, ஏழு மாசம் pregnant',
    });
    agent.callFunction('r', 'log_symptoms', {
      consent_given: true,
      anyone_with_fever: true,
      red_flag: true,
      affected_people: [{ relation: 'self', symptoms: ['fever'], fever_days: 1 }],
    });
    await waitUntil(() => Boolean(session().symptomReport));
    expect(session().symptomReport?.affected_people[0].fever_days).toBeUndefined();
  });

  it('keeps a "no" to the note question even when the call ends as completed', async () => {
    const { agent, browser, session } = await readySession({ limits: { endQuietMs: 30 } });
    agent.callFunction('n', 'log_symptoms', { consent_given: false, consent_only: true });
    await waitUntil(() => Boolean(agent.functionResult('n')));
    expect(agent.functionResult('n')).toMatchObject({ saved: false, consent: 'declined' });
    // A later report is refused: nothing is saved after a no.
    agent.callFunction('r', 'log_symptoms', { consent_given: true, anyone_with_fever: true });
    await waitUntil(() => Boolean(agent.functionResult('r')));
    agent.callFunction('e', 'end_call', { outcome: 'completed' });
    await browser.waitFor('agent_done');
    browser.send({ type: 'playback_done' });
    await browser.waitFor('ended');
    await waitUntil(() => session().consentStatus === 'declined');
    expect(session().turns).toEqual([]);
  });

  it('ends after end_call even when the goodbye was already spoken', async () => {
    const { agent, browser } = await readySession({ limits: { endQuietMs: 30 } });
    agent.callFunction('e', 'end_call', { outcome: 'completed' });
    await browser.waitFor('agent_done');
    browser.send({ type: 'playback_done' });
    await browser.waitFor('ended');
    expect(browser.find('ended')).toMatchObject({ reason: 'agent_completed' });
  });

  it('does not answer end_call when the closing follows the call, so it is not repeated', async () => {
    const { agent, browser } = await readySession({ limits: { endQuietMs: 30 } });
    agent.send({ type: 'ConversationText', role: 'user', content: 'no time' });
    agent.callFunction('e', 'end_call', { outcome: 'declined' });
    await pause(50);
    agent.send({ type: 'ConversationText', role: 'assistant', content: 'thank you' });
    await pause(1_700);
    expect(agent.functionResult('e')).toBeUndefined();
    browser.send({ type: 'playback_done' });
    await browser.waitFor('ended');
  });

  it('switches the agent to English after two English answers, and back for Tamil', async () => {
    const { agent } = await readySession();
    const updates = () => agent.text.filter((message) => message.type === 'UpdatePrompt');
    for (const content of ['Chennai', 'Yes go ahead', 'Four people'])
      agent.send({ type: 'ConversationText', role: 'user', content });
    await waitUntil(() => updates().length === 1);
    expect(String(updates()[0].prompt)).toContain('speak only simple, friendly Indian English');
    agent.send({ type: 'ConversationText', role: 'user', content: 'தம்பிக்கு fever' });
    await waitUntil(() => updates().length === 2);
    expect(String(updates()[1].prompt)).toContain('Tanglish');
  });

  it('keeps Tanglish for mixed answers', async () => {
    const { agent } = await readySession();
    for (const content of ['என் name குமார்', 'Four members இருக்கோம்', 'No pets'])
      agent.send({ type: 'ConversationText', role: 'user', content });
    await pause(50);
    expect(agent.text.filter((message) => message.type === 'UpdatePrompt')).toEqual([]);
  });

  it('does not answer end_call after the closing was spoken, so it is not repeated', async () => {
    const { agent, browser } = await readySession({ limits: { endQuietMs: 30 } });
    agent.send({ type: 'ConversationText', role: 'user', content: 'yes' });
    agent.send({ type: 'ConversationText', role: 'assistant', content: 'closing advice' });
    agent.callFunction('e', 'end_call', { outcome: 'completed' });
    await browser.waitFor('agent_done');
    expect(agent.functionResult('e')).toBeUndefined();
    browser.send({ type: 'playback_done' });
    await browser.waitFor('ended');
    expect(browser.find('ended')).toMatchObject({ reason: 'agent_completed' });
  });

  it.each([
    ['end button', 'ended_by_user'],
    ['browser disconnect', 'browser_disconnected'],
    ['agent drop', 'agent_closed'],
    ['agent error', 'agent_error'],
  ])('releases everything after %s', async (kind, reason) => {
    const { agent, browser, activeUsers, session } = await readySession();
    if (kind === 'end button') browser.send({ type: 'end' });
    if (kind === 'browser disconnect') browser.socket.terminate();
    if (kind === 'agent drop') agent.drop();
    if (kind === 'agent error') agent.send({ type: 'Error', code: 'FAILED_TO_THINK' });
    await waitUntil(() => session().endReason === reason);
    await waitUntil(() => agent.openConnections === 0 && activeUsers.size === 0);
  });

  it('ends with an error, not silence, when Gemini closes after two tools at once (live, 2026-12-13)', async () => {
    const listeners: Record<string, Array<(event: Record<string, unknown>) => void>> = {};
    const sentToGoogle: Array<Record<string, unknown>> = [];
    const raw: RawSocket = {
      readyState: 1,
      send: (data) => sentToGoogle.push(JSON.parse(data) as Record<string, unknown>),
      close: () => undefined,
      addEventListener: (type, listener) => (listeners[type] ??= []).push(listener),
    };
    const fromGoogle = (message: unknown) => {
      for (const listener of listeners.message ?? [])
        listener({ data: new TextEncoder().encode(JSON.stringify(message)).buffer });
    };
    const { browser } = await readySessionWith(
      () => createGeminiAgentSocket(raw),
      () => {
        fromGoogle({ setupComplete: {} });
      },
    );
    fromGoogle({ serverContent: { inputTranscription: { text: 'சரி, note பண்ணிக்கோங்க' } } });
    fromGoogle({
      toolCall: {
        functionCalls: [
          { id: 'a', name: 'log_symptoms', args: { consent_given: true, consent_only: true } },
          { id: 'b', name: 'note_household', args: { area: 'Anna Nagar' } },
        ],
      },
    });
    await waitUntil(() => sentToGoogle.some((message) => 'toolResponse' in message));
    for (const listener of listeners.close ?? []) listener({ code: 1000, reason: '' });
    await browser.waitFor('ended');
    expect(browser.find('error')?.code).toBe('agent_closed');
  });

  it('enforces the session time limit', async () => {
    const { browser, session } = await readySession({ limits: { maxSessionMs: 40 } });
    await browser.waitFor('ended');
    await waitUntil(() => session().endReason === 'time_limit');
  });

  it('fails cleanly when the agent never applies settings or is not configured', async () => {
    const silent = await createHost({ limits: { setupTimeoutMs: 40 } });
    silent.agent.applySettings = false;
    const first = await openBrowser(silent.host.port);
    first.send({ type: 'start', accessToken: 'good-a' });
    await first.waitFor('ended');
    expect(first.find('error')?.code).toBe('agent_setup_timeout');
    const missing = await createHost({
      connectAgent: () => {
        throw new Error('DEEPGRAM_API_KEY not found');
      },
    });
    const second = await openBrowser(missing.host.port);
    second.send({ type: 'start', accessToken: 'good-b' });
    await second.waitFor('ended');
    expect(second.find('error')?.code).toBe('agent_unavailable');
    expect(missing.activeUsers.size).toBe(0);
  });
});
