import { WebSocket } from 'ws';

export interface TwilioStartParameters {
  callSid: string;
  streamSid: string;
  customParameters: Record<string, string>;
}

export class MockTwilioClient {
  private socket?: WebSocket;
  private streamSid = 'MZ_TEST';
  readonly received: Array<Record<string, unknown>> = [];
  private readonly messages: Array<() => void> = [];

  async connect(relayUrl: string): Promise<void> {
    const client = new WebSocket(relayUrl);
    await new Promise<void>((resolve, reject) => {
      client.once('open', resolve);
      client.once('error', reject);
    });
    this.socket = client;
    client.on('message', (data) => {
      try {
        this.received.push(JSON.parse(data.toString()) as Record<string, unknown>);
        this.messages.splice(0).forEach((resolve) => resolve());
      } catch {
        client.close(1003, 'Expected JSON');
      }
    });
  }

  start(parameters: TwilioStartParameters): void {
    this.streamSid = parameters.streamSid;
    this.send({
      event: 'start',
      streamSid: parameters.streamSid,
      start: {
        callSid: parameters.callSid,
        streamSid: parameters.streamSid,
        customParameters: parameters.customParameters,
      },
    });
  }

  media(payload: string): void {
    this.send({ event: 'media', streamSid: this.streamSid, media: { payload } });
  }

  feedAudioFrames(frames: Uint8Array[]): void {
    for (const frame of frames) this.media(Buffer.from(frame).toString('base64'));
  }

  stop(): void {
    this.send({ event: 'stop', streamSid: this.streamSid });
  }

  send(message: unknown): void {
    if (!this.socket || this.socket.readyState !== WebSocket.OPEN)
      throw new Error('Mock Twilio socket is not open.');
    this.socket.send(JSON.stringify(message));
  }

  async waitForMessage(
    predicate: (message: Record<string, unknown>) => boolean,
    timeoutMs = 2_000,
  ) {
    const existing = this.received.find(predicate);
    if (existing) return existing;
    return await new Promise<Record<string, unknown>>((resolve, reject) => {
      const timer = setTimeout(
        () => reject(new Error('Timed out waiting for a mock Twilio message.')),
        timeoutMs,
      );
      const check = () => {
        const found = this.received.find(predicate);
        if (found) {
          clearTimeout(timer);
          resolve(found);
        } else {
          this.messages.push(check);
        }
      };
      this.messages.push(check);
    });
  }

  async close(): Promise<void> {
    this.socket?.close();
  }
}
