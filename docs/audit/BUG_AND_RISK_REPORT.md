# BUG_AND_RISK_REPORT

**Verified** = traced in source (and, where noted, contradicted or hidden by an existing test). **Risk** = plausible, needs a real environment to confirm. No live system was touched. Local results today: `tsc -b` ✅, ESLint ✅, unit 37/37 ✅, integration 48/48 ✅. Playwright, the build and the SQL tests were not run.

## Verified bugs

### B1 · HIGH · Silence nudge never fires on a real call

- **Where:** `supabase/functions/_shared/relay-core.ts`, the Twilio `media` branch (calls `resetSilence()` on every inbound frame).
- **How:** Twilio streams about 50 frames/s continuously, including during silence. Each frame resets the 12 s timer, so it never expires.
- **Impact:** A caller who goes quiet gets no re-prompt. The call runs to the time limit.
- **Why tests pass:** T2 (`tests/integration/relay.test.ts`) never sends inbound media after the greeting.
- **Fix:** Reset on model audio, tool activity and caller _speech_ (use the model's turn/activity signals), not on raw frames.
- **Test:** T2 variant that streams silent mu-law frames at 20 ms intervals and asserts the nudge fires.

### B2 · HIGH · Campaigns over 25 contacts fail outright

- **Where:** `App.tsx startCalls` sends all consented contacts when none are selected. `outbound-call/index.ts` rejects `ids.length > 25` with 400.
- **Impact:** With 26 or more consented contacts, "start" returns `invalid_contact_ids` and nothing runs. The mock path silently slices to 25, so tests hide it.
- **Fix:** Chunk client-side, or move to a server-side campaign queue.
- **Test:** E2E with 30 consented contacts against the real handler.

### B3 · HIGH · Language is hard-wired to Tamil

- **Where:**
  - `migrations/…0001` `check (preferred_language in ('ta','en'))`.
  - `data.ts` coerces anything other than `en` to `ta`.
  - `instructions.ts` is Tamil-only and ignores `preferred_language`.
  - `relay-core.ts` nudge text says "simple Tamil".
  - `process-call` prompt says "Tamil".
  - `health-tools.ts` hard-codes state `Tamil Nadu`.
  - `types.ts` declares an `'ta'|'en'` union.
- **Impact:** A Hindi or Telugu contact imports as Tamil and is called in Tamil. English contacts are also called with the Tamil prompt (stored but unused).
- **Fix:** Language registry, per-language prompts, remove the coercion, widen the DB constraint, make state configurable.
- **Test:** Import `hi` and assert it is preserved. Prompt builder per language. Integration test per language.

### B4 · MEDIUM · `call-status` overwrites terminal state

- **Where:** `call-status/index.ts` sets `status` unconditionally.
- **How:** The relay marks a call `failed` (model error). Twilio then reports `completed`, which overwrites it to `completed` with `outcome=null`.
- **Impact:** Failed conversations are reported as completed, which skews KPIs and hides failures.
- **Fix:** A monotonic state machine (only `active→*`), with a conditional update (`status=eq.active`).
- **Test:** Unit test of transitions plus callback replay.

### B5 · MEDIUM · Webhook signature validated against `request.url`

- **Where:** `call-status` uses `request.url`. `recording-callback` correctly rebuilds from `PUBLIC_BASE_URL`.
- **Impact:** Behind a proxy `request.url` may differ in scheme or host, giving permanent 401s. Slots would then be released only by the 2-hour expiry. Whether this occurs on Supabase is **unverified**. The repo's own Trial docs flag the same uncertainty.
- **Fix:** Use the `PUBLIC_BASE_URL`-based URL consistently, and check on a deployed project.

### B6 · MEDIUM · Stream/status signature is replayable and unscoped

- **Where:** `security.ts signStreamCall` is `HMAC(callId)`, with no expiry or purpose. The same value is used for the stream and status callbacks. `STREAM_SIGNING_SECRET` falls back to the service-role key. `setCallActive` sets `status='active'` for any call with a valid signature.
- **Impact:** Anyone who obtains one signed URL (logs, Twilio console) can reopen the stream for a finished call and flip it back to active. This needs the signature, so the severity is moderate.
- **Fix:** Purpose-scoped, expiring tokens. Require a required dedicated secret. Refuse streams for non-active or already-started calls.

### B7 · MEDIUM · Consent is asserted by the model, not verified

- **Where:** `logSymptomsTool` accepts `consent_given=true` from model arguments. `recordConsent` then flips `consent_status`, and recording starts.
- **Impact:** A prompt-injected or confused model can start recording and unlock health-data storage without a real "yes". Nothing stores the utterance as evidence. The DB `consent_to_call` has no provenance.
- **Fix:** Store consent timestamp, notice version, and a transcript snippet or audio offset. Add an independent check (ASR confirmation) for the consent turn. Add an audit table.

### B8 · MEDIUM · Deletion and retention gaps

- **Where:** `App.tsx` contact delete ("Call history is retained"). `calls.contact_id` is `on delete set null`, but `contact_name` and `to_number` stay. `purge-old-recordings` touches recordings only. `call_reports.transcript` and `symptom_reports` never expire.
- **Impact:** Erasure leaves identifiable data and health data indefinitely. `docs/PRIVACY.md` admits this.
- **Fix:** An erasure procedure and function covering the contact, calls, reports, symptoms, flags and provider recordings. Retention jobs for transcripts and reports.

### B9 · MEDIUM · Duplicate calls and stuck capacity

- **Where:** `outbound-call` has no per-contact in-flight or recent-call check. Slots live 2 hours (`outbound_call_slots.expires_at`).
- **Impact:** A double-click calls the same citizen twice. If neither the relay nor the callback ends a call, the tenant loses capacity for up to 2 h (3 stuck calls block all dialling).
- **Fix:** A unique partial index on `(user_id, contact_id) where status='active'`. Shorten the slot TTL and refresh it by heartbeat.

### B10 · MEDIUM · Dashboard data and import correctness

- **Where:** `refresh()` caps at 500 / 300 / 300 rows. KPIs are computed client-side. CSV dedupe uses only the loaded 500 phones.
- **Impact:** Wrong KPIs at scale. A duplicate beyond the cap fails the whole import via the unique constraint.
- **Fix:** Server-side aggregates (views or RPC). Use upsert with `on_conflict`, or a per-row report.

### B11 · MEDIUM · Calling-hours inconsistency

- **Where:** `telephony.ts isWithinCallingHours` is 09:00–23:00. The master prompt specified 09:00–19:00, and the trial path uses 09:00–19:00.
- **Impact:** Calls up to 23:00 IST. Exotel's TRAI FAQ summary says commercial calls are restricted to 09:00–21:00 and transactional is 24/7. Which category a health call falls under needs legal advice.
- **Fix:** A single configurable window, set after legal review.

### B12 · LOW/MEDIUM · Audio quality defects

- **Where:** `audio.ts downsample24to8` takes every third sample with no low-pass filter (aliasing). Each model chunk is zero-padded to 160 samples (inserts silence at chunk boundaries if a chunk is not a multiple of 480). `upsample8to16` interpolates per frame, so the last sample of each frame is not interpolated.
- **Impact:** Audible harshness or clicks. This matters most for tonal and phonemically dense Indic speech. Perceptual impact is unmeasured.
- **Fix:** A FIR low-pass before decimation, with carry-over state across chunks. A listening test.

## Risks (not confirmed)

- **R1 Model ID** `gemini-3.8-live` is the code default. I could not verify it exists or supports `enableAffectiveDialog`, so a bad value fails every call at setup. Confirm against Google's current model list.
- **R2 Trial-mode incompatibility** with a custom `Url`, per the repo's own docs. Production Media Streams on a Twilio trial were also rejected.
- **R3 Farewell truncation:** `end_call` is awaited and Twilio is hung up through the REST API immediately. Audio already queued at Twilio may be cut off.
- **R4 Third-party processing:** full call audio (health data) goes to Google for analysis, and the API key is in the WebSocket URL query. The consent script does not mention it, and data location for Gemini was not verified.
- **R5 Cluster logic** counts calls, not households, and keys on free-text district/ward. Re-called households double-count, and spelling variants fragment clusters.
- **R6 Exact-match lookups:** a "Thanjavur" vs "Thanjavur " or Tamil-script mismatch silently returns `found:false`. Out of the box all advisories and facilities are `is_sample=true` and excluded, so the agent has no advisory or facility until real data is entered (by design, but easy to miss).
- **R7 `verify_jwt`:** `config.toml` omits 5 functions. Scheduler calls with the service key may be rejected if the key is not a JWT (newer Supabase key formats). Unverified.
- **R8 Resource use:** the 100,000-row scans in `compute-clusters` and `purge-old-recordings` load whole tables into memory. Recording analysis base64-encodes up to 15 MB in one function invocation.
- **R9 Race windows:** `urgent_flags` is check-then-insert and the recording-start lease is read-after-write, both low probability.

## Testing gaps

T12 (RLS) is not a live two-user test. T10 is a unit test of the fallback only. No test covers real inbound-frame cadence, Twilio signatures behind a proxy, concurrent slot reservation (an SQL harness exists but was not run), or any non-Tamil language.
