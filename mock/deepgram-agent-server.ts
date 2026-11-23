import { WebSocket, WebSocketServer } from 'ws';

export interface MockAgentFunctionCall {
  id: string;
  name: string;
  arguments: string;
}

export interface MockDeepgramAgentOptions {
  /** FunctionCallRequest messages sent, one request each, after SettingsApplied. */
  functionCalls?: MockAgentFunctionCall[];
  /** Send a UserStartedSpeaking event after the first audio. */
  userStartedSpeaking?: boolean;
  /** Send no agent audio after SettingsApplied. */
  suppressAudio?: boolean;
}

/** Stand-in for wss://agent.deepgram.com/v1/agent/converse used by the integration tests. */
export class MockDeepgramAgentServer {
  private readonly server: WebSocketServer;
  private address = '';
  readonly receivedText: Array<Record<string, unknown>> = [];
  readonly receivedBinary: Buffer[] = [];
  readonly subprotocols: string[][] = [];

  constructor(private readonly options: MockDeepgramAgentOptions = {}) {
    this.server = new WebSocketServer({
      port: 0,
      handleProtocols: (protocols) => {
        this.subprotocols.push([...protocols]);
        // Deepgram echoes the "token" subprotocol back.
        return protocols.has('token') ? 'token' : false;
      },
    });
    this.server.on('connection', (socket) => this.handle(socket));
  }

  async listen(): Promise<string> {
    await new Promise<void>((resolve) => {
      if (this.server.address()) resolve();
      else this.server.once('listening', resolve);
    });
    const address = this.server.address();
    if (!address || typeof address === 'string') throw new Error('Mock agent did not bind.');
    this.address = `ws://127.0.0.1:${address.port}`;
    return this.address;
  }

  async close(): Promise<void> {
    for (const client of this.server.clients) client.close();
    await new Promise<void>((resolve, reject) =>
      this.server.close((error) => (error ? reject(error) : resolve())),
    );
  }

  private handle(socket: WebSocket): void {
    socket.send(JSON.stringify({ type: 'Welcome', request_id: 'mock-request' }));
    socket.on('message', (data, isBinary) => {
      if (isBinary) {
        this.receivedBinary.push(Buffer.from(data as Buffer));
        return;
      }
      const message = JSON.parse(data.toString()) as Record<string, unknown>;
      this.receivedText.push(message);
      if (message.type === 'Settings') {
        socket.send(JSON.stringify({ type: 'SettingsApplied' }));
        if (!this.options.suppressAudio) {
          // 400 bytes of mu-law audio (raw bytes, as Deepgram sends).
          socket.send(Buffer.alloc(400, 0xff), { binary: true });
        }
        if (this.options.userStartedSpeaking)
          socket.send(JSON.stringify({ type: 'UserStartedSpeaking' }));
        for (const call of this.options.functionCalls ?? []) {
          socket.send(
            JSON.stringify({
              type: 'FunctionCallRequest',
              functions: [{ ...call, client_side: true }],
            }),
          );
        }
      }
    });
  }
}
