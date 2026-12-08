/**
 * Other languages: the agent is told to switch when the caller speaks Hindi, Telugu, Kannada or
 * Malayalam, and after the call the conversation is stored in Tamil (originals kept as evidence).
 * In-memory sockets and a mocked translation API; no network.
 */
import { describe, expect, it } from 'vitest';
import {
  handleWebVoiceSocket,
  type WebVoiceSocket,
} from '../../supabase/functions/_shared/web-voice-core';
import { MemoryWebVoiceStore } from '../../supabase/functions/_shared/web-voice-store';
import {
  GeminiTranscriptTranslator,
  isTamil,
  scriptLanguage,
} from '../../supabase/functions/_shared/transcript-translator';

type Listener = (event: { data?: unknown }) => void;

function fakeSocket() {
  const listeners: Record<string, Listener[]> = {};
  const sent: Array<Record<string, unknown>> = [];
  const socket: WebVoiceSocket = {
    readyState: 1,
    send: (data) => {
      if (typeof data === 'string') sent.push(JSON.parse(data) as Record<string, unknown>);
    },
    close: () => undefined,
    addEventListener: (type, listener) => (listeners[type] ??= []).push(listener),
  };
  const emit = (message: Record<string, unknown>) => {
    for (const listener of listeners.message ?? []) listener({ data: JSON.stringify(message) });
  };
  return { socket, sent, emit };
}

const until = async (check: () => boolean) => {
  for (let i = 0; i < 400 && !check(); i += 1) await new Promise((r) => setTimeout(r, 5));
  if (!check()) throw new Error('timed out');
};

/** Mocked Gemini text API: translates known lines; records each request. */
function fakeGeminiApi(
  answers: Record<string, { language: string; tamil: string }>,
  failFirst = 0,
) {
  const requests: Array<{
    model: string;
    lines: Array<{ i: number; role: string; text: string }>;
  }> = [];
  let failures = failFirst;
  const fetcher = (async (url: string, init?: RequestInit) => {
    const input = JSON.parse(JSON.parse(String(init?.body)).contents[0].parts[0].text) as {
      conversation: Array<{ i: number; role: string; text: string }>;
      translate: number[];
    };
    const lines = input.conversation.filter((line) => input.translate.includes(line.i));
    requests.push({ model: String(url).split('/models/')[1].split(':')[0], lines });
    if (failures > 0) {
      failures -= 1;
      return new Response('{"error":{"code":429}}', { status: 429 });
    }
    const out = lines
      .filter((line) => answers[line.text])
      .map((line) => ({ i: line.i, ...answers[line.text] }));
    return Response.json({ candidates: [{ content: { parts: [{ text: JSON.stringify(out) }] } }] });
  }) as typeof fetch;
  return { fetcher, requests };
}

describe('script detection', () => {
  it('recognises each supported script; Tanglish counts as Tamil', () => {
    expect(scriptLanguage('क्या आप ठीक हैं?')).toBe('hi');
    expect(scriptLanguage('మీరు ఎలా ఉన్నారు?')).toBe('te');
    expect(scriptLanguage('ನೀವು ಹೇಗಿದ್ದೀರಿ?')).toBe('kn');
    expect(scriptLanguage('നിങ്ങൾക്ക് സുഖമാണോ?')).toBe('ml');
    expect(scriptLanguage('My son has fever')).toBe('en');
    expect(isTamil('Test-உம் treatment-உம் free தான்')).toBe(true);
  });
});

describe('Gemini transcript translator', () => {
  const HINDI = 'मेरे बेटे को तीन दिन से बुखार है';
  const ROMAN = 'Aapke ghar mein kisi ko bukhar hai?';

  it('translates the whole conversation in one request, skipping lines already in Tamil', async () => {
    const api = fakeGeminiApi({
      [HINDI]: { language: 'hi', tamil: 'என் மகனுக்கு மூணு நாளா fever இருக்கு' },
      [ROMAN]: { language: 'hi', tamil: 'உங்க வீட்ல யாருக்காவது fever இருக்கா?' },
    });
    const translator = new GeminiTranscriptTranslator('k', undefined, api.fetcher);
    const out = await translator.translateConversation([
      { role: 'assistant', text: 'வணக்கம்!' },
      { role: 'assistant', text: ROMAN },
      { role: 'user', text: HINDI },
    ]);
    expect(out).toEqual([
      { tamil: 'வணக்கம்!', language: 'ta', status: 'not_needed' },
      { tamil: 'உங்க வீட்ல யாருக்காவது fever இருக்கா?', language: 'hi', status: 'translated' },
      { tamil: 'என் மகனுக்கு மூணு நாளா fever இருக்கு', language: 'hi', status: 'translated' },
    ]);
    expect(api.requests).toHaveLength(1);
    expect(api.requests[0].lines.map((line) => line.i)).toEqual([1, 2]);
  });

  it('costs nothing for an all-Tamil conversation', async () => {
    const api = fakeGeminiApi({});
    const translator = new GeminiTranscriptTranslator('k', undefined, api.fetcher);
    await translator.translateConversation([{ role: 'user', text: 'என் wife-க்கு fever' }]);
    expect(api.requests).toEqual([]);
  });

  it('moves to the next model when a quota is reached', async () => {
    const api = fakeGeminiApi({ [HINDI]: { language: 'hi', tamil: 'என் மகனுக்கு fever' } }, 1);
    const translator = new GeminiTranscriptTranslator('k', undefined, api.fetcher, 0);
    const [line] = await translator.translateConversation([{ role: 'user', text: HINDI }]);
    expect(line.status).toBe('translated');
    expect(api.requests.map((request) => request.model)).toEqual([
      'gemini-3.5-flash',
      'gemini-flash-latest',
    ]);
  });

  it('never loses a line: unusable answers keep the original, marked failed', async () => {
    const api = fakeGeminiApi({ 'Is it far?': { language: 'en', tamil: 'Is it far?' } });
    const translator = new GeminiTranscriptTranslator('k', undefined, api.fetcher, 0);
    const out = await translator.translateConversation([
      { role: 'user', text: 'Is it far?' },
      { role: 'user', text: 'ఎంత దూరం?' },
    ]);
    expect(out).toEqual([
      { tamil: 'Is it far?', language: 'en', status: 'failed' },
      { tamil: 'ఎంత దూరం?', language: 'te', status: 'failed' },
    ]);
  });
});

async function session(
  options: {
    translator?: { translateConversation: () => Promise<never> };
    timeoutMs?: number;
  } = {},
) {
  const browser = fakeSocket();
  const agent = fakeSocket();
  const store = new MemoryWebVoiceStore();
  const api = fakeGeminiApi({
    'हाँ, ठीक है, बोलिए': { language: 'hi', tamil: 'சரி, பரவாயில்ல, சொல்லுங்க' },
    'मेरे बेटे को बुखार है': { language: 'hi', tamil: 'என் மகனுக்கு fever இருக்கு' },
    'कितने दिन से बुखार है?': { language: 'hi', tamil: 'எத்தனை நாளா fever இருக்கு?' },
  });
  const handle = handleWebVoiceSocket(browser.socket, {
    authenticate: async () => 'user-1',
    connectAgent: () => agent.socket,
    settings: () => ({ type: 'Settings' }),
    store,
    translator:
      options.translator ?? new GeminiTranscriptTranslator('k', undefined, api.fetcher, 0),
    activeUsers: new Set(),
    limits: options.timeoutMs ? { translationTimeoutMs: options.timeoutMs } : undefined,
    log: () => undefined,
  });
  browser.emit({ type: 'start', accessToken: 'token' });
  await until(() => agent.sent.length > 0);
  agent.emit({ type: 'SettingsApplied' });
  await until(() => browser.sent.some((m) => m.type === 'ready'));
  const sessionId = String(browser.sent.find((m) => m.type === 'ready')!.sessionId);
  return {
    browser,
    agent,
    store,
    api,
    handle,
    turns: () => store.sessions.get(sessionId)!.turns,
  };
}

const consentOnly = {
  type: 'FunctionCallRequest',
  functions: [
    {
      id: 'c',
      name: 'log_symptoms',
      arguments: '{"consent_given":true,"consent_only":true}',
      client_side: true,
    },
  ],
};

describe('saving after the call', () => {
  it('saves the original words when the translation is too slow, instead of nothing', async () => {
    const stuck = { translateConversation: () => new Promise<never>(() => undefined) };
    const { agent, browser, handle, turns } = await session({ translator: stuck, timeoutMs: 50 });
    agent.emit({ type: 'ConversationText', role: 'user', content: 'சரி' });
    agent.emit(consentOnly);
    await until(() => agent.sent.some((m) => m.type === 'FunctionCallResponse'));
    agent.emit({ type: 'ConversationText', role: 'user', content: 'fever இருக்கு' });
    browser.emit({ type: 'end' });
    await handle.done;
    expect(turns()).toEqual([
      expect.objectContaining({ role: 'user', content: 'சரி', translation: 'failed' }),
      expect.objectContaining({ role: 'user', content: 'fever இருக்கு', translation: 'failed' }),
    ]);
  });
});

describe('relay: other languages', () => {
  it('switches the agent to Hindi after two Hindi turns, and back to Tamil', async () => {
    const { agent } = await session();
    const updates = () => agent.sent.filter((m) => m.type === 'UpdatePrompt');
    agent.emit({ type: 'ConversationText', role: 'user', content: 'हाँ, ठीक है, बोलिए' });
    expect(updates()).toEqual([]);
    agent.emit({ type: 'ConversationText', role: 'user', content: 'मेरे बेटे को बुखार है' });
    await until(() => updates().length === 1);
    expect(String(updates()[0].prompt)).toContain('speaking Hindi');
    agent.emit({ type: 'ConversationText', role: 'user', content: 'சரி நன்றி' });
    await until(() => updates().length === 2);
    expect(String(updates()[1].prompt)).toContain('Tamil again');
  });

  it('after the call, stores both sides in Tamil with the originals kept', async () => {
    const { agent, browser, api, handle, turns } = await session();
    agent.emit({ type: 'ConversationText', role: 'user', content: 'हाँ, ठीक है, बोलिए' });
    agent.emit(consentOnly);
    await until(() => agent.sent.some((m) => m.type === 'FunctionCallResponse'));
    agent.emit({ type: 'ConversationText', role: 'user', content: 'मेरे बेटे को बुखार है' });
    agent.emit({ type: 'ConversationText', role: 'assistant', content: 'कितने दिन से बुखार है?' });
    await new Promise((resolve) => setTimeout(resolve, 20));
    // Nothing is translated or stored during the call.
    expect(api.requests).toEqual([]);
    expect(turns()).toEqual([]);
    browser.emit({ type: 'end' });
    await handle.done;
    // The whole call once the caller agreed to the note, translated in one request.
    expect(api.requests).toHaveLength(1);
    expect(turns()[0]).toMatchObject({ role: 'user', original: 'हाँ, ठीक है, बोलिए' });
    expect(turns().slice(1)).toEqual([
      {
        role: 'user',
        content: 'என் மகனுக்கு fever இருக்கு',
        original: 'मेरे बेटे को बुखार है',
        language: 'hi',
        translation: 'translated',
      },
      {
        role: 'assistant',
        content: 'எத்தனை நாளா fever இருக்கு?',
        original: 'कितने दिन से बुखार है?',
        language: 'hi',
        translation: 'translated',
      },
    ]);
    expect(
      browser.sent
        .filter((m) => m.type === 'translation')
        .map((m) => m.tamil)
        .slice(1),
    ).toEqual(['என் மகனுக்கு fever இருக்கு', 'எத்தனை நாளா fever இருக்கு?']);
  });

  it('records consent with a report when the model skipped the consent-only step', async () => {
    const { agent, browser, handle, store } = await session();
    agent.emit({
      type: 'ConversationText',
      role: 'user',
      content: 'हाँ, बेटे को दो दिन से बुखार है',
    });
    agent.emit({
      type: 'FunctionCallRequest',
      functions: [
        {
          id: 'r',
          name: 'log_symptoms',
          arguments:
            '{"consent_given":true,"anyone_with_fever":true,"affected_people":[{"relation":"son","symptoms":["fever"],"fever_days":2}]}',
          client_side: true,
        },
      ],
    });
    await until(() => agent.sent.some((m) => m.type === 'FunctionCallResponse'));
    const answer = agent.sent.find((m) => m.type === 'FunctionCallResponse')!;
    expect(JSON.parse(String(answer.content))).toMatchObject({ saved: true });
    expect(browser.sent.some((m) => m.type === 'consent' && m.status === 'given')).toBe(true);
    browser.emit({ type: 'end' });
    await handle.done;
    // Hindi day counts are not parsed, so the model's count is kept.
    expect([...store.sessions.values()][0].symptomReport?.affected_people[0]).toMatchObject({
      relation: 'son',
      fever_days: 2,
    });
  });

  it('stores and translates nothing when consent was never given', async () => {
    const { agent, browser, handle, api, turns } = await session();
    agent.emit({ type: 'ConversationText', role: 'user', content: 'मेरे बेटे को बुखार है' });
    browser.emit({ type: 'end' });
    await handle.done;
    expect(turns()).toEqual([]);
    expect(api.requests).toEqual([]);
  });

  it('never delays a tool call: nothing is translated during the conversation', async () => {
    const { agent, api } = await session();
    agent.emit({ type: 'ConversationText', role: 'user', content: 'हाँ, ठीक है, बोलिए' });
    const started = Date.now();
    agent.emit({
      type: 'FunctionCallRequest',
      functions: [
        {
          id: 'u',
          name: 'flag_urgent',
          arguments: '{"reason":"breathing difficulty"}',
          client_side: true,
        },
      ],
    });
    await until(() => agent.sent.some((m) => m.type === 'FunctionCallResponse'));
    expect(Date.now() - started).toBeLessThan(250);
    expect(api.requests).toEqual([]);
  });
});

describe('translation quality guard', () => {
  it('rejects garbled Tamil and asks the next model for just that line', async () => {
    let call = 0;
    const seen: number[][] = [];
    const fetcher = (async (_url: string, init?: RequestInit) => {
      const input = JSON.parse(JSON.parse(String(init?.body)).contents[0].parts[0].text);
      seen.push(input.translate);
      call += 1;
      const out =
        call === 1
          ? [
              { i: 0, language: 'hi', tamil: 'நீங்கள் எங்கே வosிக்கிறீர்கள்?' },
              { i: 1, language: 'hi', tamil: 'அண்ணா நகர்' },
            ]
          : [{ i: 0, language: 'hi', tamil: 'நீங்கள் எங்கே வசிக்கிறீர்கள்?' }];
      return Response.json({
        candidates: [{ content: { parts: [{ text: JSON.stringify(out) }] } }],
      });
    }) as typeof fetch;
    const translator = new GeminiTranscriptTranslator('k', undefined, fetcher, 0);
    const out = await translator.translateConversation([
      { role: 'assistant', text: 'आप कहाँ रहते हैं?' },
      { role: 'user', text: 'अन्ना नगर' },
    ]);
    expect(out.map((line) => line.tamil)).toEqual(['நீங்கள் எங்கே வசிக்கிறீர்கள்?', 'அண்ணா நகர்']);
    expect(seen).toEqual([[0, 1], [0]]);
  });
});

describe('clean Tamil check', () => {
  it('accepts normal Tamil and Tanglish, rejects glued English letters and doubled vowel signs', async () => {
    const { isCleanTamil } = await import('../../supabase/functions/_shared/transcript-translator');
    expect(isCleanTamil('நான் அடையாரில் இருக்கிறேன்.')).toBe(true);
    expect(isCleanTamil('Fever-ஐ ignore செய்யாதீர்கள்.')).toBe(true);
    expect(isCleanTamil('நான் அடையாாரில் இருக்கிறேன்.')).toBe(false);
    expect(isCleanTamil('நீங்கள் எங்கே வosிக்கிறீர்கள்?')).toBe(false);
  });
});
