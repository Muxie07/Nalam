# END_TO_END_FLOW_AUDIT

Status key: ✅ implemented and consistent, ⚠️ implemented with defects, ❌ absent. "Verified" means traced in code. Nothing here was exercised against real Twilio, Gemini or a deployed Supabase.

## A. Patient onboarding: ⚠️

Path: `App.tsx` `addContact` / `importCsv`, then `validateContactsCsv` (`src/domain/data.ts`), then `supabase.from('contacts').insert`. RLS `contacts_owner`.

- E.164 validated. A 10-digit Indian number with no `+91` is rejected rather than normalised.
- `consent_to_call` is a bare boolean from a form or CSV column. There is no timestamp, source, notice version or evidence (B8).
- `preferred_language` coerced to `ta` unless exactly `en` (B3).
- Dedupe only against the 500 contacts the page loaded. DB `unique(user_id, phone)` rejects the entire batch insert on one duplicate (B12).
- The entity is a "contact", not a patient: no DOB or sex, no external patient ID, no identity-verification field.

## B. Outbound calling: ⚠️

`App.tsx startCalls` → `outbound-call` → `getRequestUserId` → contacts query (own, consented, non-sample) → `reserve_outbound_call_slot` RPC (advisory-lock, max 3) → insert `calls` → Twilio `Calls.json` with inline TwiML and `StatusCallback`.

- Eligibility check is server-side and sound for ownership, consent flag, E.164 and sample data.
- Dashboard sends every consented contact when none are selected. The server rejects more than 25 (B2).
- No guard against calling the same contact twice in flight or recently (B10).
- Queued contacts are only "left selected" in the UI. There is no durable queue.
- Calling-hours window is 09:00–23:00 server-side, but the dashboard text and the original spec say 09:00–19:00 (B11).

## C. Live conversation: ⚠️

Twilio WS `start` → signature check → key format check → `loadCall` → model WS → `setup` → `setupComplete` → "speak first" → audio relay.

- The path is a single multimodal model session. There is no separate STT/LLM/TTS stage in this code, so "speech recognition" is internal to Gemini. Transcripts are not enabled live (`includeTranscriptions` off).
- Barge-in sends `clear` ✅.
- Silence nudge cannot fire on a live call (B1).
- `end_call` hangs up via the REST API immediately, so the farewell can be truncated (risk R3).

## D. Information collection: ⚠️

Model calls `log_symptoms` → `logSymptomsTool` (strict validation, whitelist of 11 symptom keys, bounds) → `saveSymptoms` (upsert by call). Good defensive validation. Scope is fever-surveillance only: no medications, allergies, conditions or history. Data is "caller-reported" in practice, but nothing in the schema labels it unverified.

## E. Future patient interaction: ❌

`buildSystemInstruction` receives only name and area. No prior-call retrieval and no patient timeline. The prompt says every call is fresh and forbids claiming memory. Delivering E needs a patient model, a consent-to-retain flow and an authorised-retrieval design.

## F. Campaign management: ❌ (placeholder only)

There is no `campaigns` table. "Campaigns" is a page that starts calls for selected contacts. There is no scheduler, no retry on `no_answer`/`busy`, and no per-campaign outcome tracking.

## G. Dashboard: ⚠️

Reads at most 500 contacts, 300 calls and 300 reports, and computes KPIs client-side, so figures are silently wrong beyond the caps (B12). Call detail, urgent queue (realtime publication exists) and cluster acknowledge work in principle. The audio player goes through `download-recording` (owner-checked) ✅.

## Post-call and callbacks: ⚠️

`call-status` and `recording-callback` both trigger `process-call`. Order is not guaranteed, so analysis can run twice and a transient failure report can appear first. `call-status` overwrites status unconditionally (B5).
