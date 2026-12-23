# NALAM architecture

## Current phone path

Real calls use the `phone-stream` relay on Google Cloud Run, which shares one conversation engine
with the browser demo (`phone-bridge.ts` ⇄ `web-voice-core.ts` ⇄ `gemini-live-adapter.ts`).
Calls are not recorded, except numbers listed in `DEMO_RECORD_NUMBERS`; the Tamil transcript is
saved after the caller agrees to the note. See `docs/PHONE_PATH.md` and `docs/CLOUD_RUN.md`.

The sections below describe the original `media-stream` relay and its recording-based post-call
analysis. That code is kept and tested, but real calls no longer use it.

## Original live audio path (`media-stream`)

```mermaid
sequenceDiagram
    participant C as Citizen phone
    participant T as Twilio Voice / Media Streams
    participant R as Supabase Edge media relay
    participant G as Gemini Live WebSocket
    participant D as Supabase Postgres
    C->>T: Ordinary telephone audio
    T->>R: Signed stream start + 8 kHz mu-law frames
    R->>D: Resolve call/contact and activate call
    R->>G: Fresh session setup and Tamil instructions
    G-->>R: setupComplete
    R-->>G: Speak-first instruction
    R->>G: 16 kHz PCM frames (hand converted)
    G-->>R: 24 kHz PCM frames / tool calls
    R-->>T: 8 kHz mu-law audio / barge-in clear
    G-->>R: Consent-only `log_symptoms` call
    R->>D: Persist recording consent
    R->>T: Start recording by authenticated Calls API
    G-->>R: Health tools / end_call
    R->>D: Save operational records and call outcome
    T-->>D: Signed call and recording callbacks
    D-->>R: Recording metadata only after consent
```

The relay forwards audio and tool calls; conversation flow and health boundaries live in the system instruction. The first `start` event is validated using a signed `callId` and `signature` in Twilio `<Parameter>` values. Twilio does not support query strings on a Media Stream URL, so the stream endpoint does not put identifiers in its URL. It verifies those custom values before opening the model socket.

Twilio audio conversion is local and hand-coded: mu-law 8 kHz to 16-bit PCM with 8-to-16 kHz interpolation; model 24 kHz PCM to 8 kHz samples, padded to 160-sample frames and mu-law encoded. Barge-in sends `clear`, tool calls support both Gemini event shapes, silence nudges reset on call activity, and a hard call deadline forces an end after a short polite wrap-up window.

## Consent and recording

Three permissions are separate: permission to call a contact, permission to record the call, and permission to collect household health information. Call permission is stored on the contact. Recording/health consent is asked aloud after identity confirmation. The call starts unrecorded; immediately after a clear yes, the assistant calls `log_symptoms` with `consent_only: true`. The tool persists consent first, then the function calls Twilio's in-progress Call Recording endpoint. If that start fails, the relay ends the call rather than continuing to collect health information. Symptom records are stored only after consent is given.

Twilio callbacks verify `X-Twilio-Signature`. A completed recording callback starts post-call processing off the live path. Missing media produces a `recording_unavailable` report with `confidence_score: 0`, null transcript, and no invented symptoms. If media exists but retrieval or analysis fails, the report says `analysis_unavailable` with zero confidence. Successful Gemini analysis is schema-bounded and carries a confidence score; it is an automated aid, not a clinical judgment.

## Data and tenant boundaries

Operational tables have row-level security and owner policies on `user_id`. Service-role keys stay in Edge Function secrets. Edge functions that accept citizen-facing browser requests validate Supabase Auth ownership. Twilio callback endpoints validate Twilio signatures. Internal scheduled/post-call endpoints require the service role bearer token.

Advisory and facility selection uses exact area keys, excludes sample rows, and falls back in order from pincode to ward to district (then state for advisories). It never fuzzy-matches. Sample data is synthetic and marked `is_sample`.

Live outbound campaigns reserve up to three tenant-scoped call slots atomically in Postgres before contacting Twilio. Signed status callbacks and call-end transitions release slots. Contacts beyond current capacity are returned as pending IDs so the operator can retry them after calls finish; this is not a durable background queue.

## Post-call and scheduled work

```mermaid
flowchart LR
    CB[Signed Twilio recording callback] --> PC[process-call]
    PC --> TR[Authenticated Twilio recording fetch]
    TR --> GA[Gemini audio analysis]
    GA --> CR[Upsert call report]
    CS[Hourly scheduler] --> CC[compute-clusters]
    CC --> SR[Real symptom reports in rolling 72h]
    SR --> OC[Open or update human-review signal]
    PS[Daily scheduler] --> PR[purge-old-recordings]
    PR --> TD[Delete expired Twilio recording]
    TD --> MD[Clear recording metadata]
```

`compute-clusters` groups only reached calls with persisted symptom reports, by the contact's district and ward, and applies the per-tenant rate/minimum thresholds. It writes “Signal for human review,” never a confirmed-outbreak status. `purge-old-recordings` deletes the Twilio media resource after the configured retention period and then clears the recording SID, URL, and duration.

## Runtime boundaries

- React/Vite dashboard runs in the browser; `MOCK_MODE` is on by default and mock campaigns are local simulations only.
- Supabase Edge Functions run on Deno; local deterministic services have unit coverage under Node/Vitest.
- This repository does not include a deployed Supabase project or production credentials. Provider behavior still needs a controlled real-number smoke test.
