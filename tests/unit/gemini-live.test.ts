import { describe, expect, it } from 'vitest';
import {
  createGeminiAgentSocket,
  geminiLiveUrl,
  joinChunk,
  type RawSocket,
} from '../../supabase/functions/_shared/gemini-live-adapter';
import { buildGeminiLiveSetup } from '../../supabase/functions/_shared/gemini-live-settings';

type Listener = (event: { data?: unknown; code?: number }) => void;

/** A stand-in for the server-to-Google socket that records what the adapter sends. */
function fakeGemini() {
  const listeners: Record<string, Listener[]> = {};
  const sent: Array<Record<string, unknown>> = [];
  const raw: RawSocket = {
    readyState: 1,
    send: (data) => sent.push(JSON.parse(data) as Record<string, unknown>),
    close: () => undefined,
    addEventListener: (type, listener) => (listeners[type] ??= []).push(listener),
  };
  const fromGoogle = async (message: unknown) => {
    for (const listener of listeners.message ?? [])
      listener({ data: new TextEncoder().encode(JSON.stringify(message)).buffer });
    await new Promise((resolve) => setTimeout(resolve, 0));
  };
  const close = () => {
    for (const listener of listeners.close ?? []) listener({ code: 1000 });
  };
  return { raw, sent, fromGoogle, close };
}

function relaySide(raw: RawSocket) {
  const socket = createGeminiAgentSocket(raw);
  const received: unknown[] = [];
  socket.addEventListener('message', (event) =>
    received.push(typeof event.data === 'string' ? JSON.parse(event.data) : event.data),
  );
  return { socket, received };
}

describe('Gemini Live settings', () => {
  const setup = buildGeminiLiveSetup();

  it('uses the stable native-audio Live model, the chosen voice and audio-only replies', () => {
    expect(setup.setup.model).toBe('models/gemini-3.8-live');
    expect(setup.setup.generationConfig).toEqual({
      responseModalities: ['AUDIO'],
      speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: 'Charon' } } },
    });
    expect(buildGeminiLiveSetup({ voice: 'Vindemiatrix' }).setup.generationConfig).toMatchObject({
      speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: 'Vindemiatrix' } } },
    });
  });

  it('keeps the NALAM safety rules, the conversation guide and the language rule', () => {
    const text = JSON.stringify(setup.setup.systemInstruction);
    for (const rule of ['DANGER SIGNS COME FIRST', 'flag_urgent', 'consent_only', 'LANGUAGE:'])
      expect(text).toContain(rule);
    expect(text).not.toMatch(/108|104/);
    // The call opens with "Hello?"; the AI greeting comes after the reply.
    expect(setup.greetingDirective).toContain('Say only "Hello?"');
    expect(text).toContain('AI assistant');
  });

  it('declares the shared tools with JSON Schema; only end_call is non-blocking on 3.8', () => {
    const tools = (
      setup.setup.tools as Array<{ functionDeclarations: Array<Record<string, unknown>> }>
    )[0].functionDeclarations;
    expect(tools.map((tool) => tool.name)).toContain('find_nearby_government_hospitals');
    expect(tools.every((tool) => tool.parametersJsonSchema && !tool.parameters)).toBe(true);
    expect(tools.filter((tool) => tool.behavior === 'NON_BLOCKING').map((t) => t.name)).toEqual([
      'end_call',
    ]);
    const legacy = buildGeminiLiveSetup({ model: 'gemini-2.5-flash-native-audio-preview-12-2025' });
    const legacyTools = (
      legacy.setup.tools as Array<{ functionDeclarations: Array<Record<string, unknown>> }>
    )[0];
    expect(legacyTools.functionDeclarations.some((tool) => 'behavior' in tool)).toBe(false);
  });

  it('transcribes both sides with hints for the six supported languages', () => {
    expect(setup.setup.inputAudioTranscription).toEqual({
      languageCodes: ['ta', 'en', 'hi', 'te', 'kn', 'ml'],
    });
    expect(setup.setup.outputAudioTranscription).toEqual({});
  });

  it('keeps the key on the server-to-Google URL only', () => {
    expect(geminiLiveUrl('k e y')).toMatch(/BidiGenerateContent\?key=k%20e%20y$/);
    expect(JSON.stringify(setup)).not.toContain('key=');
  });
});

describe('Gemini Live adapter', () => {
  it('keeps passing messages and the close on after one message fails (live, 2026-12-13)', async () => {
    const google = fakeGemini();
    const logged: string[] = [];
    const socket = createGeminiAgentSocket(google.raw, { log: (event) => logged.push(event) });
    let calls = 0;
    socket.addEventListener('message', () => {
      calls += 1;
      if (calls === 1) throw new Error('handler failed');
    });
    let closed = false;
    socket.addEventListener('close', () => (closed = true));
    await google.fromGoogle({ setupComplete: {} });
    await google.fromGoogle({ setupComplete: {} });
    expect(calls).toBe(2);
    expect(logged).toContain('message_failed');
    google.close();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(closed).toBe(true);
  });

  it('answers tools asked together in one message, then nudges if Gemini stays silent (live, 2026-12-13)', async () => {
    const google = fakeGemini();
    const socket = createGeminiAgentSocket(google.raw, { afterToolNudgeMs: 20 });
    await google.fromGoogle({
      toolCall: {
        functionCalls: [
          { id: 'a', name: 'log_symptoms', args: {} },
          { id: 'b', name: 'note_household', args: {} },
        ],
      },
    });
    const answer = (id: string) =>
      socket.send(JSON.stringify({ type: 'FunctionCallResponse', id, name: id, content: '{}' }));
    answer('a');
    expect(google.sent.filter((message) => 'toolResponse' in message)).toEqual([]);
    answer('b');
    const responses = google.sent.filter((message) => 'toolResponse' in message);
    expect(responses).toHaveLength(1);
    expect(responses[0]).toMatchObject({
      toolResponse: { functionResponses: [{ id: 'a' }, { id: 'b' }] },
    });
    await new Promise((resolve) => setTimeout(resolve, 40));
    expect(google.sent.at(-1)).toMatchObject({
      realtimeInput: { text: expect.stringContaining('Continue the conversation') },
    });
  });

  it('tells Gemini to start with the AI introduction as soon as the caller first speaks', async () => {
    const google = fakeGemini();
    const { socket } = relaySide(google.raw);
    const setup = buildGeminiLiveSetup();
    expect(setup.answerDirective).toContain('AI assistant');
    socket.send(JSON.stringify(setup));
    await google.fromGoogle({ serverContent: { inputTranscription: { text: 'ஹலோ' } } });
    await google.fromGoogle({ serverContent: { inputTranscription: { text: ' ஆமா' } } });
    const directives = google.sent.filter((message) =>
      JSON.stringify(message).includes('The person has answered'),
    );
    expect(directives).toHaveLength(1);
    // A phone call that confirms the name first has no such directive.
    expect(
      buildGeminiLiveSetup({}, { channel: 'phone', recipientName: 'Meena' }).answerDirective,
    ).toBe('');
  });

  it('sends the setup, then the greeting directive after setupComplete', async () => {
    const google = fakeGemini();
    const { socket, received } = relaySide(google.raw);
    socket.send(JSON.stringify(buildGeminiLiveSetup()));
    expect(google.sent[0]).toHaveProperty('setup');
    await google.fromGoogle({ setupComplete: {} });
    expect(received).toContainEqual({ type: 'SettingsApplied' });
    expect(google.sent[1]).toMatchObject({
      realtimeInput: { text: expect.stringContaining('greeting') },
    });
  });

  it('forwards caller audio as 16 kHz PCM and returns agent audio as bytes', async () => {
    const google = fakeGemini();
    const { socket, received } = relaySide(google.raw);
    socket.send(new Uint8Array([1, 2, 3, 4]));
    expect(google.sent[0]).toEqual({
      realtimeInput: { audio: { data: 'AQIDBA==', mimeType: 'audio/pcm;rate=16000' } },
    });
    await google.fromGoogle({
      serverContent: {
        modelTurn: { parts: [{ inlineData: { mimeType: 'audio/pcm;rate=24000', data: 'AQI=' } }] },
      },
    });
    expect(new Uint8Array(received[0] as ArrayBuffer)).toEqual(new Uint8Array([1, 2]));
  });

  it('reports the caller turn before the reply, and the reply once per turn', async () => {
    const google = fakeGemini();
    const { received } = relaySide(google.raw);
    await google.fromGoogle({ serverContent: { inputTranscription: { text: 'சொல்லுங்க' } } });
    await google.fromGoogle({
      serverContent: {
        modelTurn: { parts: [{ inlineData: { mimeType: 'audio/pcm;rate=24000', data: 'AA==' } }] },
        outputTranscription: { text: 'நன்றிங்க!' },
      },
    });
    await google.fromGoogle({ serverContent: { outputTranscription: { text: 'பரவாயில்லையா?' } } });
    await google.fromGoogle({ serverContent: { turnComplete: true } });
    const texts = received.filter((m) => (m as { type?: string }).type === 'ConversationText');
    expect(texts).toEqual([
      { type: 'ConversationText', role: 'user', content: 'சொல்லுங்க' },
      { type: 'ConversationText', role: 'assistant', content: 'நன்றிங்க! பரவாயில்லையா?' },
    ]);
    expect(received.at(-1)).toEqual({ type: 'AgentAudioDone' });
  });

  it('turns a barge-in into UserStartedSpeaking so playback is cleared', async () => {
    const google = fakeGemini();
    const { received } = relaySide(google.raw);
    await google.fromGoogle({ serverContent: { interrupted: true } });
    expect(received).toContainEqual({ type: 'UserStartedSpeaking' });
  });

  it('relays tool calls and answers them; end_call is answered when idle', async () => {
    const google = fakeGemini();
    const { socket, received } = relaySide(google.raw);
    await google.fromGoogle({
      toolCall: {
        functionCalls: [
          { id: 'a', name: 'log_symptoms', args: { consent_given: true } },
          { id: 'b', name: 'end_call', args: { outcome: 'completed' } },
        ],
      },
    });
    expect(received.at(-1)).toEqual({
      type: 'FunctionCallRequest',
      functions: [
        { id: 'a', name: 'log_symptoms', arguments: '{"consent_given":true}', client_side: true },
        { id: 'b', name: 'end_call', arguments: '{"outcome":"completed"}', client_side: true },
      ],
    });
    socket.send(
      JSON.stringify({
        type: 'FunctionCallResponse',
        id: 'a',
        name: 'log_symptoms',
        content: '{"saved":true}',
      }),
    );
    socket.send(
      JSON.stringify({
        type: 'FunctionCallResponse',
        id: 'b',
        name: 'end_call',
        content: '{"ended":true}',
      }),
    );
    expect(google.sent).toEqual([
      {
        toolResponse: {
          functionResponses: [
            { id: 'a', name: 'log_symptoms', response: { output: { saved: true } } },
          ],
        },
      },
      {
        toolResponse: {
          functionResponses: [
            {
              id: 'b',
              name: 'end_call',
              response: { output: { ended: true } },
              scheduling: 'WHEN_IDLE',
            },
          ],
        },
      },
    ]);
  });

  it('does not answer a tool call Gemini cancelled because the caller interrupted', async () => {
    const google = fakeGemini();
    const { socket } = relaySide(google.raw);
    await google.fromGoogle({
      toolCall: {
        functionCalls: [{ id: 'x', name: 'find_nearby_government_hospitals', args: {} }],
      },
    });
    await google.fromGoogle({ toolCallCancellation: { ids: ['x'] } });
    socket.send(
      JSON.stringify({
        type: 'FunctionCallResponse',
        id: 'x',
        name: 'find_nearby_government_hospitals',
        content: '{}',
      }),
    );
    expect(google.sent).toEqual([]);
  });

  it('drops the keep-alive and passes language updates as context without a reply', () => {
    const google = fakeGemini();
    const { socket } = relaySide(google.raw);
    socket.send(JSON.stringify({ type: 'KeepAlive' }));
    socket.send(JSON.stringify({ type: 'UpdatePrompt', prompt: 'speak English' }));
    expect(google.sent).toEqual([
      {
        clientContent: {
          turns: [{ role: 'user', parts: [{ text: '(Note for the assistant: speak English)' }] }],
          turnComplete: false,
        },
      },
    ]);
  });

  it('reports a Gemini error to the relay', async () => {
    const google = fakeGemini();
    const { received } = relaySide(google.raw);
    await google.fromGoogle({ error: { code: 400, status: 'INVALID_ARGUMENT' } });
    expect(received).toContainEqual({ type: 'Error', code: 'INVALID_ARGUMENT' });
  });

  it('joins transcript chunks with exactly one space', () => {
    expect(joinChunk('வணக்கம்! நான் நலம் ', 'health')).toBe('வணக்கம்! நான் நலம் health');
    expect(joinChunk('நான்', 'நலம்')).toBe('நான் நலம்');
    expect(joinChunk('team-ல இருந்து', ' பேசுற')).toBe('team-ல இருந்து பேசுற');
    expect(joinChunk('சரிங்க', '.')).toBe('சரிங்க.');
  });
});

describe('Gemini Live reply check', () => {
  it('asks Gemini once to reply when it stays silent after the caller finished', async () => {
    const google = fakeGemini();
    createGeminiAgentSocket(google.raw, { replyNudgeMs: 20 });
    await google.fromGoogle({ voiceActivity: { type: 'ACTIVITY_END' } });
    await new Promise((resolve) => setTimeout(resolve, 60));
    expect(google.sent).toEqual([
      { realtimeInput: { text: expect.stringContaining('Reply now') } },
    ]);
    // Only once per caller turn.
    await google.fromGoogle({ voiceActivity: { type: 'ACTIVITY_END' } });
    await new Promise((resolve) => setTimeout(resolve, 60));
    expect(google.sent).toHaveLength(1);
  });

  it('does not nudge when Gemini replies in time', async () => {
    const google = fakeGemini();
    createGeminiAgentSocket(google.raw, { replyNudgeMs: 40 });
    await google.fromGoogle({ serverContent: { inputTranscription: { text: 'சரி' } } });
    await google.fromGoogle({ serverContent: { outputTranscription: { text: 'நன்றிங்க' } } });
    await new Promise((resolve) => setTimeout(resolve, 80));
    expect(google.sent).toEqual([]);
  });
});

describe('Gemini Live transcript clean-up', () => {
  it('drops silence markers from the agent transcript', async () => {
    const google = fakeGemini();
    const { received } = relaySide(google.raw);
    await google.fromGoogle({
      serverContent: { outputTranscription: { text: '<no speech>{pause}' } },
    });
    await google.fromGoogle({ serverContent: { turnComplete: true } });
    expect(received.filter((m) => (m as { type?: string }).type === 'ConversationText')).toEqual(
      [],
    );
  });
});
