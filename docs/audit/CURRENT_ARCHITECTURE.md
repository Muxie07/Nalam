# CURRENT_ARCHITECTURE

Verified from source, not from the existing `docs/ARCHITECTURE.md`.

```mermaid
flowchart LR
  Op[Operator browser<br/>React/Vite, Supabase JS] -->|RLS reads/writes| PG[(Supabase Postgres)]
  Op -->|JWT| OC[outbound-call]
  OC -->|reserve slot RPC, insert call| PG
  OC -->|Calls API + inline TwiML + StatusCallback| TW[Twilio]
  TW -->|PSTN| Phone[Citizen phone]
  TW <-->|Media Stream WSS<br/>mu-law 8k| MS[media-stream relay<br/>Deno Edge Function]
  MS <-->|WSS BidiGenerateContent<br/>PCM 16k in / 24k out| GL[Gemini Live]
  MS -->|service-key fetch| T[get-advisory / find-facility /<br/>log-symptoms / flag-urgent]
  T --> PG
  T -->|start recording REST| TW
  TW -->|status webhook| CS[call-status]
  TW -->|recording webhook| RC[recording-callback]
  CS --> PC[process-call]
  RC --> PC
  PC -->|download mp3| TW
  PC -->|audio base64| GA[Gemini generateContent]
  PC --> PG
  Cron[External scheduler<br/>not in repo] --> CC[compute-clusters]
  Cron --> PU[purge-old-recordings]
  CC --> PG
  PU -->|DELETE recording| TW
  Op -.separate trial path.-> TO[trial-outbound] --> TW
  TW -.Gather/Say.-> TG[trial-gather] --> GA
```

## Components

| Layer      | Implementation                                                                                                                                                                   | Notes                                                                                                                                                         |
| ---------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Frontend   | `apps/dashboard/src/App.tsx` (2,517 lines, single component file), `VoiceTestPage.tsx`                                                                                           | No router: a `page` state variable. Reads Supabase directly under RLS. Calls `outbound-call` by `fetch` with the user JWT. `VITE_MOCK_MODE` defaults to true. |
| Auth       | Supabase email and password. Admin = `app_metadata.role`                                                                                                                         | Edge functions validate the JWT via `/auth/v1/user`.                                                                                                          |
| DB         | 7 migrations. Tables: contacts, calls, symptom_reports, call_reports, advisories, facilities, urgent_flags, outbreak_clusters, settings, outbound_call_slots, trial_gather_turns | Tenant = `user_id` (each operator account is its own tenant). RLS on all.                                                                                     |
| Relay      | `_shared/relay-core.ts` plus `media-stream/index.ts`                                                                                                                             | Handshake gates, barge-in `clear`, 12 s nudge, time limit, dual-shape tool dispatch.                                                                          |
| Audio      | `_shared/audio.ts`, hand-written mu-law and resample                                                                                                                             | 160-sample padding. No anti-alias filter.                                                                                                                     |
| Tools      | `_shared/health-tools.ts`, `health-repository.ts`                                                                                                                                | Exact-match scope fallback pincode, ward, district, then hard-coded `Tamil Nadu`.                                                                             |
| Post-call  | `process-call`                                                                                                                                                                   | Gemini 2.5 Flash on the full mp3. Never fabricates: unavailable reports on failure.                                                                           |
| Telephony  | Twilio only. HMAC `callId` signature for the stream and status callbacks. Twilio `X-Twilio-Signature`                                                                            | Provider calls are inlined in each function, with no provider interface.                                                                                      |
| Schedulers | None in repo. GO_LIVE says to use an external scheduler                                                                                                                          | Unverified that any is running.                                                                                                                               |

## Observations

- Provider coupling is spread across `outbound-call`, `media-stream`, `call-status`, `recording-callback`, `log-symptoms` (recording start), `process-call`, `download-recording` and `purge-old-recordings`. A provider swap touches about 8 functions.
- One edge function invocation holds two WebSockets for the whole call. Platform wall-clock and concurrency limits for Supabase Edge Functions were **not verified** in this audit and must be confirmed (see the scalability doc).
- Tool calls travel relay to HTTP edge function to PostgREST, adding two network hops per tool call.
- `config.toml` lists only 10 of 15 functions. `compute-clusters`, `purge-old-recordings`, `trial-outbound` and `trial-gather` rely on defaults or deploy flags.
