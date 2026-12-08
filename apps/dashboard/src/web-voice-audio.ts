/** Browser audio for the voice demo: 16 kHz microphone capture and 24 kHz playback. */
// Imported as a URL so Vite serves and bundles it; `apps/dashboard/public` is not Vite's
// public directory.
import captureWorkletUrl from '../public/voice-test-processor.js?url&no-inline';

export interface Microphone {
  setMuted(muted: boolean): void;
  stop(): void;
}

export async function startMicrophone(onFrame: (frame: ArrayBuffer) => void): Promise<Microphone> {
  if (!navigator.mediaDevices?.getUserMedia || !('audioWorklet' in AudioContext.prototype))
    throw new Error('This browser does not support microphone streaming. Use Chrome or Edge.');
  const stream = await navigator.mediaDevices.getUserMedia({
    audio: {
      channelCount: 1,
      echoCancellation: true,
      noiseSuppression: true,
      autoGainControl: true,
    },
  });
  let context: AudioContext | undefined;
  const release = () => {
    for (const track of stream.getTracks()) track.stop();
    void context?.close().catch(() => undefined);
  };
  try {
    context = new AudioContext({ sampleRate: 16_000 });
    if (context.sampleRate !== 16_000)
      throw new Error('The browser could not capture 16 kHz audio. Use Chrome or Edge.');
    await context.audioWorklet.addModule(captureWorkletUrl);
    await context.resume();
    const source = context.createMediaStreamSource(stream);
    const processor = new AudioWorkletNode(context, 'nalam-pcm-capture', {
      numberOfInputs: 1,
      numberOfOutputs: 1,
      channelCount: 1,
      channelCountMode: 'explicit',
      channelInterpretation: 'speakers',
      outputChannelCount: [1],
    });
    // The worklet must reach the destination to run; zero gain avoids local echo.
    const silence = context.createGain();
    silence.gain.value = 0;
    let muted = false;
    processor.port.onmessage = (event: MessageEvent<ArrayBuffer>) => {
      if (!muted) onFrame(event.data);
    };
    source.connect(processor);
    processor.connect(silence);
    silence.connect(context.destination);
    return {
      setMuted(next) {
        muted = next;
        for (const track of stream.getAudioTracks()) track.enabled = !next;
      },
      stop() {
        processor.port.close();
        processor.disconnect();
        source.disconnect();
        release();
      },
    };
  } catch (error) {
    release();
    throw error;
  }
}

export interface PcmPlayer {
  enqueue(chunk: ArrayBuffer): void;
  /** Barge-in: drop everything queued or playing. */
  interrupt(): void;
  isIdle(): boolean;
  close(): void;
}

export async function createPcmPlayer(
  onDrained: () => void,
  sampleRate = 24_000,
): Promise<PcmPlayer> {
  const context = new AudioContext();
  await context.resume();
  const playing = new Set<AudioBufferSourceNode>();
  let endsAt = 0;
  let leftover: number | undefined;

  const interrupt = () => {
    for (const source of playing) {
      source.onended = null;
      source.stop();
    }
    playing.clear();
    endsAt = 0;
    leftover = undefined;
  };

  return {
    enqueue(chunk) {
      let bytes = new Uint8Array(chunk);
      // A 16-bit sample may be split across two network frames.
      if (leftover !== undefined) {
        const joined = new Uint8Array(bytes.length + 1);
        joined[0] = leftover;
        joined.set(bytes, 1);
        bytes = joined;
        leftover = undefined;
      }
      if (bytes.length % 2 !== 0) {
        leftover = bytes[bytes.length - 1];
        bytes = bytes.subarray(0, bytes.length - 1);
      }
      if (!bytes.length) return;
      const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
      const buffer = context.createBuffer(1, bytes.length / 2, sampleRate);
      const channel = buffer.getChannelData(0);
      for (let index = 0; index < channel.length; index += 1)
        channel[index] = view.getInt16(index * 2, true) / 32_768;
      const source = context.createBufferSource();
      source.buffer = buffer;
      source.connect(context.destination);
      const startAt = Math.max(context.currentTime + 0.025, endsAt);
      endsAt = startAt + buffer.duration;
      playing.add(source);
      source.onended = () => {
        playing.delete(source);
        if (!playing.size) onDrained();
      };
      source.start(startAt);
    },
    interrupt,
    isIdle: () => playing.size === 0,
    close() {
      interrupt();
      void context.close().catch(() => undefined);
    },
  };
}
