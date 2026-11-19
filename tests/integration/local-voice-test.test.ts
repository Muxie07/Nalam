import { afterEach, describe, expect, it } from 'vitest';
import { WebSocket, WebSocketServer } from 'ws';
import { MockGeminiLiveServer } from '../../mock/gemini-live-server';
import {
  attachLocalVoiceTestSession,
  type LocalVoiceTestOptions,
} from '../../scripts/voice-test-core';

const models: MockGeminiLiveServer[] = [];
const servers: WebSocketServer[] = [];
const clients: WebSocket[] = [];

async function waitUntil(predicate: () => boolean, timeoutMs = 1_000) {
  const started = Date.now();
  while (!predicate()) {
    if (Date.now() - started > timeoutMs)
      throw new Error('Timed out waiting for local voice session.');
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
}

async function createVoiceTestServer(
  options: {
    modelOptions?: ConstructorParameters<typeof MockGeminiLiveServer>[0];
    apiKey?: string;
  } = {},
) {
  const model = new MockGeminiLiveServer(options.modelOptions);
  models.push(model);
  const endpoint = await model.listen();
  const server = new WebSocketServer({ port: 0 });
  servers.push(server);
  await new Promise<void>((resolve) => server.once('listening', resolve));
  server.on('connection', (socket) => {
    const dependencies: LocalVoiceTestOptions = {
      apiKey: options.apiKey ?? `AIza${'A'.repeat(35)}`,
      modelName: 'mock-live',
      modelEndpoint: endpoint,
      connectModel: (url) => new WebSocket(url),
    };
    attachLocalVoiceTestSession(socket, dependencies);
  });
  const address = server.address();
  if (!address || typeof address === 'string')
    throw new Error('Test server did not bind a TCP port.');
  const client = new WebSocket(`ws://127.0.0.1:${address.port}`);
  clients.push(client);
  await new Promise<void>((resolve, reject) => {
    client.once('open', resolve);
    client.once('error', reject);
  });
  return { client, model };
}

afterEach(async () => {
  for (const client of clients.splice(0)) {
    if (client.readyState < WebSocket.CLOSING) client.close();
  }
  for (const model of models.splice(0)) await model.close();
  for (const server of servers.splice(0)) {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});

describe('local browser voice-test relay', () => {
  it('opens a fresh Gemini session, forwards PCM, returns audio, and closes on stop', async () => {
    const { client, model } = await createVoiceTestServer();
    const received: Array<Record<string, unknown>> = [];
    client.on('message', (data) =>
      received.push(JSON.parse(data.toString()) as Record<string, unknown>),
    );
    client.send(JSON.stringify({ type: 'start' }));

    await waitUntil(() => received.some((message) => message.type === 'audio'));
    expect(received.some((message) => message.type === 'status' && message.state === 'ready')).toBe(
      true,
    );
    const setup = model.received.find(
      (message) => 'setup' in (message as Record<string, unknown>),
    ) as { setup?: Record<string, unknown> } | undefined;
    expect(setup?.setup?.model).toBe('models/mock-live');
    expect(setup?.setup?.inputAudioTranscription).toEqual({});
    expect(setup?.setup?.outputAudioTranscription).toEqual({});
    const instruction = (
      setup?.setup?.systemInstruction as { parts?: Array<{ text?: string }> } | undefined
    )?.parts?.[0]?.text;
    expect(instruction).toContain('உள்ளூர் குரல் சோதனை');
    expect(instruction).toContain('NALAM இந்தச் சோதனையைச் சேமிக்காது');
    expect(instruction).toContain('பெயர் வழங்கப்படவில்லை');
    expect(instruction).not.toContain('இந்த உரையாடல் பதிவு செய்யப்படலாம்');

    client.send(JSON.stringify({ type: 'audio', data: Buffer.alloc(640).toString('base64') }));
    await waitUntil(() =>
      model.received.some((message) => {
        const record = message as { realtimeInput?: { audio?: { mimeType?: string } } };
        return record.realtimeInput?.audio?.mimeType === 'audio/pcm;rate=16000';
      }),
    );
    client.send(JSON.stringify({ type: 'stop' }));
    await waitUntil(() => client.readyState >= WebSocket.CLOSING);
    expect(model.received.some((message) => 'setup' in (message as Record<string, unknown>))).toBe(
      true,
    );
  });

  it('rejects a clearly malformed key before opening a Gemini socket', async () => {
    const { client, model } = await createVoiceTestServer({ apiKey: 'not-a-key' });
    const received: Array<Record<string, unknown>> = [];
    client.on('message', (data) =>
      received.push(JSON.parse(data.toString()) as Record<string, unknown>),
    );
    client.send(JSON.stringify({ type: 'start' }));
    await waitUntil(() => received.some((message) => message.type === 'error'));
    expect(received.find((message) => message.type === 'error')?.code).toBe(
      'invalid_api_key_format',
    );
    expect(model.received).toHaveLength(0);
  });

  it('reports a missing key without attempting a model connection', async () => {
    const { client, model } = await createVoiceTestServer({ apiKey: '' });
    const received: Array<Record<string, unknown>> = [];
    client.on('message', (data) =>
      received.push(JSON.parse(data.toString()) as Record<string, unknown>),
    );
    client.send(JSON.stringify({ type: 'start' }));
    await waitUntil(() => received.some((message) => message.type === 'error'));
    expect(received.find((message) => message.type === 'error')?.code).toBe('missing_api_key');
    expect(model.received).toHaveLength(0);
  });

  it('answers local log_symptoms calls without persisting health data', async () => {
    const { client, model } = await createVoiceTestServer({
      modelOptions: {
        toolCall: {
          id: 'local-tool-1',
          name: 'log_symptoms',
          args: { anyone_with_fever: true },
        },
      },
    });
    const received: Array<Record<string, unknown>> = [];
    client.on('message', (data) =>
      received.push(JSON.parse(data.toString()) as Record<string, unknown>),
    );
    client.send(JSON.stringify({ type: 'start' }));
    await waitUntil(() => received.some((message) => message.type === 'audio'));
    client.send(JSON.stringify({ type: 'audio', data: Buffer.alloc(640).toString('base64') }));
    await waitUntil(() =>
      model.received.some((message) => 'toolResponse' in (message as Record<string, unknown>)),
    );
    const toolResponse = model.received.find(
      (message) => 'toolResponse' in (message as Record<string, unknown>),
    ) as
      | {
          toolResponse?: {
            functionResponses?: Array<{ response?: { result?: Record<string, unknown> } }>;
          };
        }
      | undefined;
    expect(toolResponse?.toolResponse?.functionResponses?.[0]?.response?.result).toMatchObject({
      saved: false,
      dataPersisted: false,
    });
  });
});
