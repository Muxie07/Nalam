import { afterEach, describe, expect, it } from 'vitest';
import { WebSocket, WebSocketServer } from 'ws';
import { MockGeminiLiveServer } from '../../mock/gemini-live-server';
import { syntheticMuLawFrames } from '../../mock/audio-fixtures';
import { MockTwilioClient } from '../../mock/twilio-client';
import {
  flagUrgentTool,
  type HealthCallContext,
} from '../../supabase/functions/_shared/health-tools';
import { MemoryHealthRepository } from '../fixtures/memory-health-repository';
import {
  handleTwilioSocket,
  type RelayDependencies,
  type RelayHandle,
  type RelaySocket,
} from '../../supabase/functions/_shared/relay-core';

interface Ledger {
  status: string;
  outcome?: string;
  activeWrites: number;
  finishWrites: number;
  hangups: number;
  tools: string[];
  logs: string[];
}

const models: MockGeminiLiveServer[] = [];
const twilios: MockTwilioClient[] = [];
const relays: WebSocketServer[] = [];
const handles: RelayHandle[] = [];

async function waitUntil(predicate: () => boolean, timeoutMs = 1_000) {
  const started = Date.now();
  while (!predicate()) {
    if (Date.now() - started > timeoutMs) throw new Error('Timed out waiting for relay state.');
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
}

afterEach(async () => {
  for (const model of models.splice(0)) await model.close();
  for (const twilio of twilios.splice(0)) await twilio.close();
  for (const relay of relays.splice(0)) {
    await new Promise<void>((resolve) => relay.close(() => resolve()));
  }
  await Promise.all(handles.splice(0).map((handle) => handle.done));
});

async function createRelay(
  options: {
    apiKey?: string;
    modelOptions?: ConstructorParameters<typeof MockGeminiLiveServer>[0];
    silenceNudgeMs?: number;
    callTimeLimitMs?: number;
    wrapUpGraceMs?: number;
    toolHandler?: RelayDependencies['handleTool'];
  } = {},
) {
  const model = new MockGeminiLiveServer(options.modelOptions);
  models.push(model);
  const modelUrl = await model.listen();
  const ledger: Ledger = {
    status: 'dialing',
    activeWrites: 0,
    finishWrites: 0,
    hangups: 0,
    tools: [],
    logs: [],
  };
  const relay = new WebSocketServer({ port: 0 });
  relays.push(relay);
  await new Promise<void>((resolve) => relay.once('listening', resolve));
  relay.on('connection', (socket) => {
    const dependencies: RelayDependencies = {
      apiKey: options.apiKey ?? `AIza${'A'.repeat(35)}`,
      modelName: 'models/mock-live',
      modelEndpoint: modelUrl,
      callTimeLimitMs: options.callTimeLimitMs ?? 5_000,
      silenceNudgeMs: options.silenceNudgeMs ?? 5_000,
      setupTimeoutMs: 500,
      firstAudioTimeoutMs: 200,
      firstAudioAbortMs: 500,
      wrapUpGraceMs: options.wrapUpGraceMs ?? 300,
      connectModel: (url) => new WebSocket(url) as unknown as RelaySocket,
      validateStart: (start) => start.customParameters?.callId === 'call-test',
      loadCall: async (start) => ({
        callId: start.customParameters?.callId ?? 'missing',
        name: 'லட்சுமி',
        district: 'Thanjavur',
      }),
      setCallActive: async () => {
        ledger.status = 'active';
        ledger.activeWrites += 1;
      },
      finishCall: async (_callId, outcome, failed) => {
        ledger.status = failed ? 'failed' : 'completed';
        ledger.outcome = outcome;
        ledger.finishWrites += 1;
      },
      hangup: async () => {
        ledger.hangups += 1;
      },
      handleTool: async (name, args, context) => {
        ledger.tools.push(name);
        if (options.toolHandler) return await options.toolHandler(name, args, context);
        return { found: false };
      },
      log: (_level, fields) => {
        ledger.logs.push(`${fields.gate}:${fields.status}`);
      },
    };
    handles.push(handleTwilioSocket(socket as unknown as RelaySocket, dependencies));
  });
  const address = relay.address();
  if (!address || typeof address === 'string') throw new Error('Mock relay did not bind.');
  const twilio = new MockTwilioClient();
  twilios.push(twilio);
  await twilio.connect(`ws://127.0.0.1:${address.port}`);
  twilio.start({
    callSid: 'CA_TEST',
    streamSid: 'MZ_TEST',
    customParameters: { callId: 'call-test', signature: 'signature-test' },
  });
  return { model, twilio, ledger };
}

describe('media relay handshake and call lifecycle', () => {
  it('T1 waits for setupComplete, greets first, and forwards 24 kHz model audio', async () => {
    const { model, twilio, ledger } = await createRelay();
    await twilio.waitForMessage((message) => message.event === 'media');
    const setup = model.received.find((message) => 'setup' in (message as Record<string, unknown>));
    expect(setup).toBeDefined();
    const setupMessage = setup as {
      setup: {
        model: string;
        generationConfig: { responseModalities: string[] };
        systemInstruction: { parts: Array<{ text: string }> };
        tools: unknown[];
      };
    };
    expect(setupMessage.setup.model).toBe('models/mock-live');
    expect(setupMessage.setup.generationConfig.responseModalities).toEqual(['AUDIO']);
    expect(setupMessage.setup.systemInstruction.parts[0].text).toContain('லட்சுமி');
    expect(setupMessage.setup.tools).toHaveLength(1);
    expect(ledger).toMatchObject({ status: 'active', activeWrites: 1, hangups: 0 });
    expect(model.received.some((message) => JSON.stringify(message).includes('Speak first'))).toBe(
      true,
    );
  });

  it('T2 nudges when the model goes quiet and the caller is silent, without ending the call', async () => {
    const { model, twilio, ledger } = await createRelay({ silenceNudgeMs: 30 });
    await twilio.waitForMessage((message) => message.event === 'media');
    await new Promise((resolve) => setTimeout(resolve, 90));
    expect(
      model.received.some((message) => JSON.stringify(message).includes('You have gone silent')),
    ).toBe(true);
    expect(ledger).toMatchObject({ status: 'active', hangups: 0, finishWrites: 0 });
  });

  it('T2b still nudges while continuous caller audio frames arrive (real Twilio cadence)', async () => {
    const { model, twilio } = await createRelay({ silenceNudgeMs: 60 });
    await twilio.waitForMessage((message) => message.event === 'media');
    const silence = Buffer.alloc(160, 0xff).toString('base64');
    const feeder = setInterval(() => twilio.media(silence), 20);
    try {
      await new Promise((resolve) => setTimeout(resolve, 200));
    } finally {
      clearInterval(feeder);
    }
    expect(
      model.received.some((message) => JSON.stringify(message).includes('You have gone silent')),
    ).toBe(true);
  });

  it('T3 sends Twilio clear immediately when the model signals interruption', async () => {
    const { twilio, ledger } = await createRelay({
      modelOptions: { interruptAfterAudio: true },
    });
    await twilio.waitForMessage((message) => message.event === 'media');
    twilio.feedAudioFrames(syntheticMuLawFrames(1));
    expect(await twilio.waitForMessage((message) => message.event === 'clear')).toMatchObject({
      event: 'clear',
    });
    expect(ledger.hangups).toBe(0);
  });

  it('dispatches per-part and top-level tool calls through the same handler', async () => {
    for (const toolCallShape of ['part', 'top-level'] as const) {
      const { model, twilio, ledger } = await createRelay({
        modelOptions: {
          toolCall: {
            id: `lookup-${toolCallShape}`,
            name: 'get_advisory',
            args: { district: 'Thanjavur' },
          },
          toolCallShape,
        },
      });
      await twilio.waitForMessage((message) => message.event === 'media');
      twilio.feedAudioFrames(syntheticMuLawFrames(1));
      await waitUntil(() => ledger.tools.includes('get_advisory'));
      expect(
        model.received.some((message) => 'toolResponse' in (message as Record<string, unknown>)),
      ).toBe(true);
    }
  });

  it('T7 ends on recording consent refusal without storing symptoms', async () => {
    const { twilio, ledger } = await createRelay({
      modelOptions: {
        toolCall: { id: 'decline-1', name: 'end_call', args: { outcome: 'declined' } },
        toolCallShape: 'top-level',
      },
    });
    await twilio.waitForMessage((message) => message.event === 'media');
    twilio.feedAudioFrames(syntheticMuLawFrames(1));
    await waitUntil(() => ledger.finishWrites === 1);
    expect(ledger).toMatchObject({
      status: 'completed',
      outcome: 'declined',
      hangups: 1,
      tools: [],
    });
  });

  it('T5 persists the urgent flag and ends the call with urgent_handed_off', async () => {
    const repository = new MemoryHealthRepository();
    const call: HealthCallContext = {
      id: 'call-test',
      userId: 'user-a',
      consentStatus: 'given',
      pincode: '613001',
      district: 'Thanjavur',
    };
    const { twilio, ledger } = await createRelay({
      modelOptions: {
        toolCalls: [
          {
            id: 'urgent-1',
            name: 'flag_urgent',
            args: { reason: 'Caller reports breathing difficulty.' },
          },
          { id: 'end-1', name: 'end_call', args: { outcome: 'urgent_handed_off' } },
        ],
        toolCallShape: 'top-level',
      },
      toolHandler: async (name, args) =>
        name === 'flag_urgent' ? await flagUrgentTool(repository, call, args.reason) : {},
    });
    await twilio.waitForMessage((message) => message.event === 'media');
    twilio.feedAudioFrames(syntheticMuLawFrames(1));
    await waitUntil(() => ledger.outcome === 'urgent_handed_off');
    expect(repository.urgent).toBe(true);
    expect(repository.urgentFlags).toMatchObject([
      { call_id: 'call-test', user_id: 'user-a', reason: 'Caller reports breathing difficulty.' },
    ]);
    expect(ledger).toMatchObject({ status: 'completed', outcome: 'urgent_handed_off', hangups: 1 });
  });

  it('T8 asks the model to wrap up at the limit, then force-ends as time_limit', async () => {
    const { model, twilio, ledger } = await createRelay({
      callTimeLimitMs: 200,
      wrapUpGraceMs: 100,
    });
    await twilio.waitForMessage((message) => message.event === 'media');
    await new Promise((resolve) => setTimeout(resolve, 350));
    expect(
      model.received.some((message) => JSON.stringify(message).includes('time limit is reached')),
    ).toBe(true);
    expect(ledger).toMatchObject({
      status: 'completed',
      outcome: 'time_limit',
      hangups: 1,
      finishWrites: 1,
    });
  });

  it('T11 rejects a malformed Gemini key before connecting the model and hangs up cleanly', async () => {
    const { model, ledger } = await createRelay({ apiKey: 'short' });
    await new Promise((resolve) => setTimeout(resolve, 25));
    expect(model.received).toHaveLength(0);
    expect(ledger).toMatchObject({ status: 'failed', finishWrites: 1, hangups: 1 });
  });

  it('logs a slow first audio without ending the call, then ends it at the abort limit', async () => {
    const { model, ledger } = await createRelay({
      modelOptions: { suppressGreetingAudio: true },
    });
    await new Promise((resolve) => setTimeout(resolve, 300));
    expect(model.received.some((message) => JSON.stringify(message).includes('Speak first'))).toBe(
      true,
    );
    expect(ledger.logs).toContain('model.setup_complete:passed');
    expect(ledger.logs).toContain('model.first_audio:failed');
    expect(ledger).toMatchObject({ status: 'active', hangups: 0 });
    await waitUntil(() => ledger.hangups === 1);
    expect(ledger).toMatchObject({ status: 'failed', hangups: 1 });
  });

  it('does not update a call row from an unverified Twilio start payload', async () => {
    const model = new MockGeminiLiveServer();
    models.push(model);
    const modelUrl = await model.listen();
    const ledger: Ledger = {
      status: 'dialing',
      activeWrites: 0,
      finishWrites: 0,
      hangups: 0,
      tools: [],
      logs: [],
    };
    const relay = new WebSocketServer({ port: 0 });
    relays.push(relay);
    await new Promise<void>((resolve) => relay.once('listening', resolve));
    relay.on('connection', (socket) => {
      handles.push(
        handleTwilioSocket(socket as unknown as RelaySocket, {
          apiKey: `AIza${'A'.repeat(35)}`,
          modelName: 'models/mock-live',
          modelEndpoint: modelUrl,
          callTimeLimitMs: 5_000,
          silenceNudgeMs: 5_000,
          setupTimeoutMs: 500,
          firstAudioTimeoutMs: 500,
          wrapUpGraceMs: 100,
          connectModel: (url) => new WebSocket(url) as unknown as RelaySocket,
          validateStart: () => false,
          loadCall: async () => ({ callId: 'not-owned' }),
          setCallActive: async () => {
            ledger.activeWrites += 1;
          },
          finishCall: async () => {
            ledger.finishWrites += 1;
          },
          hangup: async () => {
            ledger.hangups += 1;
          },
          handleTool: async () => ({}),
          log: (_level, fields) => {
            ledger.logs.push(`${fields.gate}:${fields.status}`);
          },
        }),
      );
    });
    const address = relay.address();
    if (!address || typeof address === 'string') throw new Error('Mock relay did not bind.');
    const twilio = new MockTwilioClient();
    twilios.push(twilio);
    await twilio.connect(`ws://127.0.0.1:${address.port}`);
    twilio.start({
      callSid: 'CA_TEST',
      streamSid: 'MZ_TEST',
      customParameters: { callId: 'spoofed' },
    });
    await waitUntil(() => ledger.hangups === 1);
    expect(ledger).toMatchObject({ activeWrites: 0, finishWrites: 0, hangups: 1 });
    expect(model.received).toHaveLength(0);
  });
});
