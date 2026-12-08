# Browser voice demo

**Since 2026-11-29 the active provider is Google Gemini Live** (native audio; see
[WEB_VOICE_GEMINI.md](WEB_VOICE_GEMINI.md)). The Deepgram Voice Agent described below is kept as the fallback:
set `WEB_VOICE_PROVIDER=deepgram`. Both share the relay, consent, symptom saving, triage and the government
hospital finder ([HOSPITAL_FINDER.md](HOSPITAL_FINDER.md)).

A Tamil voice conversation in the browser. It is **independent of Twilio**: no phone number, call, webhook or
`calls` row is involved. The phone path (`outbound-call`, `services/deepgram-voice-agent`, `media-stream`) is
kept but inactive.

This is NALAM's **active voice channel**. Dashboard campaigns are simulations, and the call-placing functions refuse
requests unless `TELEPHONY_ENABLED=true`. The older Gemini voice-test page is hidden unless
`VITE_GEMINI_VOICE_TEST=true`.

```
Browser mic (16 kHz PCM) --WSS, sign-in token in first message--> web-voice relay --server key--> Gemini Live (or Deepgram)
Browser speaker (24 kHz PCM) <---- audio, state, transcript -------/        \--> health tools --> web_voice_* tables
```

| Part                         | File                                                                                           |
| ---------------------------- | ---------------------------------------------------------------------------------------------- |
| Page and audio               | `apps/dashboard/src/WebVoicePage.tsx`, `web-voice-audio.ts` (reuses `voice-test-processor.js`) |
| Relay                        | `supabase/functions/_shared/web-voice-core.ts`                                                 |
| Prompt, tools, voice         | `web-voice-settings.ts` (existing NALAM instructions and tool definitions)                     |
| Storage                      | `web-voice-store.ts` (existing `health-tools.ts` rules)                                        |
| Local host                   | `scripts/web-voice-server.ts`                                                                  |
| Edge Function (not deployed) | `supabase/functions/web-voice/index.ts`                                                        |

## Run locally

1. `supabase/functions/.env` has `GEMINI_API_KEY` (Gemini, default); `services/deepgram-voice-agent/.env` has
   `DEEPGRAM_API_KEY` (fallback).
2. `.env.local` has `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY` and `VITE_MOCK_MODE=false`. The relay verifies your
   sign-in with Supabase, so demo mode (`VITE_MOCK_MODE=true`) is rejected by the server.
3. In two terminals:

```powershell
npm run web-voice:server
```

```powershell
npm run dev
```

4. Open `http://localhost:5173`, sign in with an operator account, choose **Voice demo**, accept the notice and start.
   Headphones avoid false interruptions from speaker echo.

`http://127.0.0.1:8788/health` shows whether the key and sign-in check are configured and where data is stored.

The voice server restarts itself when its source files change, which ends any open session. Restart it by hand
after editing an env file.

## Voice and language (2026-11-28)

- **Voice:** Deepgram Flux `flux-kavya-ta`, speed 1.15, expressivity 0. Chosen by listening to 83 generated clips
  (4 Tamil voices x 10 phrases x 3 settings) and by measurements:
  - Expressivity 1 (Deepgram beta; only 0 is validated) cut recognition of the agent's own speech from 87% to 69% of
    key words, gave English words a Tamil accent and rushed some phrases.
  - Speed 1.15 kept clarity (92% against 87% at 1.0) and shortened speech by about 7%.
- **Language:** everyday Tanglish, with English words written in English letters, which the Tamil voices read at
  least as clearly as Tamil-letter spellings. The name is written நலம் ("NALAM" was read as "நாலாம்").
- **English callers:** after two English answers of two or more words, the relay sends Deepgram `UpdatePrompt` to
  switch to English, and back when Tamil returns. Tamil speech recognition often writes spoken English in Tamil letters,
  so with real audio the switch may not happen.
- **No repeated closing:** the relay answers `end_call` only if the agent has not spoken in that turn and does not start
  speaking within 1.5 s; answering after the closing made Deepgram say it twice.
- **Timing (live tests):** about 0.9-1.3 s (median) from the end of a caller turn to the first audio; with real
  speech about 2.5-3 s from the end of speech, of which about 1 s is Deepgram deciding the caller has finished (not
  configurable for Tamil).

## Behaviour

- **Conversation:** a short malaria and fever awareness chat in Tanglish, not a questionnaire. The script, branches,
  safety rules and live test transcripts are in [WEB_VOICE_CONVERSATION.md](WEB_VOICE_CONVERSATION.md).
- **States:** waiting for microphone, connecting, listening, thinking, speaking, muted, ending, ended, error.
- **Interruption:** when Deepgram reports the user speaking, queued playback stops.
- **Mute:** the browser stops sending audio; the relay sends Deepgram `KeepAlive` every 8 s.
- **End:** the button closes both sides at once. When the agent ends, its goodbye finishes playing first.
- **Limits:** 4 minutes per session, one session per user (per server process), 10 s to start.

## Security

- The Deepgram key stays on the server. The browser cannot set the prompt, voice or tools.
- The Supabase access token is sent in the first message, not in the URL, and checked before any Deepgram session.
- Only listed origins can connect. Audio frames and control messages are size-limited.
- No audio is stored. Transcript lines are stored only after spoken consent. Consent is still reported by the model
  (the same limitation as the phone path).
- `flag_urgent` shows a 108 warning and marks the demo session. **It notifies nobody** and never adds to the urgent queue.

## Storage

Default is **memory**: nothing survives the server. `WEB_VOICE_STORAGE=supabase` (with `SUPABASE_SERVICE_ROLE_KEY`) needs
migration `202611270009_web_voice_sessions.sql`, which has **not** been applied anywhere. Owners can read and delete their
rows; only the server writes. There is no automatic expiry.

## Variables

| Variable                                            | Where   | Default                                                         |
| --------------------------------------------------- | ------- | --------------------------------------------------------------- |
| `WEB_VOICE_PROVIDER`                                | server  | `gemini` (or `deepgram` for the fallback)                       |
| `GEMINI_API_KEY`                                    | server  | required for Gemini (also read from `supabase/functions/.env`)  |
| `WEB_VOICE_GEMINI_MODEL` / `WEB_VOICE_GEMINI_VOICE` | server  | `gemini-3.8-live` / `Leda`                                      |
| `GOOGLE_MAPS_API_KEY`                               | server  | empty: OpenStreetMap geocoding, no travel times                 |
| `DEEPGRAM_API_KEY`                                  | server  | required for the Deepgram fallback                              |
| `SUPABASE_URL` / `SUPABASE_ANON_KEY`                | server  | falls back to the `VITE_` values in `.env.local`                |
| `SUPABASE_SERVICE_ROLE_KEY`                         | server  | only for database storage                                       |
| `WEB_VOICE_STORAGE`                                 | server  | `memory`                                                        |
| `WEB_VOICE_PORT`                                    | server  | `8788`                                                          |
| `WEB_VOICE_MAX_SECONDS`                             | server  | `240`                                                           |
| `WEB_VOICE_TTS_MODEL` / `WEB_VOICE_LLM_MODEL`       | server  | `flux-kavya-ta` / `gpt-4.1`                                     |
| `WEB_VOICE_LLM_PROVIDER`                            | server  | `open_ai`                                                       |
| `WEB_VOICE_SPEED` / `WEB_VOICE_EXPRESSIVITY`        | server  | `1.15` / `0`                                                    |
| `WEB_VOICE_AUTHORIZED_ORG`                          | server  | empty: no department is named (set only with written approval)  |
| `WEB_VOICE_CAMPS_FILE` / `WEB_VOICE_CAMPS_JSON`     | server  | empty: no camp is mentioned (local server / Edge Function)      |
| `DASHBOARD_ORIGIN`                                  | server  | adds an allowed origin (the Edge Function allows only this one) |
| `VITE_WEB_VOICE_URL`                                | browser | `ws://127.0.0.1:8788/web-voice`                                 |

## Verification

**Automated (fake Deepgram):** relay and settings tests in `tests/integration/web-voice.test.ts` and
`tests/unit/web-voice-settings.test.ts`; a real-browser test with a simulated microphone in `tests/e2e/web-voice.spec.ts`.

**Live session, 2026-11-27 (real Deepgram, real browser):** a headless Chromium ran the dashboard page and relay with the
real key. The microphone was simulated with Tamil speech synthesised by Deepgram, sign-in was stubbed by a one-off script
kept outside the repository, and storage was memory.

- Settings with `nova-3` (`ta`) and `flux-kavya-ta` were accepted.
- Four caller phrases were transcribed and answered: greeting, consent request, fever question, cough question, goodbye.
- `log_symptoms` (consent only) and `end_call` ran; 11 transcript turns were kept after consent; the goodbye finished
  before the session ended.
- Second run: speaking over the greeting stopped it (about 1 to 2 s after the speech began) and the agent answered the
  interruption. Nothing was stored without consent.

**Not verified:** a human speaking into a physical microphone; how natural or intelligible the Tamil sounds; echo, noise and
accents; real sign-in against your Supabase project; database storage and the SQL tests (Docker was not running); the Edge
Function (not deployed); long sessions; mute against the live service.

## Fixed 2026-11-27: `UNPARSABLE_CLIENT_MESSAGE` on every session

- **Cause:** the local server and the Edge Function pass `WEB_VOICE_TTS_MODEL` / `WEB_VOICE_LLM_MODEL` straight to
  `buildWebVoiceSettings`. When unset, the `undefined` values overwrote the defaults, so the `Settings` message had no
  `agent.speak.provider.model` and no `agent.think.provider.model`. Deepgram replied
  `Error UNPARSABLE_CLIENT_MESSAGE: ... Check the agent.speak field against the API spec.`
- **Fix:** unset and empty overrides are ignored. Regression tests cover both.
- **Why it was missed:** the earlier live check built the settings without overrides and did not run
  `scripts/web-voice-server.ts`.
- **Re-verified live** through the unmodified server script (real Deepgram and browser; stand-ins for Supabase Auth and
  the microphone): greeting, interruption, consent and fever question and answer in Tamil, no browser console errors, no
  phone or Edge Function requests.
- Dashboard notices (such as a failed phone call) are no longer shown on the Voice demo page.

**Live session after phone calling was made inactive, 2026-11-27:** signed-in (live-mode) dashboard, the server
script, real Deepgram and a real browser, with stand-ins for Supabase and the microphone. One campaign simulation was
run first. The Tamil greeting, an interruption, consent and the fever question and answer worked; the browser made no
Edge Function or telephony request.

## Observed and known limits

- The agent recorded consent as soon as it heard the first "yes" fragment, before the sentence finished.
- The live caller ended before the symptom section was complete, so no symptom report was saved; saving a report was
  tested only with the fake agent.
- `find_facility` always returns nothing: a browser session has no contact area, and none is guessed. Advisory lookup
  returns nothing without a database.
- Tamil speech is Early Access without text normalisation. Emergency numbers are spelled as words in the prompt; other
  numbers the model produces may be read oddly.
- Hosting as an Edge Function is untested, including its connection time limits. The one-session limit is per instance.
- Deepgram lists $0.075 per minute for its standard voice agent; whether Flux TTS is included is not stated.
- The older local voice-test page (Gemini) loads `/voice-test-processor.js`, which Vite does not serve, so its microphone
  capture fails. The new demo bundles the same file correctly. The old page was left unchanged.
