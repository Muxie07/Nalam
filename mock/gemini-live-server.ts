import { WebSocket, WebSocketServer } from 'ws';
import { pcm16ToBytes } from '../supabase/functions/_shared/audio';

export interface MockFunctionCall {
  name: string;
  args: Record<string, unknown>;
  id: string;
}

export interface MockGeminiOptions {
  toolCall?: MockFunctionCall;
  toolCalls?: MockFunctionCall[];
  toolCallShape?: 'part' | 'top-level';
  interruptAfterAudio?: boolean;
  suppressGreetingAudio?: boolean;
}

function syntheticPcm24k(): string {
  const samples = new Int16Array(4_800);
  for (let index = 0; index < samples.length; index += 1) {
    samples[index] = Math.round(Math.sin((2 * Math.PI * 440 * index) / 24_000) * 1_800);
  }
  return Buffer.from(pcm16ToBytes(samples)).toString('base64');
}

export class MockGeminiLiveServer {
  private readonly server = new WebSocketServer({ port: 0 });
  private readonly options: MockGeminiOptions;
  private address = '';
  readonly received: unknown[] = [];

  constructor(options: MockGeminiOptions = {}) {
    this.options = options;
    this.server.on('connection', (socket) => this.handle(socket));
  }

  async listen(): Promise<string> {
    await new Promise<void>((resolve, reject) => {
      if (this.server.address()) resolve();
      else {
        this.server.once('listening', resolve);
        this.server.once('error', reject);
      }
    });
    const address = this.server.address();
    if (!address || typeof address === 'string')
      throw new Error('Mock model server did not bind a TCP port.');
    this.address = `ws://127.0.0.1:${address.port}`;
    return this.address;
  }

  url(): string {
    if (!this.address) throw new Error('Mock model server has not started.');
    return this.address;
  }

  async close(): Promise<void> {
    for (const client of this.server.clients) client.close();
    await new Promise<void>((resolve, reject) =>
      this.server.close((error) => (error ? reject(error) : resolve())),
    );
  }

  private handle(socket: WebSocket): void {
    let nextTool = 0;
    const toolCalls =
      this.options.toolCalls ?? (this.options.toolCall ? [this.options.toolCall] : []);
    const sendTool = () => {
      const call = toolCalls[nextTool];
      if (!call) return;
      nextTool += 1;
      if (this.options.toolCallShape === 'part') {
        socket.send(
          JSON.stringify({
            serverContent: {
              modelTurn: {
                parts: [{ functionCall: { id: call.id, name: call.name, args: call.args } }],
              },
            },
          }),
        );
      } else {
        socket.send(JSON.stringify({ toolCall: { functionCalls: [call] } }));
      }
    };
    socket.on('message', (data) => {
      let message: Record<string, unknown>;
      try {
        message = JSON.parse(data.toString()) as Record<string, unknown>;
      } catch {
        socket.close(1003, 'Expected JSON');
        return;
      }
      this.received.push(message);
      if ('setup' in message) {
        socket.send(JSON.stringify({ setupComplete: {} }));
        return;
      }
      const realtimeInput = message.realtimeInput as { text?: string; audio?: unknown } | undefined;
      const inputText = realtimeInput?.text?.toLowerCase() ?? '';
      if (
        inputText.includes('speak first') ||
        inputText.includes('silent') ||
        inputText.includes('time limit')
      ) {
        if (inputText.includes('speak first') && this.options.suppressGreetingAudio) return;
        socket.send(
          JSON.stringify({
            serverContent: {
              modelTurn: {
                parts: [
                  { inlineData: { mimeType: 'audio/pcm;rate=24000', data: syntheticPcm24k() } },
                ],
              },
              turnComplete: true,
            },
          }),
        );
        return;
      }
      if ('toolResponse' in message) {
        sendTool();
        return;
      }
      if (realtimeInput?.audio) {
        if (this.options.interruptAfterAudio) {
          socket.send(JSON.stringify({ serverContent: { interrupted: true } }));
        }
        sendTool();
      }
    });
  }
}
