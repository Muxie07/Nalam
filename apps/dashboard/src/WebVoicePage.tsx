import { useCallback, useEffect, useRef, useState } from 'react';
import {
  type ConversationRecorder,
  createPcmPlayer,
  type Microphone,
  type PcmPlayer,
  startConversationRecorder,
  startMicrophone,
} from './web-voice-audio';

const RELAY_URL = import.meta.env.VITE_WEB_VOICE_URL || 'ws://127.0.0.1:8788/web-voice';

type Phase =
  | 'idle'
  | 'requesting_mic'
  | 'connecting'
  | 'listening'
  | 'thinking'
  | 'speaking'
  | 'ending'
  | 'ended'
  | 'error';

const PHASE_LABELS: Record<Phase, string> = {
  idle: 'Ready',
  requesting_mic: 'Waiting for microphone',
  connecting: 'Connecting',
  listening: 'Listening',
  thinking: 'Thinking',
  speaking: 'NALAM speaking',
  ending: 'Ending',
  ended: 'Ended',
  error: 'Error',
};

const RESULT_LABELS: Record<string, string> = {
  green: 'Green: no health problem reported',
  follow_up: 'Follow-up: a health problem was reported',
  see_doctor_today: 'See a doctor today',
  urgent: 'Urgent: danger sign reported',
};

interface RelayMessage {
  type?: string;
  state?: Phase;
  role?: 'user' | 'assistant';
  text?: string;
  status?: string;
  level?: string;
  reasons?: string[];
  reason?: string;
  message?: string;
  saving?: boolean;
  maxSessionMs?: number;
  provider?: string;
  tamil?: string;
  origin?: { label?: string; precision?: string };
  results?: FacilityResult[];
}

/** A verified government facility returned by find_nearby_government_hospitals. */
interface FacilityResult {
  name: string;
  type: string;
  address: string;
  distance_km: number | null;
  location_approximate: boolean;
  drive_minutes: number | null;
  phone: string | null;
  directions_url: string;
}

const PROVIDER_LABELS: Record<string, string> = {
  gemini: 'Google Gemini Live',
  deepgram: 'Deepgram Voice Agent',
};

function describeError(error: unknown): string {
  if (error instanceof DOMException) {
    if (error.name === 'NotAllowedError' || error.name === 'SecurityError')
      return 'Microphone permission was denied. Allow microphone access for this site, then try again.';
    if (error.name === 'NotFoundError') return 'No microphone was found.';
    if (error.name === 'NotReadableError')
      return 'The microphone is in use by another application.';
  }
  return error instanceof Error ? error.message : 'The voice session could not start.';
}

export default function WebVoicePage({
  getAccessToken,
}: {
  getAccessToken: () => Promise<string | null>;
}) {
  const [phase, setPhase] = useState<Phase>('idle');
  const [muted, setMuted] = useState(false);
  const [accepted, setAccepted] = useState(false);
  const [error, setError] = useState('');
  const [urgent, setUrgent] = useState('');
  const [consent, setConsent] = useState('unknown');
  const [result, setResult] = useState<{ level: string; reasons: string[] } | null>(null);
  const [saving, setSaving] = useState<boolean | null>(null);
  const [limitSeconds, setLimitSeconds] = useState(240);
  const [elapsed, setElapsed] = useState(0);
  const [lines, setLines] = useState<
    Array<{ role: 'user' | 'assistant'; text: string; tamil?: string }>
  >([]);
  const [provider, setProvider] = useState('');
  const [facilities, setFacilities] = useState<{
    origin: string;
    results: FacilityResult[];
  } | null>(null);
  const [locationNote, setLocationNote] = useState('');
  const socketRef = useRef<WebSocket | null>(null);
  const microphoneRef = useRef<Microphone | null>(null);
  const playerRef = useRef<PcmPlayer | null>(null);
  const recorderRef = useRef<ConversationRecorder | null>(null);
  const [record, setRecord] = useState(false);
  const [recording, setRecording] = useState<{ url: string; name: string } | null>(null);
  const awaitingDrainRef = useRef(false);
  /** Increments on every start and end, so a superseded start cannot revive a session. */
  const attemptRef = useRef(0);

  const release = useCallback(() => {
    // Stopped first, while the microphone and the agent's voice are still connected.
    const recorder = recorderRef.current;
    recorderRef.current = null;
    if (recorder)
      void recorder.stop().then((blob) => {
        if (!blob.size) return;
        const stamp = new Date().toISOString().slice(0, 19).replaceAll(':', '-');
        setRecording({ url: URL.createObjectURL(blob), name: `nalam-voice-demo-${stamp}.webm` });
      });
    microphoneRef.current?.stop();
    microphoneRef.current = null;
    playerRef.current?.close();
    playerRef.current = null;
    awaitingDrainRef.current = false;
  }, []);

  useEffect(
    () => () => {
      attemptRef.current += 1;
      socketRef.current?.close(1000, 'page closed');
      socketRef.current = null;
      release();
    },
    [release],
  );

  const active = !['idle', 'ended', 'error'].includes(phase);
  const live = ['listening', 'thinking', 'speaking'].includes(phase);

  useEffect(() => {
    if (!live) return;
    const timer = window.setInterval(() => setElapsed((value) => value + 1), 1_000);
    return () => window.clearInterval(timer);
  }, [live]);

  const send = (message: Record<string, unknown>) => {
    const socket = socketRef.current;
    if (socket?.readyState === WebSocket.OPEN) socket.send(JSON.stringify(message));
  };

  const failWith = (message: string) => {
    attemptRef.current += 1;
    setError(message);
    setPhase('error');
    socketRef.current?.close(1000, 'client error');
    socketRef.current = null;
    release();
  };

  const end = () => {
    send({ type: 'end' });
    // Release the microphone at once; the relay confirms with `ended`.
    microphoneRef.current?.stop();
    microphoneRef.current = null;
    playerRef.current?.interrupt();
    if (socketRef.current) setPhase('ending');
    else {
      attemptRef.current += 1;
      release();
      setPhase('ended');
    }
  };

  const toggleMute = () => {
    const next = !muted;
    setMuted(next);
    microphoneRef.current?.setMuted(next);
    send({ type: 'mute', muted: next });
  };

  const start = async () => {
    if (!accepted || active) return;
    const attempt = (attemptRef.current += 1);
    const current = () => attemptRef.current === attempt;
    setError('');
    setUrgent('');
    setLines([]);
    setConsent('unknown');
    setResult(null);
    setSaving(null);
    setMuted(false);
    setElapsed(0);
    setRecording((previous) => {
      if (previous) URL.revokeObjectURL(previous.url);
      return null;
    });
    setPhase('requesting_mic');
    try {
      const token = await getAccessToken();
      if (!token) throw new Error('Sign in to use the voice demo.');
      const player = await createPcmPlayer(() => {
        if (!awaitingDrainRef.current) return;
        awaitingDrainRef.current = false;
        send({ type: 'playback_done' });
        setPhase((value) => (value === 'speaking' ? 'listening' : value));
      });
      if (!current()) return player.close();
      playerRef.current = player;
      const microphone = await startMicrophone((frame) => {
        const socket = socketRef.current;
        if (socket?.readyState === WebSocket.OPEN) socket.send(frame);
      });
      if (!current()) return microphone.stop();
      microphoneRef.current = microphone;
      if (record)
        recorderRef.current = startConversationRecorder([microphone.stream, player.stream]);
      setPhase('connecting');
      const socket = new WebSocket(RELAY_URL);
      socket.binaryType = 'arraybuffer';
      socketRef.current = socket;
      let opened = false;
      let finished = false;
      socket.onopen = () => {
        opened = true;
        socket.send(JSON.stringify({ type: 'start', accessToken: token }));
      };
      socket.onmessage = (event: MessageEvent<string | ArrayBuffer>) => {
        if (!current()) return;
        if (typeof event.data !== 'string') {
          playerRef.current?.enqueue(event.data);
          return;
        }
        let message: RelayMessage;
        try {
          message = JSON.parse(event.data) as RelayMessage;
        } catch {
          failWith('The voice server sent an unreadable message.');
          return;
        }
        if (message.type === 'ready') {
          setSaving(Boolean(message.saving));
          setLimitSeconds(Math.round((message.maxSessionMs ?? 240_000) / 1_000));
          setProvider(message.provider ?? '');
        } else if (message.type === 'location_request') {
          // The caller agreed aloud; the browser now asks for its own permission. The position
          // goes only to the NALAM server, is used for this one search and is not stored.
          if (!('geolocation' in navigator)) {
            send({ type: 'location_denied' });
            setLocationNote('This browser cannot share a location.');
          } else {
            setLocationNote(
              'NALAM asked for your location. Allow it in the browser prompt, or block it to answer with an area name.',
            );
            navigator.geolocation.getCurrentPosition(
              (position) => {
                send({
                  type: 'location',
                  lat: position.coords.latitude,
                  lng: position.coords.longitude,
                });
                setLocationNote('Location shared for this search only.');
              },
              () => {
                send({ type: 'location_denied' });
                setLocationNote('Location not shared.');
              },
              { enableHighAccuracy: true, timeout: 15_000, maximumAge: 60_000 },
            );
          }
        } else if (message.type === 'translation' && message.text && message.tamil) {
          // Tamil translation of a line spoken in another language (what is stored for staff).
          const { text: original, tamil, role } = message;
          setLines((previous) => {
            let index = previous.length - 1;
            while (
              index >= 0 &&
              !(
                previous[index].role === role &&
                previous[index].text === original &&
                !previous[index].tamil
              )
            )
              index -= 1;
            if (index < 0) return previous;
            const next = [...previous];
            next[index] = { ...next[index], tamil };
            return next;
          });
        } else if (message.type === 'facilities' && message.results) {
          setFacilities({ origin: message.origin?.label ?? '', results: message.results });
        } else if (message.type === 'state' && message.state) {
          setPhase(message.state);
        } else if (message.type === 'interrupted') {
          awaitingDrainRef.current = false;
          playerRef.current?.interrupt();
        } else if (message.type === 'agent_done') {
          if (playerRef.current?.isIdle()) {
            send({ type: 'playback_done' });
            setPhase((value) => (value === 'speaking' ? 'listening' : value));
          } else awaitingDrainRef.current = true;
        } else if (message.type === 'transcript' && message.text && message.role) {
          const line = { role: message.role, text: message.text };
          setLines((previous) => [...previous, line]);
        } else if (message.type === 'consent' && message.status) {
          setConsent(message.status);
        } else if (message.type === 'result' && message.level) {
          const next = { level: message.level, reasons: message.reasons ?? [] };
          // A danger sign is never downgraded by a later report.
          setResult((previous) => (previous?.level === 'urgent' ? previous : next));
        } else if (message.type === 'urgent') {
          setUrgent(message.reason || 'A danger sign was reported.');
        } else if (message.type === 'error') {
          finished = true;
          failWith(message.message ?? 'The voice session failed.');
        } else if (message.type === 'ended') {
          finished = true;
          attemptRef.current += 1;
          socketRef.current = null;
          release();
          setPhase('ended');
        }
      };
      socket.onclose = () => {
        if (!current() || finished) return;
        failWith(
          opened
            ? 'The connection to the voice server was lost.'
            : `Cannot reach the voice server at ${RELAY_URL}. Start it with npm run web-voice:server.`,
        );
      };
    } catch (startError) {
      if (current()) failWith(describeError(startError));
    }
  };

  const clock = `${Math.floor(elapsed / 60)}:${String(elapsed % 60).padStart(2, '0')}`;

  return (
    <section className="voice-test-page">
      <div className="page-heading">
        <span className="eyebrow">BROWSER DEMO</span>
        <h1>Voice demo</h1>
        <p>Talk to NALAM in Tamil through your microphone. No phone call is placed.</p>
      </div>
      {urgent && (
        <p className="web-voice-urgent" role="alert">
          <strong>Danger sign reported: {urgent}</strong> Call <strong>108</strong> for an
          ambulance. This demo does not notify anyone.
        </p>
      )}
      <div className="voice-test-grid">
        <section className="panel voice-test-main">
          <div className="panel-heading">
            <div>
              <span className="eyebrow">SESSION</span>
              <h2>Conversation</h2>
            </div>
            <span
              className={`voice-state voice-state-${phase}`}
              role="status"
              data-testid="web-voice-state"
            >
              {muted && live ? 'Muted' : PHASE_LABELS[phase]}
            </span>
          </div>
          <div className="voice-cost-card" role="note">
            <strong>Before you start</strong>
            <p>
              Your microphone audio is sent to this server’s voice service (Google Gemini Live by
              default, or Deepgram), and usage is billed to the server’s account. Audio is not
              stored by NALAM. Text is saved only after you agree aloud, and only if the server has
              a database; a conversation in another language is saved translated into Tamil, with
              the original words kept. If you ask for a nearby hospital, only the area name you say
              (or your location, if you allow it) is used for the search. Use made-up details. This
              is not medical advice and no one is alerted. In an emergency call 108.
            </p>
            <label className="voice-cost-accept">
              <input
                type="checkbox"
                checked={accepted}
                onChange={(event) => setAccepted(event.target.checked)}
                disabled={active}
              />
              <span>I understand and want to start a voice session.</span>
            </label>
            <label className="voice-cost-accept">
              <input
                type="checkbox"
                checked={record}
                onChange={(event) => setRecord(event.target.checked)}
                disabled={active}
              />
              <span>
                Record this conversation (your voice and NALAM&apos;s). The file stays on this
                computer; it is not uploaded.
              </span>
            </label>
          </div>
          <div className="voice-test-actions">
            {!active ? (
              <button className="primary-button" onClick={() => void start()} disabled={!accepted}>
                Start conversation
              </button>
            ) : (
              <>
                <button
                  className="outline-button"
                  onClick={toggleMute}
                  disabled={!live}
                  aria-pressed={muted}
                >
                  {muted ? 'Unmute' : 'Mute'}
                </button>
                <button className="outline-button" onClick={end} disabled={phase === 'ending'}>
                  End call
                </button>
                <span className="voice-session-timer">
                  {clock} / {Math.floor(limitSeconds / 60)}:
                  {String(limitSeconds % 60).padStart(2, '0')}
                </span>
              </>
            )}
          </div>
          {record && active && (
            <p className="voice-tool-notice" role="status">
              ● Recording this conversation on this computer.
            </p>
          )}
          {recording && !active && (
            <div className="report-audio" data-testid="web-voice-recording">
              <strong>Recording</strong>
              <audio controls src={recording.url} />
              <a className="outline-button small" href={recording.url} download={recording.name}>
                Download
              </a>
            </div>
          )}
          {saving !== null && (
            <p className="voice-tool-notice" role="status">
              {saving
                ? `Saving: ${consent === 'given' ? 'on (you agreed)' : 'off until you agree'}.`
                : 'This server has no database: nothing is saved.'}
            </p>
          )}
          {result && (
            <p
              className={`web-voice-result web-voice-result-${result.level}`}
              data-testid="web-voice-result"
            >
              <strong>Survey result: {RESULT_LABELS[result.level] ?? result.level}</strong>
              {result.reasons.length > 0 && <span> ({result.reasons.join(', ')})</span>}
            </p>
          )}
          {provider && (
            <p className="voice-tool-notice" data-testid="web-voice-provider">
              Voice: {PROVIDER_LABELS[provider] ?? provider}
            </p>
          )}
          {locationNote && (
            <p className="voice-tool-notice" role="status">
              {locationNote}
            </p>
          )}
          {facilities && (
            <div className="web-voice-facilities" data-testid="web-voice-facilities">
              <strong>
                Verified government facilities
                {facilities.origin ? ` near ${facilities.origin}` : ''}
              </strong>
              <ol>
                {facilities.results.map((facility) => (
                  <li key={facility.directions_url}>
                    <span className="facility-name">{facility.name}</span>
                    <small>
                      {facility.type}
                      {facility.distance_km === null
                        ? ' · distance not available'
                        : ` · ${facility.location_approximate ? 'about ' : ''}${facility.distance_km} km (straight line)`}
                      {facility.drive_minutes !== null
                        ? ` · ${facility.drive_minutes} min by road`
                        : ''}
                    </small>
                    <small>{facility.address}</small>
                    {facility.phone && <small>Phone: {facility.phone}</small>}
                    <a href={facility.directions_url} target="_blank" rel="noreferrer">
                      Directions in Google Maps
                    </a>
                  </li>
                ))}
              </ol>
              <small>
                From the official directory; it may not include every facility. Distances are
                approximate.
              </small>
            </div>
          )}
          {error && (
            <p className="voice-error" role="alert">
              {error}
            </p>
          )}
        </section>
        <section className="panel voice-transcript-panel">
          <div className="panel-heading">
            <div>
              <span className="eyebrow">LIVE TRANSCRIPT</span>
              <h2>Transcript</h2>
            </div>
          </div>
          {lines.length ? (
            <ol className="voice-transcript-list" aria-live="polite">
              {lines.map((line, index) => (
                <li
                  className={`voice-transcript-line voice-transcript-${line.role}`}
                  key={`${index}-${line.role}`}
                >
                  <strong>{line.role === 'user' ? 'You' : 'NALAM AI'}</strong>
                  <span>{line.text}</span>
                  {line.tamil && (
                    <small lang="ta" className="voice-transcript-tamil">
                      தமிழில்: {line.tamil}
                    </small>
                  )}
                </li>
              ))}
            </ol>
          ) : (
            <div className="voice-transcript-empty">
              <strong>No transcript yet</strong>
              <small>Start the conversation and wait for the greeting.</small>
            </div>
          )}
        </section>
      </div>
    </section>
  );
}
