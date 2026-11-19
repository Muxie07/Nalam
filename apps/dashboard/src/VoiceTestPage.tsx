import { useCallback, useEffect, useRef, useState } from 'react';

type ConnectionState =
  | 'checking'
  | 'offline'
  | 'ready'
  | 'connecting'
  | 'listening'
  | 'speaking'
  | 'stopping'
  | 'stopped'
  | 'error';
type TranscriptLine = { role: 'user' | 'assistant'; text: string };
type VoiceServerMessage = {
  type?: string;
  state?: string;
  model?: string;
  code?: string;
  message?: string;
  reason?: string;
  role?: 'user' | 'assistant';
  text?: string;
  data?: string;
  sampleRate?: number;
};

const BACKEND_URL = 'http://127.0.0.1:8787';

function bytesToBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  let binary = '';
  for (let offset = 0; offset < bytes.length; offset += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(offset, offset + 0x8000));
  }
  return btoa(binary);
}

function pcm24kFromBase64(encoded: string): Int16Array {
  const binary = atob(encoded);
  const view = new DataView(new ArrayBuffer(binary.length));
  for (let index = 0; index < binary.length; index += 1)
    view.setUint8(index, binary.charCodeAt(index));
  if (binary.length % 2 !== 0) throw new Error('Gemini returned an incomplete PCM audio frame.');
  const samples = new Int16Array(binary.length / 2);
  for (let index = 0; index < samples.length; index += 1)
    samples[index] = view.getInt16(index * 2, true);
  return samples;
}

function mergeTranscript(lines: TranscriptLine[], role: 'user' | 'assistant', text: string) {
  const previous = lines.at(-1);
  if (!previous || previous.role !== role) return [...lines, { role, text }];
  if (text.startsWith(previous.text)) return [...lines.slice(0, -1), { role, text }];
  if (previous.text.startsWith(text)) return lines;
  return [...lines.slice(0, -1), { role, text: `${previous.text} ${text}` }];
}

function microphoneError(error: unknown): string {
  if (error instanceof DOMException) {
    if (error.name === 'NotAllowedError' || error.name === 'SecurityError')
      return 'Microphone permission was denied. Allow microphone access for localhost in your browser settings, then try again.';
    if (error.name === 'NotFoundError')
      return 'No microphone was found. Connect a microphone and try again.';
    if (error.name === 'NotReadableError')
      return 'The microphone is unavailable or already in use by another application.';
  }
  return error instanceof Error ? error.message : 'Could not start the microphone.';
}

export default function VoiceTestPage() {
  const [state, setState] = useState<ConnectionState>('checking');
  const [backendMessage, setBackendMessage] = useState('Checking the local voice-test server…');
  const [model, setModel] = useState('gemini-3.8-live');
  const [error, setError] = useState('');
  const [acceptedCost, setAcceptedCost] = useState(false);
  const [transcript, setTranscript] = useState<TranscriptLine[]>([]);
  const [elapsedMs, setElapsedMs] = useState(0);
  const [toolNotice, setToolNotice] = useState('');
  const audioContextRef = useRef<AudioContext | null>(null);
  const playbackContextRef = useRef<AudioContext | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const sourceRef = useRef<MediaStreamAudioSourceNode | null>(null);
  const processorRef = useRef<AudioWorkletNode | null>(null);
  const muteRef = useRef<GainNode | null>(null);
  const socketRef = useRef<WebSocket | null>(null);
  const playbackRef = useRef<Set<AudioBufferSourceNode>>(new Set());
  const playbackEndRef = useRef(0);
  const startedAtRef = useRef(0);
  const userStoppedRef = useRef(false);
  const sessionFailedRef = useRef(false);

  const releaseAudio = useCallback(() => {
    processorRef.current?.port.close();
    processorRef.current?.disconnect();
    sourceRef.current?.disconnect();
    muteRef.current?.disconnect();
    for (const source of playbackRef.current) {
      try {
        source.stop();
      } catch {
        // The source may already have completed.
      }
    }
    playbackRef.current.clear();
    for (const track of streamRef.current?.getTracks() ?? []) track.stop();
    const context = audioContextRef.current;
    const playbackContext = playbackContextRef.current;
    audioContextRef.current = null;
    playbackContextRef.current = null;
    void context?.close().catch(() => undefined);
    if (playbackContext && playbackContext !== context)
      void playbackContext.close().catch(() => undefined);
    processorRef.current = null;
    sourceRef.current = null;
    muteRef.current = null;
    streamRef.current = null;
    playbackEndRef.current = 0;
  }, []);

  const stopSession = useCallback(() => {
    userStoppedRef.current = true;
    setState('stopping');
    const socket = socketRef.current;
    if (socket?.readyState === WebSocket.OPEN) socket.send(JSON.stringify({ type: 'stop' }));
    if (socket && socket.readyState < WebSocket.CLOSING) socket.close(1000, 'stopped by user');
    socketRef.current = null;
    releaseAudio();
    setState('stopped');
  }, [releaseAudio]);

  useEffect(() => {
    let active = true;
    void fetch(`${BACKEND_URL}/health`)
      .then(async (response) => {
        const result = (await response.json()) as {
          ready?: boolean;
          model?: string;
          code?: string;
        };
        if (!active) return;
        setModel(result.model ?? 'gemini-3.8-live');
        if (response.ok && result.ready) {
          setState('ready');
          setBackendMessage(
            'Local backend is running and a server-side Gemini credential is configured. Google will verify it when you connect.',
          );
        } else {
          setState('offline');
          setBackendMessage(
            result.code === 'missing_api_key'
              ? 'Gemini API key is missing. Add it to the server-side Supabase functions env file.'
              : 'Gemini API credential is missing or malformed. Check the server-side env file; credentials are checked by Google when connecting.',
          );
        }
      })
      .catch(() => {
        if (!active) return;
        setState('offline');
        setBackendMessage(
          'Local voice-test server is not running. Start it with npm run voice:test:server.',
        );
      });
    return () => {
      active = false;
      socketRef.current?.close(1000, 'page closed');
      releaseAudio();
    };
  }, [releaseAudio]);

  useEffect(() => {
    if (state !== 'connecting' && state !== 'listening' && state !== 'speaking') return;
    const timer = window.setInterval(() => {
      if (startedAtRef.current) setElapsedMs(Date.now() - startedAtRef.current);
    }, 250);
    return () => window.clearInterval(timer);
  }, [state]);

  const startSession = async () => {
    if (!acceptedCost || state !== 'ready') return;
    setState('connecting');
    setError('');
    setTranscript([]);
    setToolNotice('');
    setElapsedMs(0);
    userStoppedRef.current = false;
    sessionFailedRef.current = false;
    try {
      if (!navigator.mediaDevices?.getUserMedia || !('audioWorklet' in AudioContext.prototype))
        throw new Error(
          'This browser does not support microphone streaming. Use current Chrome or Edge.',
        );
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          channelCount: 1,
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
      });
      streamRef.current = stream;
      if (userStoppedRef.current) {
        for (const track of stream.getTracks()) track.stop();
        streamRef.current = null;
        return;
      }
      const context = new AudioContext({ sampleRate: 16_000 });
      if (context.sampleRate !== 16_000) {
        await context.close();
        throw new Error(
          'The browser could not provide the 16 kHz PCM input Gemini Live requires. Use current Chrome or Edge.',
        );
      }
      audioContextRef.current = context;
      const playbackContext = new AudioContext();
      playbackContextRef.current = playbackContext;
      await context.audioWorklet.addModule('/voice-test-processor.js');
      await context.resume();
      await playbackContext.resume();
      if (userStoppedRef.current) {
        releaseAudio();
        return;
      }
      const source = context.createMediaStreamSource(stream);
      const processor = new AudioWorkletNode(context, 'nalam-pcm-capture', {
        numberOfInputs: 1,
        numberOfOutputs: 1,
        channelCount: 1,
        channelCountMode: 'explicit',
        channelInterpretation: 'speakers',
        outputChannelCount: [1],
      });
      const mute = context.createGain();
      mute.gain.value = 0;
      processor.port.onmessage = (event: MessageEvent<ArrayBuffer>) => {
        const socket = socketRef.current;
        if (socket?.readyState === WebSocket.OPEN)
          socket.send(JSON.stringify({ type: 'audio', data: bytesToBase64(event.data) }));
      };
      source.connect(processor);
      processor.connect(mute);
      mute.connect(context.destination);
      sourceRef.current = source;
      processorRef.current = processor;
      muteRef.current = mute;

      const socket = new WebSocket('ws://127.0.0.1:8787/voice-test');
      socketRef.current = socket;
      startedAtRef.current = Date.now();
      socket.onopen = () => socket.send(JSON.stringify({ type: 'start' }));
      socket.onmessage = (event: MessageEvent<string>) => {
        let message: VoiceServerMessage;
        try {
          message = JSON.parse(event.data) as VoiceServerMessage;
        } catch {
          setError('The local backend returned an invalid response.');
          sessionFailedRef.current = true;
          return;
        }
        if (message.type === 'status') {
          if (message.model) setModel(message.model);
          if (message.state === 'ready') setState('listening');
          if (message.state === 'speaking') setState('speaking');
          if (message.state === 'connecting') setState('connecting');
        } else if (message.type === 'transcript' && message.text && message.role) {
          setTranscript((lines) => mergeTranscript(lines, message.role!, message.text!));
        } else if (message.type === 'audio' && message.data) {
          try {
            const playbackContext = playbackContextRef.current;
            if (!playbackContext) return;
            const samples = pcm24kFromBase64(message.data);
            const buffer = playbackContext.createBuffer(
              1,
              samples.length,
              message.sampleRate ?? 24_000,
            );
            const channel = buffer.getChannelData(0);
            for (let index = 0; index < samples.length; index += 1)
              channel[index] = samples[index] / 32768;
            const sourceNode = playbackContext.createBufferSource();
            sourceNode.buffer = buffer;
            sourceNode.connect(playbackContext.destination);
            const startAt = Math.max(playbackContext.currentTime + 0.025, playbackEndRef.current);
            playbackEndRef.current = startAt + buffer.duration;
            playbackRef.current.add(sourceNode);
            sourceNode.onended = () => playbackRef.current.delete(sourceNode);
            sourceNode.start(startAt);
          } catch (audioError) {
            setError(
              audioError instanceof Error ? audioError.message : 'Could not play Gemini audio.',
            );
          }
        } else if (message.type === 'interrupted') {
          for (const sourceNode of playbackRef.current) {
            try {
              sourceNode.stop();
            } catch {
              // The source may already have completed.
            }
          }
          playbackRef.current.clear();
          playbackEndRef.current = 0;
          setState('listening');
        } else if (message.type === 'tool' || message.type === 'urgent') {
          setToolNotice(message.message ?? 'Local test tool activity.');
        } else if (message.type === 'error') {
          setError(message.message ?? 'Gemini Live session failed.');
          sessionFailedRef.current = true;
          setState('error');
          releaseAudio();
        } else if (message.type === 'ended') {
          if (message.reason === 'four_minute_limit')
            setToolNotice('The four-minute local test limit was reached.');
          setState(sessionFailedRef.current ? 'error' : 'stopped');
          releaseAudio();
        }
      };
      socket.onerror = () => {
        if (userStoppedRef.current) return;
        setError(
          'Cannot connect to the local voice-test backend. Check that it is running on port 8787.',
        );
        sessionFailedRef.current = true;
        setState('error');
        releaseAudio();
      };
      socket.onclose = () => {
        socketRef.current = null;
        if (userStoppedRef.current) setState('stopped');
        else if (!sessionFailedRef.current) setState('stopped');
        releaseAudio();
      };
    } catch (startError) {
      releaseAudio();
      setError(microphoneError(startError));
      setState('error');
    }
  };

  const minutes = Math.floor(elapsedMs / 60_000);
  const seconds = Math.floor((elapsedMs % 60_000) / 1_000)
    .toString()
    .padStart(2, '0');
  const sessionActive = state === 'connecting' || state === 'listening' || state === 'speaking';

  return (
    <section className="voice-test-page">
      <div className="page-heading">
        <span className="eyebrow">LOCAL DEVELOPMENT</span>
        <h1>Voice test</h1>
        <p>
          Talk to NALAM through your microphone and hear Gemini Live respond. This never uses
          Twilio.
        </p>
      </div>

      <div className="voice-test-grid">
        <section className="panel voice-test-main">
          <div className="panel-heading">
            <div>
              <span className="eyebrow">SESSION</span>
              <h2>Browser voice conversation</h2>
            </div>
            <span className={`voice-state voice-state-${state}`} role="status">
              {state === 'checking'
                ? 'Checking…'
                : state === 'offline'
                  ? 'Not ready'
                  : state === 'connecting'
                    ? 'Connecting'
                    : state === 'speaking'
                      ? 'AI speaking'
                      : state === 'listening'
                        ? 'Listening'
                        : state === 'stopping'
                          ? 'Stopping'
                          : state === 'error'
                            ? 'Error'
                            : state === 'stopped'
                              ? 'Stopped'
                              : 'Ready'}
            </span>
          </div>
          <p className="voice-backend-status">
            {backendMessage} Model: <code>{model}</code>
          </p>
          <div className="voice-cost-card" role="note">
            <strong>Gemini usage and privacy</strong>
            <p>
              Starting sends live microphone audio to Google Gemini. Google currently lists a free
              tier for this model, but your account quota and billing status are not visible here.
              If paid standard usage applies, its listed audio rates are $0.005/min input and
              $0.018/min output; actual cost varies with audio and conversation context. This test
              stops after four minutes.
            </p>
            <p>
              NALAM does not save this test’s audio, transcript, or symptom answers. Advisory and
              facility lookups are unavailable; tool responses are local simulations. Avoid sharing
              real patient information.
            </p>
            <label className="voice-cost-accept">
              <input
                type="checkbox"
                checked={acceptedCost}
                onChange={(event) => setAcceptedCost(event.target.checked)}
                disabled={sessionActive}
              />
              <span>
                I understand that microphone audio is sent to Google and may incur Gemini API
                charges.
              </span>
            </label>
          </div>
          <div className="voice-test-actions">
            {!sessionActive ? (
              <button
                className="primary-button"
                onClick={() => void startSession()}
                disabled={!acceptedCost || state !== 'ready'}
              >
                ▶ &nbsp;Start Voice Test
              </button>
            ) : (
              <button className="outline-button" onClick={stopSession}>
                ■ &nbsp;Stop session
              </button>
            )}
            {sessionActive && (
              <span className="voice-session-timer">
                {minutes}:{seconds} / 4:00
              </span>
            )}
          </div>
          {error && (
            <p className="voice-error" role="alert">
              {error}
            </p>
          )}
          {toolNotice && (
            <p className="voice-tool-notice" role="status">
              {toolNotice}
            </p>
          )}
        </section>

        <section className="panel voice-transcript-panel">
          <div className="panel-heading">
            <div>
              <span className="eyebrow">LIVE TRANSCRIPT</span>
              <h2>Conversation</h2>
            </div>
            <span className="voice-transcript-label">When Gemini provides it</span>
          </div>
          {transcript.length ? (
            <ol className="voice-transcript-list" aria-live="polite">
              {transcript.map((line, index) => (
                <li
                  className={`voice-transcript-line voice-transcript-${line.role}`}
                  key={`${index}-${line.role}`}
                >
                  <strong>{line.role === 'user' ? 'You' : 'NALAM AI'}</strong>
                  <span>{line.text}</span>
                </li>
              ))}
            </ol>
          ) : (
            <div className="voice-transcript-empty">
              <span>◖</span>
              <strong>No transcript yet</strong>
              <small>Start the voice test. Audio is streamed directly to Gemini Live.</small>
            </div>
          )}
        </section>
      </div>
      <p className="voice-test-footnote">
        Local tools do not create calls, records, symptom reports, or urgent notifications. For a
        real emergency, contact local emergency services directly.
      </p>
    </section>
  );
}
