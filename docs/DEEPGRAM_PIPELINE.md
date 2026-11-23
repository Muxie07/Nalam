# Deepgram Voice Agent pipeline

NALAM's live call path runs the **original, unmodified** Python reference (`DeepgramVoiceAgent-main`)
inside `services/deepgram-voice-agent/`. The reference files are byte-identical copies. NALAM's own
changes live in a separate entry point, `nalam_server.py`, which imports the reference and reuses its
functions. Hosting and environment details: [DEEPGRAM_HOSTING.md](DEEPGRAM_HOSTING.md). Language findings:
[DEEPGRAM_LANGUAGES.md](DEEPGRAM_LANGUAGES.md).

NALAM does not require TypeScript for this part. Supabase Edge Functions cannot run Python, so the bridge is
a separate process that needs its own host; NALAM's TypeScript functions place the calls and point Twilio's
stream at it. (An earlier TypeScript translation exists only in git history, commit `fc3d1f4`.)

## Call flow

```
dashboard -> outbound-call (Edge Function)
   signs a 10-minute, call-bound stream token, places the call through Twilio's Calls API
Twilio -> PSTN -> citizen
Twilio <Connect><Stream url=DEEPGRAM_STREAM_URL + custom parameters callId, signature, streamToken>
   <-> nalam_server.py  (verifies the token on the `start` event, then runs the reference bridge)
nalam_server.py <-> wss://agent.deepgram.com/v1/agent/converse   (mulaw 8 kHz both ways)
Twilio -> call-status (Edge Function) -> calls table, process-call
```

## Reference parity

| Reference item                                                                                                                                                         | In NALAM                                                                  | Verified                                                                                            |
| ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------- |
| `main.py`, `config.json`, `pharmacy_functions.py`, `pyproject.toml`, `.python-version`, `uv.lock`                                                                      | `services/deepgram-voice-agent/`, same names                              | Byte-identical (`cmp`) after every change                                                           |
| Dependencies                                                                                                                                                           | `websockets==15.0.1`, `python-dotenv==1.1.1` from `uv.lock`, Python 3.13  | Installed; tests run                                                                                |
| Endpoint, `Settings` from `config.json`, 3200-byte inbound buffering, raw audio passthrough, barge-in, function calls (valid, unknown, error), pharmacy demo functions | Unchanged, reused by `nalam_server.py`                                    | 8 parity tests on the unmodified `main.py`, plus the same paths exercised through `nalam_server.py` |
| Not copied                                                                                                                                                             | The reference `.env` (its key was empty), `.idea/`, the empty `README.md` | n/a                                                                                                 |

## Two entry points

| Command                         | Runs                 | Use                                                                          |
| ------------------------------- | -------------------- | ---------------------------------------------------------------------------- |
| `npm run voice-agent`           | `nalam_server.py`    | The NALAM deployment: authorised, clean teardown, limits                     |
| `npm run voice-agent:reference` | `main.py` (original) | Parity comparison only. It has no authentication and leaks Deepgram sessions |

## Intentional deviations from the reference (all in `nalam_server.py`)

| #   | Reference behaviour                                                                                                              | NALAM behaviour                                                                                                                                                                                                                                                                                                                                                                              | Why                                                                                                                    |
| --- | -------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| 1   | `asyncio.wait` waits for all three tasks; `sts_sender` never ends, so the Deepgram session stays open after the call (confirmed) | `FIRST_COMPLETED`; when Twilio stops or drops, Deepgram closes or fails, or the time limit hits, the other tasks are cancelled, the Deepgram socket is closed and the Twilio socket is closed. Deepgram connection failure also ends the call                                                                                                                                                | Leaked sessions use Deepgram's concurrency (45 on pay-as-you-go) and may bill until Deepgram closes them (max 2 hours) |
| 2   | Accepts any WebSocket connection                                                                                                 | Opens a Deepgram session only after the Twilio `start` event carries a valid `streamToken`: HMAC-SHA256, bound to the call id, signed by `outbound-call` to expire after 10 minutes (the verifier rejects any token valid for more than 60 minutes), accepted once. Also checks the call id and `CA…` call SID formats, a 10 s wait for `start`, and a cap of 20 unauthenticated connections | The endpoint must be public for Twilio. Without this, anyone with the URL could start billable sessions                |
| 3   | Authenticates to Deepgram with the `["token", key]` subprotocol                                                                  | Default is the `Authorization: Token <key>` header. `DEEPGRAM_AUTH_METHOD=subprotocol` runs the reference method unchanged                                                                                                                                                                                                                                                                   | See "Authentication findings"                                                                                          |
| 4   | No limits, no health endpoint, prints every message including transcripts                                                        | `MAX_CONCURRENT_CALLS` (default 5), `CALL_TIME_LIMIT_SECONDS` (default 240), `/health`. The reference's own `print` calls are unchanged, so logs still contain conversation text                                                                                                                                                                                                             | Cost control and hosting. Logs must be treated as sensitive                                                            |

Nothing else was changed: the Settings message, buffering, barge-in, function calls and audio passthrough are the
reference's own functions.

## Authentication findings (item 3)

- Deepgram's Voice Agent reference documents an `Authorization` header for this endpoint. The `["token", key]`
  subprotocol is documented only for the Listen and Speak endpoints, as a way to authenticate from browsers.
- A live probe on 2026-11-23 with a **fake** key returned the same `401 INVALID_AUTH` for no credentials, a fake
  header key and a fake subprotocol key. So the probe could not show whether the subprotocol method works with a real key.
- **Live result (2026-11-23, real key):** `npx tsx --env-file=services/deepgram-voice-agent/.env scripts/preflight.ts --deepgram`
  opened a real Voice Agent session with **each** method and got `SettingsApplied` both times, using the reference
  `config.json` unchanged. So both the documented header and the reference's `["token", key]` subprotocol work today.
  This was a handshake only: no audio was sent and no phone call was made.
- **Decision:** the documented header stays the default (it is what Deepgram documents for this endpoint, so it is the less
  likely to be withdrawn); `DEEPGRAM_AUTH_METHOD=subprotocol` keeps the reference method. Both are covered by tests.
- Side finding: the server accepted the reference Settings message as written, including the deprecated `agent.language`
  and `aura-2-thalia-en` with mulaw 8000 output. That shows the settings are valid today; it does not show how the audio sounds.

## Audio flow (item 4)

What the code does, and what was verified:

| Leg                 | Behaviour                                                                                                                                                                 | Verified                                                                                        |
| ------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------- |
| Twilio -> service   | Twilio media events, mulaw 8 kHz, base64. Only the `inbound` track is used. The reference batches 20 frames of 160 bytes into 3200-byte chunks (400 ms) before sending    | Automated: 100 frames at 20 ms cadence arrive as 5 chunks, byte-exact and in order, unconverted |
| service -> Deepgram | Raw mulaw binary frames, no conversion. `audio.input` is mulaw 8000                                                                                                       | Automated (fake Deepgram)                                                                       |
| Deepgram -> service | Raw mulaw 8 kHz binary frames of any size (`audio.output` mulaw 8000, container none)                                                                                     | Automated (fake Deepgram)                                                                       |
| service -> Twilio   | Each Deepgram frame becomes one `media` event, base64, no header bytes, in order. Twilio's docs say the audio "can be of any size" and must be mulaw 8000 without headers | Automated: chunks of 1, 80, 160 and 4000 bytes arrive in order and unchanged                    |
| Barge-in            | `UserStartedSpeaking` -> Twilio `clear`                                                                                                                                   | Automated                                                                                       |

Limitations and unknowns:

- **Up to 400 ms of added delay and dropped tail.** Caller audio waits for a full 3200-byte chunk. The remainder is
  never flushed, so up to the last 400 ms of caller speech is lost when the call ends (characterised by a test).
- **No playback tracking.** No `mark` events are used, so the service cannot tell when Twilio finished playing audio.
- **Message order.** The reference sends `Settings` immediately and starts sending audio at once; Deepgram's docs say to
  wait for `Welcome` and `SettingsApplied`. Whether Deepgram tolerates this was not tested live.
- **Aura mulaw 8000.** The docs confirm mulaw 8000/16000 for Flux TTS but not explicitly for Aura. Deepgram did accept the
  reference settings (`aura-2-thalia-en`, mulaw 8000) on 2026-11-23; actual playback quality is untested.
- **Not verified at all:** real audio quality, latency, echo, jitter, packet loss, or any live Twilio or Deepgram
  behaviour.

## Test status

**Automated (simulated, no network, no credentials)** - `npm run test:python`, 33 tests:

- 8 parity tests run the unmodified `main.py` against a fake Deepgram server and fake Twilio client.
- 25 tests for `nalam_server.py`: token vectors shared with the TypeScript signer; 8 kinds of rejected connections that
  never reach Deepgram; single-use tokens; start timeout; cleanup after Twilio stop, disconnect, abrupt drop, Deepgram
  failure, Deepgram connection failure and time limit (sockets closed, no session task left); three sequential calls
  each with a fresh session; a rejected attempt not blocking the next call; slot release after failure; concurrent
  limit and release; both auth methods; audio ordering; `/health`.
- Mid-call reconnection to Deepgram is **not implemented**: a dropped agent session ends the call cleanly. A new
  agent session would lose the conversation, and the reference has no history replay. "Reconnection" in the tests means
  new calls after ended, failed or rejected ones.

**Real telephone calls: none run.** There are no Twilio or Deepgram credentials in this workspace, so nothing here
proves live audio, live Deepgram authentication or live Twilio behaviour. Do not treat the pipeline as working until the
manual checklist in [DEEPGRAM_HOSTING.md](DEEPGRAM_HOSTING.md) passes.

## Twilio trial accounts

Per Twilio's documentation, `<Stream>` (including `<Connect><Stream>`) and recording are blocked on trial accounts;
a blocked verb is replaced by a spoken "not available on trial accounts" message. This comes from the docs and was not
tested. The pipeline needs an upgraded Twilio account.

## Other known behaviour

- Twilio's docs say that when the server closes a `<Connect><Stream>`, Twilio runs the TwiML that follows it. NALAM's TwiML
  has nothing after `<Connect>`, and I found no explicit statement of what happens then. Whether closing the socket hangs
  up the call is unconfirmed; the `call-status` callback is what records the final call state.
- `config.json` is the reference's pharmacy demo. It reads out drug information and has none of NALAM's safety rules. Do
  not use it with real citizens. The NALAM public-health script is intentionally not added yet.
- `agent.language` in `config.json` is deprecated in Deepgram's current docs and is kept as in the reference.
