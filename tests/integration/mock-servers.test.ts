import { afterEach, describe, expect, it } from 'vitest';
import { WebSocket, WebSocketServer } from 'ws';
import { MockGeminiLiveServer } from '../../mock/gemini-live-server';
import { syntheticMuLawFrames } from '../../mock/audio-fixtures';
import { MockTwilioClient } from '../../mock/twilio-client';

const models: MockGeminiLiveServer[] = [];
const clients: MockTwilioClient[] = [];
const relays: WebSocketServer[] = [];

afterEach(async () => {
  await Promise.all(models.splice(0).map((server) => server.close()));
  await Promise.all(clients.splice(0).map((client) => client.close()));
  await Promise.all(
    relays.splice(0).map((relay) => new Promise<void>((resolve) => relay.close(() => resolve()))),
  );
});

function nextMessage(socket: WebSocket): Promise<Record<string, unknown>> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(
      () => reject(new Error('Timed out waiting for mock model message.')),
      2_000,
    );
    socket.once('message', (data) => {
      clearTimeout(timer);
      resolve(JSON.parse(data.toString()) as Record<string, unknown>);
    });
  });
}

function nextMessages(socket: WebSocket, count: number): Promise<Array<Record<string, unknown>>> {
  return new Promise((resolve, reject) => {
    const values: Array<Record<string, unknown>> = [];
    const timer = setTimeout(
      () => reject(new Error('Timed out waiting for mock model messages.')),
      2_000,
    );
    const handle = (data: { toString(): string }) => {
      values.push(JSON.parse(data.toString()) as Record<string, unknown>);
      if (values.length === count) {
        clearTimeout(timer);
        socket.off('message', handle);
        resolve(values);
      }
    };
    socket.on('message', handle);
  });
}

async function connectModel(server: MockGeminiLiveServer) {
  const socket = new WebSocket(server.url());
  await new Promise<void>((resolve, reject) => {
    socket.once('open', resolve);
    socket.once('error', reject);
  });
  socket.send(
    JSON.stringify({
      setup: { model: 'models/mock-live', systemInstruction: { parts: [{ text: 'test' }] } },
    }),
  );
  expect(await nextMessage(socket)).toHaveProperty('setupComplete');
  return socket;
}

describe('local mock telephony and model services', () => {
  it('streams synthesized 24 kHz PCM after setup and a speak-first directive', async () => {
    const model = new MockGeminiLiveServer();
    models.push(model);
    await model.listen();
    const socket = await connectModel(model);
    socket.send(
      JSON.stringify({ realtimeInput: { text: 'Speak first. Confirm the caller name.' } }),
    );
    const reply = await nextMessage(socket);
    const content = reply.serverContent as {
      modelTurn: { parts: Array<{ inlineData: { mimeType: string; data: string } }> };
    };
    expect(content.modelTurn.parts[0].inlineData.mimeType).toBe('audio/pcm;rate=24000');
    expect(
      Buffer.from(content.modelTurn.parts[0].inlineData.data, 'base64').length,
    ).toBeGreaterThan(0);
    socket.close();
  });

  it('emits interrupted and per-part function calls', async () => {
    const model = new MockGeminiLiveServer({
      toolCall: { id: 'fc-1', name: 'log_symptoms', args: { anyone_with_fever: true } },
      toolCallShape: 'part',
      interruptAfterAudio: true,
    });
    models.push(model);
    await model.listen();
    const socket = await connectModel(model);
    const responses = nextMessages(socket, 2);
    socket.send(
      JSON.stringify({
        realtimeInput: { audio: { data: 'AA==', mimeType: 'audio/pcm;rate=16000' } },
      }),
    );
    const [interrupted, toolCall] = await responses;
    expect(interrupted).toMatchObject({ serverContent: { interrupted: true } });
    expect(toolCall).toMatchObject({
      serverContent: { modelTurn: { parts: [{ functionCall: { name: 'log_symptoms' } }] } },
    });
    socket.close();
  });

  it('emits top-level tool calls and accepts Twilio start/media events through a local socket', async () => {
    const model = new MockGeminiLiveServer({
      toolCall: { id: 'fc-2', name: 'get_advisory', args: { district: 'Thanjavur' } },
      toolCallShape: 'top-level',
    });
    models.push(model);
    await model.listen();
    const socket = await connectModel(model);
    socket.send(
      JSON.stringify({
        realtimeInput: { audio: { data: 'AA==', mimeType: 'audio/pcm;rate=16000' } },
      }),
    );
    expect(await nextMessage(socket)).toMatchObject({
      toolCall: { functionCalls: [{ name: 'get_advisory' }] },
    });
    socket.close();

    const relay = new WebSocketServer({ port: 0 });
    relays.push(relay);
    await new Promise<void>((resolve) => relay.once('listening', resolve));
    const address = relay.address();
    if (!address || typeof address === 'string') throw new Error('Test relay did not bind.');
    relay.on('connection', (connection) => {
      connection.on('message', (data) => {
        const message = JSON.parse(data.toString()) as { event?: string };
        if (message.event === 'start') connection.send(JSON.stringify({ event: 'connected' }));
        if (message.event === 'media')
          connection.send(JSON.stringify({ event: 'clear', streamSid: 'MZ_TEST' }));
      });
    });
    const twilio = new MockTwilioClient();
    clients.push(twilio);
    await twilio.connect(`ws://127.0.0.1:${address.port}`);
    twilio.start({
      callSid: 'CA_TEST',
      streamSid: 'MZ_TEST',
      customParameters: { contactName: 'Sample Citizen' },
    });
    await twilio.waitForMessage((message) => message.event === 'connected');
    twilio.feedAudioFrames(syntheticMuLawFrames(1));
    expect(await twilio.waitForMessage((message) => message.event === 'clear')).toMatchObject({
      event: 'clear',
      streamSid: 'MZ_TEST',
    });
  });
});
