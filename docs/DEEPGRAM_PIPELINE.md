# Deepgram Voice Agent pipeline (reference integration)

NALAM's live call path now runs the **original, unmodified** Python reference
(`DeepgramVoiceAgent-main`) as `services/deepgram-voice-agent/`. It is a Twilio Media Stream
WebSocket server that bridges audio to the Deepgram Voice Agent API.

This replaces an earlier TypeScript translation of the reference (kept only in git history,
commit `fc3d1f4`). NALAM does not need TypeScript for this part: Supabase Edge Functions
cannot run Python, so the bridge is a separate process inside the repo that needs its own
host. NALAM's TypeScript functions still place the calls and point Twilio's stream at it.

## How a call flows

```
NALAM dashboard -> outbound-call (Edge Function) -> Twilio REST (Calls API)
Twilio -> PSTN -> citizen
Twilio <Connect><Stream url=DEEPGRAM_STREAM_URL> <-> services/deepgram-voice-agent/main.py
main.py <-> wss://agent.deepgram.com/v1/agent/converse   (mulaw 8 kHz both ways, no conversion)
Twilio -> call-status (Edge Function) -> calls table, process-call
```

## Run it

```powershell
npm run voice-agent
```

The reference listens on `localhost:5000` (unchanged). Twilio needs a public `wss://` URL, so
expose that port with a tunnel or host the service somewhere that accepts WebSockets, then set
`DEEPGRAM_STREAM_URL` (Supabase secret for `outbound-call`) to that `wss://` URL. Put
`DEEPGRAM_API_KEY` in `services/deepgram-voice-agent/.env` (git-ignored; see `.env.example`).

## Parity checklist

| Reference feature                                                                                 | In NALAM                                                                                                | Verified                                               |
| ------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------- | ------------------------------------------------------ |
| `main.py`, `config.json`, `pharmacy_functions.py`, `pyproject.toml`, `.python-version`, `uv.lock` | `services/deepgram-voice-agent/` (same file names)                                                      | Byte-identical (`cmp`)                                 |
| Dependencies                                                                                      | `websockets==15.0.1`, `python-dotenv==1.1.1` (versions from `uv.lock`), Python 3.13                     | Installed in `.venv`, `main.py` compiles               |
| `sts_connect()`: `wss://agent.deepgram.com/v1/agent/converse`, subprotocols `["token", key]`      | Unchanged                                                                                               | Unit test (patched `websockets.connect`)               |
| Missing key raises `DEEPGRAM_API_KEY not found`                                                   | Unchanged                                                                                               | Test                                                   |
| `Settings` message from `config.json` sent first                                                  | Unchanged                                                                                               | Test against a fake agent server                       |
| Twilio receiver: inbound track only, 3200-byte (20x160) chunks, `start`/`connected`/`stop`        | Unchanged                                                                                               | Test                                                   |
| Agent audio -> Twilio `media` events, raw mulaw, base64                                           | Unchanged                                                                                               | Test                                                   |
| Barge-in: `UserStartedSpeaking` -> Twilio `clear`                                                 | Unchanged                                                                                               | Test                                                   |
| Function calls: `FunctionCallRequest` -> `FunctionCallResponse`, unknown function, error path     | Unchanged                                                                                               | Test (valid, unknown, missing argument)                |
| Pharmacy demo functions and in-memory orders                                                      | Unchanged                                                                                               | Test                                                   |
| Server on `localhost:5000`                                                                        | Unchanged                                                                                               | Starts via `npm run voice-agent`; not run against live |
| Real Twilio audio, real Deepgram audio, STT/TTS quality                                           | n/a                                                                                                     | **Not verified** (no credentials, see below)           |
| `.env` with `DEEPGRAM_API_KEY`                                                                    | `services/deepgram-voice-agent/.env.example`; the reference's `.env` was not copied (its key was empty) | n/a                                                    |
| `.idea/` IDE files, empty `README.md`, `__pycache__`                                              | Not copied (not functional); a real README was added                                                    | n/a                                                    |

NALAM additions that are **not** in the reference: `outbound-call` streams to `DEEPGRAM_STREAM_URL`;
`npm run preflight` checks the Deepgram key and handshake; `npm run test:python` and a CI step run the
parity tests. No Gemini component was removed: only the live stream URL was switched, and post-call
analysis (`process-call`) still uses Gemini. The old `media-stream` function is simply no longer used by
`outbound-call`.

## Test results (2026-11-23)

- Python parity tests against the unmodified `main.py`: 8 of 8 passed (`npm run test:python`).
- Full NALAM verify results are in the final report of this change.
- Live calls: **not run.** There are no Twilio or Deepgram credentials in this workspace.

## Known behaviour of the reference (preserved, not fixed)

1. **The agent session is not closed when the call ends.** `asyncio.wait` waits for all three tasks and
   `sts_sender` never finishes, so after Twilio's `stop` or a closed socket the Deepgram session stays open
   (confirmed with the fake server: 1 session still open 2 s after `stop`). Deepgram's documented limit is a
   2-hour session and 45 concurrent sessions on pay-as-you-go, so leftover sessions can use up concurrency and
   may bill until Deepgram closes them. A characterisation test records this.
2. **No authentication on the stream.** Anyone who knows the `wss://` URL can open a Deepgram session at your
   expense. NALAM's signed-stream check is not applied because that would change the reference. Keep the URL
   private and network-restrict the host until you decide how to handle this.
3. **Message order differs from Deepgram's docs.** The reference sends `Settings` right after connecting, not
   after `Welcome`, and may send audio before `SettingsApplied`. The docs say to wait for both.
4. **Auth method.** The reference authenticates with the `["token", key]` subprotocol. Deepgram's docs
   document an `Authorization` header for the Voice Agent endpoint, and describe the subprotocol only for
   other endpoints. Whether the subprotocol works here needs a live test with a real key.
5. **`agent.language` is deprecated** in Deepgram's current docs and is kept as in the reference.
6. **Demo content.** `config.json` is a pharmacy demo that reads out drug information. It has none of NALAM's
   safety rules and must not be used with real citizens. The NALAM public-health script is intentionally not
   added yet.

## Trial-account streaming (Twilio)

Per Twilio's documentation, `<Stream>` (including `<Connect><Stream>`) and recording are on the list of verbs
blocked for trial accounts; a blocked verb is replaced by a spoken "not available on trial accounts" message.
This is from the docs; it was **not** tested here because there are no Twilio credentials. A live call through
this pipeline therefore needs an upgraded Twilio account (see `docs/FIRST_CALL.md` for the checks).

## Language blocker for NALAM

The reference uses `nova-3` for listening and `aura-2-thalia-en` for speaking. Per Deepgram's docs, Aura-2
voices are English and Spanish only. Tamil speech needs Flux TTS, which Deepgram lists as Early Access, and
Malayalam is not listed for speaking. Nova-3 lists Tamil, Hindi, Telugu, Malayalam, Kannada, Bengali and
Marathi for listening. Changing the language is a later step; it would alter `config.json`.
