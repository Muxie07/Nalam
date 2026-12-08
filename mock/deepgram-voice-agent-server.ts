/** Stand-in for the Deepgram Voice Agent used by the browser voice tests. */
import { WebSocket, WebSocketServer } from 'ws';

export class MockVoiceAgentServer {
  private readonly server = new WebSocketServer({ port: 0 });
  private socket?: WebSocket;
  readonly text: Array<Record<string, unknown>> = [];
  readonly audio: Buffer[] = [];
  connectionsTotal = 0;
  /** Set false to leave the Settings message unanswered. */
  applySettings = true;

  constructor() {
    this.server.on('connection', (socket) => {
      this.socket = socket;
      this.connectionsTotal += 1;
      socket.on('message', (data, isBinary) => {
        if (isBinary) {
          this.audio.push(Buffer.from(data as Buffer));
          return;
        }
        const message = JSON.parse(data.toString()) as Record<string, unknown>;
        this.text.push(message);
        if (message.type === 'Settings' && this.applySettings) {
          this.send({ type: 'Welcome', request_id: 'mock' });
          this.send({ type: 'SettingsApplied' });
        }
      });
    });
  }

  async listen(): Promise<string> {
    await new Promise<void>((resolve) => {
      if (this.server.address()) resolve();
      else this.server.once('listening', resolve);
    });
    const address = this.server.address();
    if (!address || typeof address === 'string') throw new Error('Mock agent did not bind.');
    return `ws://127.0.0.1:${address.port}`;
  }

  get openConnections(): number {
    return [...this.server.clients].filter((client) => client.readyState === WebSocket.OPEN).length;
  }

  send(message: Record<string, unknown>): void {
    this.socket?.send(JSON.stringify(message));
  }

  sendAudio(chunk: Buffer): void {
    this.socket?.send(chunk, { binary: true });
  }

  callFunction(id: string, name: string, args: Record<string, unknown>): void {
    this.send({
      type: 'FunctionCallRequest',
      functions: [{ id, name, arguments: JSON.stringify(args), client_side: true }],
    });
  }

  functionResult(id: string): Record<string, unknown> | undefined {
    const response = this.text.find(
      (message) => message.type === 'FunctionCallResponse' && message.id === id,
    );
    return response ? (JSON.parse(String(response.content)) as Record<string, unknown>) : undefined;
  }

  drop(): void {
    this.socket?.close(1011, 'mock failure');
  }

  async close(): Promise<void> {
    for (const client of this.server.clients) client.terminate();
    await new Promise<void>((resolve) => this.server.close(() => resolve()));
  }
}
