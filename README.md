# NALAM — Tamil public-health voice platform

NALAM (நலம், “wellbeing”) is a mock-first prototype for health teams to contact households by phone, collect consented symptom reports in spoken Tamil, and surface urgent cases and area-level signals for human review. It combines a React operator dashboard with Supabase Edge Functions, Twilio Voice/Media Streams, and a Gemini Live audio session.

> **Prototype notice:** The browser demo and automated tests use local/mock data. Live telephony, production database behavior, Tamil speech quality, clinical wording, and operational readiness have not been established by the mock results. Seeded health reference data is fictional sample data, not an official advisory.

## Current state (prototype)

- **Voice:** Google Gemini Live (speech to speech) is active; Deepgram is kept as a fallback (`WEB_VOICE_PROVIDER=deepgram`).
- **Browser demo:** see [docs/WEB_VOICE_GEMINI.md](docs/WEB_VOICE_GEMINI.md).
- **Phone calls:** Twilio Media Streams through the `phone-stream` function ([docs/PHONE_PATH.md](docs/PHONE_PATH.md)). Calling stays off unless
  `TELEPHONY_ENABLED=true` (server) and `VITE_TELEPHONY_ENABLED=true` (dashboard).
- **Dashboard:** call reports with fever/emergency colours and Excel export, and a government hospital directory ([docs/HOSPITAL_FINDER.md](docs/HOSPITAL_FINDER.md)).
- **Portfolio page:** [portfolio/index.html](portfolio/index.html).

## Problem and objectives

Public-health outreach needs a practical way to ask households structured questions without turning a phone conversation into a clinical diagnosis. NALAM explores a real-time, speech-to-speech call flow, explicit consent gates, immediate urgent escalation, and a dashboard that treats detected clusters as signals for human review. The assistant is instructed not to diagnose or prescribe.

## Verified capabilities

- Browser-memory operator demo for contact entry/import, mock campaigns, call review, and health-surveillance views. Demo campaigns do not place telephone calls.
- Live outbound-call and Twilio Media Streams Edge Function path, with a fresh Gemini Live WebSocket session per call.
- An isolated Trial Gather path with encrypted short-lived state, Twilio signature validation, and replay protection. The current Twilio trial Create Call API rejects the custom callback parameters this path needs; use of this path requires an account/API configuration that permits the custom URL. No real-call compatibility is claimed.
- Hand-coded audio conversion between Twilio 8 kHz mu-law and Gemini PCM rates, plus barge-in handling, silence nudges, and call time limits.
- Consent-aware recording start, Twilio callback signature checks, protected recording download, post-call report processing, and configurable recording purge.
- Exact-key advisory and facility lookups, structured symptom logging, urgent flags, and rolling 72-hour cluster signals for human review.
- Supabase migrations with tenant-scoped row-level policies and admin-managed advisory/facility updates.

These are implemented code paths, not claims that external provider deployments or production behavior have been verified. Automated coverage and known limits are in [docs/TEST_CASES.md](docs/TEST_CASES.md) and [docs/FINAL_REPORT.md](docs/FINAL_REPORT.md).

## Technology

| Area            | Technologies                                                 |
| --------------- | ------------------------------------------------------------ |
| Dashboard       | React 19, TypeScript, Vite 7, Tailwind CSS 4, daisyUI        |
| Backend         | Supabase PostgreSQL, SQL migrations/RLS, Deno Edge Functions |
| Voice           | Twilio Voice + Media Streams, Gemini Live API over WebSocket |
| Testing/tooling | Vitest, Playwright, ESLint, Prettier, TypeScript             |

## Architecture

```mermaid
flowchart LR
    Operator[Health operator] --> UI[React dashboard]
    UI -->|Auth, read/write| DB[(Supabase Postgres + RLS)]
    UI -->|Start consented call| Outbound[outbound-call Edge Function]
    Outbound -->|Twilio Calls API + TwiML| Twilio[Twilio Voice]
    Citizen[Citizen phone] <-->|Telephone audio| Twilio
    Twilio <-->|8 kHz mu-law Media Stream| Relay[media-stream Edge Function]
    Relay <-->|PCM audio + tools, one session| Gemini[Gemini Live API]
    Relay -->|Health tool calls| Tools[advisory, facility, symptom, urgent functions]
    Tools --> DB
    Twilio -->|Signed callbacks/recording| Callbacks[callback + post-call functions]
    Callbacks --> DB
    DB --> UI
```

On the live path, `media-stream` is the relay between Twilio and one Gemini Live session; it is not an STT → text LLM → TTS pipeline. It converts and forwards audio, dispatches declared tools, and manages call lifecycle events. Health conversation rules are in the Tamil/English system-instruction files. Calls, recording permission, and household-health consent are separate gates. Recording starts only after affirmative spoken consent. See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) for lifecycle and data-boundary details.

## Call workflow

1. An authenticated operator imports or selects contacts with explicit permission to call.
2. The dashboard submits a single call or a batch. The backend enforces calling hours and reserves at most three active call slots per tenant; excess contacts remain pending for operator retry (there is no durable queue).
3. `outbound-call` asks Twilio to dial and returns TwiML that connects a signed Media Stream to `media-stream`.
4. The relay validates stream parameters, resolves the call context, opens a fresh Gemini Live session, sends setup, waits for `setupComplete`, and instructs the model to speak first.
5. The assistant confirms identity, discloses automation and recording, and obtains consent. On a recording objection or refusal, it ends the call without storing symptoms. After recording consent, later symptom and urgent tool calls persist structured records.
6. Signed Twilio callbacks update call/recording state. Post-call analysis is separate from the live conversation; missing audio yields a `recording_unavailable` report with confidence zero.
7. Scheduled cluster processing groups real symptom reports over a rolling 72-hour window. Dashboard labels these as signals for human review, not confirmed outbreaks.

## Repository layout

```text
apps/dashboard/             React operator interface
docs/                       Architecture, privacy, deployment, tests, prompts, reports
mock/                       Mock Twilio/model and synthetic audio fixtures
src/domain/                 Shared dashboard types and local demo data
supabase/functions/         Edge Functions and shared relay/data utilities
supabase/migrations/        PostgreSQL schema, policies, and operational changes
supabase/seed.sql           Clearly labeled synthetic sample reference/contact data
tests/                      Unit, integration, and Playwright workflow tests
```

## Prerequisites and local setup

- Node.js 20.19+ or 22.12+ and npm (required by the Vite 7 toolchain).
- A current Chromium-based browser for the Playwright workflow.
- No credentials are required for the browser-memory demo or mock verification.

```powershell
npm ci
npm run verify
npm run dev
```

Open [http://localhost:5173](http://localhost:5173). The dashboard defaults to mock mode (`VITE_MOCK_MODE` is true unless set to `false`). Add contacts manually or import CSV with required `name,phone` columns and optional `district,ward,pincode,preferred_language,consent_to_call`. Demo records are in browser memory and reset when that browser state is cleared; importing contacts does not grant call permission. Mock campaign starts never contact a telephone number.

## Environment configuration

`.env.example` lists the supported runtime and browser variables. Copy values into ignored local env files as needed; never commit real credentials. `MOCK_MODE=true` and `VITE_MOCK_MODE=true` are the defaults. Live dashboard mode needs `VITE_MOCK_MODE=false`, `VITE_SUPABASE_URL`, and the public Supabase anon/publishable key. RLS is still required; a browser key is not a substitute for policies.

## Gemini Live, Twilio, and Supabase setup

Live phone calls require a Gemini API key and supported Live model, a Twilio account/verified outbound number, a deployed Supabase project, and a public HTTPS dashboard/function endpoint. Configure server-only values in Supabase Edge Function secrets, not in source control or browser variables. `outbound-call` uses Twilio's Calls API; TwiML connects a WebSocket Media Stream to `media-stream`; callback URLs must be public HTTPS URLs and signed Twilio requests are verified. The live call path uses a server-configured `GEMINI_MODEL` (currently defaults to `gemini-3.8-live`) and `GEMINI_VOICE`. Trial Gather has separate `TRIAL_TWILIO_*` credentials and setup in [docs/TRIAL_MODE_DEPLOYMENT.md](docs/TRIAL_MODE_DEPLOYMENT.md); a Twilio trial account may reject the custom callback URL required by NALAM.

For exact secret names, migrations, function deployment commands, schedulers, and the real-phone smoke checklist, follow [docs/GO_LIVE.md](docs/GO_LIVE.md). Apply database migrations before deploying functions. Do not use sample advisories/facilities for citizen outreach. Calls are permitted from 09:00 to 19:00 IST by default; override with `CALL_WINDOW_START` / `CALL_WINDOW_END` (HH:MM, server) and `VITE_CALL_WINDOW_START` / `VITE_CALL_WINDOW_END` (dashboard) only after the window has been reviewed. Live calls can incur charges; this repository does not automatically place a real call during local setup or tests.

## Tests and verification

```powershell
npm run test:unit
npm run test:integration
npm run test:e2e
npm run build
npm run verify
```

`npm run verify` runs Prettier check, ESLint, strict TypeScript, unit/integration tests, the Playwright operator workflow, and the production build. The E2E test uses mock mode. The current verification record and distinctions between automated coverage and live-provider checks are documented in [docs/FINAL_REPORT.md](docs/FINAL_REPORT.md) and [docs/TEST_CASES.md](docs/TEST_CASES.md); rerun the command for the current checkout before relying on those results.

### Conversation quality evaluation

```powershell
npm run eval              # 30 scripted Tamil calls against the real Gemini Live model (~15 min)
npm run eval -- danger    # only the danger-sign scenarios
```

Each scenario is a full call through the real phone bridge over a simulated 8 kHz line, with a
second Gemini voice as the caller. It scores consent, fever, fever days and danger-sign flags
against what was actually saved, and writes [docs/EVAL_RESULTS.md](docs/EVAL_RESULTS.md). It needs
`GEMINI_API_KEY` (free tier is enough) and is not part of `npm run verify`.

## Security and privacy

Health information is sensitive. The system separates permission to call from recording and health-data consent, limits data access with tenant policies, and stores provider secrets server-side. Recording retention is configurable and defaults to 30 days. Review [docs/PRIVACY.md](docs/PRIVACY.md) before handling real data. Do not use real patient details in mock/demo sessions. The implementation and documentation do not establish legal compliance or clinical suitability.

## Limitations and next steps

- Live Twilio/Gemini delivery, deployed RLS behavior, callback timing, and spoken Tamil quality require controlled staging verification; mock tests do not establish these.
- Seed advisories and facilities are synthetic, not official/current health guidance.
- The dashboard has partial English/Tamil labels; it is not fully translated.
- Campaign overflow is not durably queued, and self-service data erasure is not implemented.
- Health staff should review spoken Tamil, consent, and emergency wording before real outreach; operational/privacy/legal review is also required.

## Contributing, license, and screenshots

There is no `CONTRIBUTING.md` or license file in this repository yet. Please open an issue to discuss significant changes, keep changes scoped, and run `npm run verify` before submitting a pull request. Until a license is added, reuse and redistribution are not granted by this repository. No verified product screenshots or public demo URL are included; the local application is the available demonstration.

## Further reading

- [Case study, results and trade-offs](docs/CASE_STUDY.md)
- [Evaluation results](docs/EVAL_RESULTS.md)
- [Running the phone relay on Cloud Run](docs/CLOUD_RUN.md)
- [Architecture](docs/ARCHITECTURE.md)
- [Privacy](docs/PRIVACY.md)
- [Go-live guide](docs/GO_LIVE.md)
- [Test coverage](docs/TEST_CASES.md)
- [Final implementation report](docs/FINAL_REPORT.md)
