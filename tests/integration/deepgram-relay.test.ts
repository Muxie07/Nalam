import { afterEach, describe, expect, it } from 'vitest';
import { WebSocket, WebSocketServer } from 'ws';
import { MockDeepgramAgentServer } from '../../mock/deepgram-agent-server';
import type { MockDeepgramAgentOptions } from '../../mock/deepgram-agent-server';
import { MockTwilioClient } from '../../mock/twilio-client';
import { DEEPGRAM_AGENT_CONFIG } from '../../supabase/functions/_shared/deepgram-agent-config';
import { FUNCTION_MAP } from '../../supabase/functions/_shared/deepgram-functions';
import {
  BUFFER_SIZE,
  handleTwilioBridge,
  type BridgeHandle,
  type BridgeSocket,
} from '../../supabase/functions/_shared/deepgram-relay-core';

type Finish = { outcome: string; failed: boolean };

const agents: MockDeepgramAgentServer[] = [];
const twilios: MockTwilioClient[] = [];
const relays: WebSocketServer[] = [];
const handles: BridgeHandle[] = [];

afterEach(async () => {
  for (const agent of agents.splice(0)) await agent.close();
  for (const twilio of twilios.splice(0)) await twilio.close();
  for (const relay of relays.splice(0)) await new Promise<void>((r) => relay.close(() => r()));
  await Promise.all(handles.splice(0).map((handle) => handle.done));
});

async function waitUntil(check: () => boolean, timeoutMs = 3_000): Promise<void> {
  const started = Date.now();
  while (!check()) {
    if (Date.now() - started > timeoutMs) throw new Error('Timed out waiting for state.');
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
}

async function createBridge(
  options: MockDeepgramAgentOptions & {
    validateStart?: () => boolean;
    connectFails?: boolean;
    finishes?: Finish[];
  } = {},
) {
  const agent = new MockDeepgramAgentServer(options);
  agents.push(agent);
  const agentUrl = await agent.listen();
  const relay = new WebSocketServer({ port: 0 });
  relays.push(relay);
  await new Promise<void>((resolve) => relay.once('listening', resolve));
  relay.on('connection', (socket) => {
    handles.push(
      handleTwilioBridge(socket as unknown as BridgeSocket, {
        connectAgent: () => {
          if (options.connectFails) throw new Error('DEEPGRAM_API_KEY not found');
          return new WebSocket(agentUrl, ['token', 'test-key']) as unknown as BridgeSocket;
        },
        loadAgentConfig: () => DEEPGRAM_AGENT_CONFIG,
        functionMap: FUNCTION_MAP,
        validateStart: options.validateStart,
        finishCall: async (_id, outcome, failed) => {
          options.finishes?.push({ outcome, failed });
        },
        log: () => undefined,
      }),
    );
  });
  const address = relay.address();
  if (!address || typeof address === 'string') throw new Error('Relay did not bind.');
  const twilio = new MockTwilioClient();
  twilios.push(twilio);
  await twilio.connect(`ws://127.0.0.1:${address.port}`);
  twilio.send({ event: 'connected' });
  twilio.start({
    callSid: 'CA_TEST',
    streamSid: 'MZ_TEST',
    customParameters: { callId: 'call-1' },
  });
  return { agent, twilio };
}

const inboundMedia = (twilio: MockTwilioClient, bytes: number, track = 'inbound') =>
  twilio.send({
    event: 'media',
    streamSid: 'MZ_TEST',
    media: { track, payload: Buffer.alloc(bytes, 0x7f).toString('base64') },
  });

describe('Twilio <-> Deepgram Voice Agent bridge (port of the reference main.py)', () => {
  it('connects with the token subprotocol and sends the unchanged Settings message first', async () => {
    const { agent } = await createBridge();
    await waitUntil(() => agent.receivedText.length > 0);
    expect(agent.subprotocols[0]).toContain('token');
    expect(agent.subprotocols[0]).toContain('test-key');
    expect(agent.receivedText[0]).toEqual(JSON.parse(JSON.stringify(DEEPGRAM_AGENT_CONFIG)));
  });

  it('forwards raw agent audio to Twilio as media events without conversion', async () => {
    const { twilio } = await createBridge();
    await twilio.waitForMessage((message) => message.event === 'media');
    const media = twilio.received.find((message) => message.event === 'media') as {
      streamSid: string;
      media: { payload: string };
    };
    expect(media.streamSid).toBe('MZ_TEST');
    expect(Buffer.from(media.media.payload, 'base64')).toEqual(Buffer.alloc(400, 0xff));
  });

  it('buffers inbound-track audio into 3200-byte chunks and ignores other tracks', async () => {
    const { agent, twilio } = await createBridge();
    await waitUntil(() => agent.receivedText.length > 0);
    expect(BUFFER_SIZE).toBe(3_200);
    for (let index = 0; index < 19; index += 1) inboundMedia(twilio, 160);
    inboundMedia(twilio, 160, 'outbound');
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(agent.receivedBinary).toHaveLength(0);
    inboundMedia(twilio, 160);
    await waitUntil(() => agent.receivedBinary.length === 1);
    expect(agent.receivedBinary[0]).toHaveLength(3_200);
  });

  it('sends Twilio a clear event when the agent reports UserStartedSpeaking (barge-in)', async () => {
    const { twilio } = await createBridge({ userStartedSpeaking: true });
    await twilio.waitForMessage((message) => message.event === 'clear');
    expect(twilio.received.find((message) => message.event === 'clear')).toEqual({
      event: 'clear',
      streamSid: 'MZ_TEST',
    });
  });

  it('runs a FunctionCallRequest and answers with the reference FunctionCallResponse shape', async () => {
    const { agent } = await createBridge({
      suppressAudio: true,
      functionCalls: [
        { id: 'f1', name: 'get_drug_info', arguments: '{"drug_name":"Aspirin"}' },
        {
          id: 'f2',
          name: 'place_order',
          arguments: '{"customer_name":"Asha","drug_name":"ibuprofen"}',
        },
        { id: 'f4', name: 'nope', arguments: '{}' },
        { id: 'f5', name: 'get_drug_info', arguments: '{}' },
      ],
    });
    await waitUntil(() => agent.receivedText.length >= 5);
    const responses = agent.receivedText.slice(1) as Array<{
      type: string;
      id: string;
      name: string;
      content: string;
    }>;
    expect(responses.every((response) => response.type === 'FunctionCallResponse')).toBe(true);
    expect(JSON.parse(responses[0].content)).toEqual({
      name: 'Acetylsalicylic Acid',
      description: 'Non-steroidal anti-inflammatory drug for pain relief and fever reduction',
      price: 5.99,
      quantity: 30,
    });
    const order = JSON.parse(responses[1].content) as { message: string; total: number };
    expect(order.total).toBe(7.99);
    expect(order.message).toMatch(/^Order \d+ placed: 20 Ibuprofen for \$7\.99$/);
    expect(JSON.parse(responses[2].content)).toEqual({ error: 'Unknown function: nope' });
    expect(responses[2]).toMatchObject({ id: 'f4', name: 'nope' });
    expect(JSON.parse(responses[3].content).error).toContain('Function call failed with:');
    expect(responses[3]).toMatchObject({ id: 'f5', name: 'get_drug_info' });
  });

  it('closes everything and records completion when Twilio sends stop', async () => {
    const finishes: Finish[] = [];
    const { twilio } = await createBridge({ finishes });
    await twilio.waitForMessage((message) => message.event === 'media');
    twilio.stop();
    await Promise.all(handles.map((handle) => handle.done));
    expect(finishes).toEqual([{ outcome: 'completed', failed: false }]);
  });

  it('does not open an agent session when the signed start parameters are invalid', async () => {
    const finishes: Finish[] = [];
    const { agent } = await createBridge({ validateStart: () => false, finishes });
    await Promise.all(handles.map((handle) => handle.done));
    expect(agent.receivedText).toHaveLength(0);
    // An unverified start must not touch any call row.
    expect(finishes).toEqual([]);
  });

  it('fails the call loudly when the Deepgram API key is missing', async () => {
    const finishes: Finish[] = [];
    await createBridge({ connectFails: true, finishes });
    await Promise.all(handles.map((handle) => handle.done));
    expect(finishes).toEqual([{ outcome: 'failed', failed: true }]);
  });
});
