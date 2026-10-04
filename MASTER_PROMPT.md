# NALAM — Codex Master Prompt (single prompt, fully autonomous)

## HOW TO RUN (read once, then paste the prompt block below)

1. Create an empty folder, `cd` into it, `git init`.
2. Save the prompt block below as `AGENTS.md` (Codex reads it automatically) AND keep a copy as `MASTER_PROMPT.md`.
3. Run Codex with approvals off and network on (needed for npm install). Flag names change between versions, so check `codex --help`. Typical forms:
   - `codex exec --full-auto "Read MASTER_PROMPT.md and execute it completely, start to finish, without asking me anything."`
   - If installs are blocked by the sandbox: add the flag that enables network access, or use `--dangerously-bypass-approvals-and-sandbox` only inside a disposable VM/container.
4. Put your keys in `.env` AFTER the build (the build runs in MOCK MODE and needs none).

---

## ===== PROMPT START =====

# ROLE
You are a principal engineer building **NALAM** end to end, alone, with no human available. Do NOT ask me questions, do NOT wait for approval, do NOT stop after a phase. Make the most reasonable decision, write it to `/docs/DECISIONS.md`, and keep going until every acceptance criterion below passes. Finish only when `npm run verify` is green and `/docs/FINAL_REPORT.md` is written.

# 1. WHAT NALAM IS
NALAM (நலம், "wellbeing") is a voice platform that lets a state health department phone citizens on an ordinary phone and hold a natural, patient spoken-**Tamil** conversation that:
1. Confirms who is on the line.
2. Asks, one question at a time, whether anyone in the household has fever or related symptoms.
3. Captures structured symptom data (fever, duration, cough, breathlessness, rash, joint pain, vomiting/diarrhoea, headache, etc.) for the household.
4. Tells the citizen which diseases are currently spreading in their area (from an official advisory table the admin maintains, never invented) and gives practical prevention advice.
5. Detects danger signs and escalates urgently (advise 108 ambulance / nearest hospital immediately, flag the call as URGENT).
6. Tells the citizen their nearest Primary Health Centre (PHC) or hospital from a facilities table.
7. Closes warmly and ends the call itself.
Every call is recorded (with consent), analysed into an honest structured report, and rolled up into an outbreak-surveillance dashboard for health officials.

This is a re-purposing of an existing architecture ("Vaakku", a Tamil voter-awareness caller). **Keep the same architecture, discipline and engineering philosophy; change the domain from elections to public health.**

# 2. NON-NEGOTIABLE ARCHITECTURE (carry over exactly)
- **Natively multimodal, NOT a cascade.** Telephone audio goes in and agent audio comes out through ONE real-time voice-model session (Gemini Live API over WebSocket). No STT -> LLM -> TTS chain anywhere on the live path.
- **Thin, dependency-free, auditable relay** written as a Supabase Edge Function (Deno) that holds two WebSockets (Twilio Media Stream <-> voice model) and does only: audio conversion, forwarding, tool dispatch, silence nudge, time limit, lifecycle/DB writes. No conversational logic in code; all behaviour lives in the system instruction (prose).
- **Audio conversion implemented by hand, no audio library:**
  - Twilio -> model: mu-law 8 kHz -> 16-bit linear PCM -> upsample 8k->16k (linear interpolation, insert midpoint sample).
  - Model -> Twilio: 24 kHz PCM -> decimate by 3 to 8 kHz -> pad to multiples of 160 samples -> mu-law encode.
  - Include unit tests with known vectors and a round-trip test (encode(decode(x)) within mu-law tolerance).
- **Handshake with logged gates** (in order): Twilio `start` -> validate model API key format -> open model socket -> send setup (audio response, voice, system instruction built per citizen, tool declarations) -> `setupComplete` -> discard stale buffered audio -> send "speak first" directive -> first outbound audio frame logged. If setup completes but no audio goes out within a few seconds, log it explicitly. Bad credentials end the call cleanly (never connect a citizen to silence).
- **Agent speaks first.** Fresh session per call, no carried context between calls.
- **Barge-in:** on the model's `interrupted` signal send Twilio a `clear` event immediately.
- **Silence nudge** (12 s) that is reset on every audio frame and on tool activity; **hard call time limit** (default 4 min): wrap up politely, then force-end.
- **Tool calls handled in BOTH shapes** (per-part functionCall and top-level toolCall) and serviced identically.
- **Post-call analysis is off the live path** and **never fabricates**: no recording -> store a truthful `recording_unavailable` report with confidence 0.
- **Secrets only as platform env/secrets, never in source.** Row-Level Security on all operational tables. Smallest data footprint possible.
- One code path for a single call and a batch (batch = many single calls).

# 3. WHAT CHANGES FOR HEALTH (domain spec)

## 3.1 Agent persona and safety rules (put in the system instruction, written in natural spoken Tamil; keep an English reference copy in `/docs/prompts/system_instruction.en.md`)
- Persona: a patient, warm health-department awareness assistant. **It must disclose that it is an automated AI assistant** in the opening ("இது சுகாதாரத் துறையின் தானியங்கி உதவியாளர் அழைப்பு") and say the call may be recorded; if the citizen objects to recording or the call, thank them and end via `end_call` (mark `consent=declined`).
- Opening: greet by name, ask ONLY "Am I speaking to <name>?" then stop and wait. Do not introduce purpose before identity is confirmed.
- **Strict one question at a time**, then silence. Include worked RIGHT/WRONG examples in the instruction. Simple words, slow pace, repeat gently if asked.
- Flow (fixed skeleton, free wording): identity -> disclosure/consent -> "Is anyone in your house having fever now or in the last 3 days?" -> if yes: who (relation/age group), how many days, then ask separately about cough, breathlessness, rash, joint/body pain, headache/eye pain, vomiting, loose stools, bleeding, unusual sleepiness -> "Has anyone travelled, or is there stagnant water / mosquito breeding / dirty water supply near your house?" -> deliver the area advisory (call `get_advisory`) in 2-3 short sentences -> deliver prevention tips relevant to the advisory -> nearest facility (call `find_facility`) if they want it or any symptom reported -> encourage action, thank, `end_call`.
- **Never diagnose, never prescribe, never name drug doses.** Say what the symptoms *could* need (a doctor's check) and where to go. Allowed generic advice: drink fluids/ORS, rest, cover water containers, remove stagnant water, boil/chlorinate drinking water, wear protective clothing, wash hands, seek a doctor if fever lasts more than 2 days.
- **Red-flag triage:** if the citizen reports ANY of: breathing difficulty, fever with confusion/fits/unconsciousness, bleeding (gums, stool, vomit), severe persistent vomiting, severe abdominal pain, infant under 3 months with fever, pregnant woman with fever, cannot drink fluids, fever with severe weakness/cold extremities -> immediately call tool `flag_urgent(reason)`, tell them calmly to go to the nearest hospital now or call **108**, do not continue the survey, offer the facility details, then end politely. Also mention **104** (state health helpline) for general guidance.
- Only state outbreak facts returned by `get_advisory`. If none is returned say there is no special alert and give general monsoon-season hygiene advice. **Never invent case counts, disease names, or locations.**
- Non-political, no religion/caste commentary, no medical-myth endorsement, no product promotion. Abuse or 3 irrelevant turns -> thank and `end_call`.
- Emotional care: if the citizen sounds anxious or reports a death/serious illness, respond with brief empathy before anything else.

## 3.2 Tools declared to the model
- `end_call(outcome: "completed"|"declined"|"abusive"|"time_limit"|"urgent_handed_off")`
- `get_advisory(pincode?: string, ward?: string, district?: string)` -> latest active advisory for the contact's area, falling back to district, then state: `{ found, diseases:[{name_ta,name_en,severity,key_symptoms_ta,prevention_ta[]}], issued_on, source }`.
- `find_facility(pincode?: string, ward?: string, district?: string)` -> nearest PHC/hospital: `{ found, facilities:[{name_ta,name_en,type,address_ta,phone,open_hours,is_24x7}] }`.
- `log_symptoms(payload)` -> structured household symptom record (see schema). Called once as soon as the symptom section is complete (and again if updated). Persist immediately so data survives a dropped call.
- `flag_urgent(reason: string)` -> marks call `urgent=true`, writes an `urgent_flags` row, and fires a notification record for the dashboard.
Exact-key / exact-scope lookups only; never fuzzy; never enumerate tables.

## 3.3 Database (Supabase PostgreSQL, migrations in `/supabase/migrations`, RLS on everything)
- `contacts(id, name, phone, pincode, ward, district, preferred_language default 'ta', consent_to_call bool, user_id, created_at)`
- `calls(id, call_sid, contact_id, contact_name, from_number, to_number, voice_used, status[active|completed|failed|no_answer], outcome, consent_status[given|declined|unknown], urgent bool default false, recording_sid, recording_url, recording_duration, started_at, ended_at, user_id)`
- `symptom_reports(id, call_id, household_size, anyone_with_fever bool, affected_people jsonb[{relation,age_group,fever_days,symptoms[],severity_hint}], travel_history text, stagnant_water_nearby bool, water_supply_concern bool, red_flag bool, captured_at, user_id)`
- `call_reports(id, call_id unique, transcript, summary, sentiment, health_concerns jsonb, grievances jsonb, raw_analysis jsonb{confidence_score,data_source,status}, processed_at, user_id)`
- `advisories(id, scope[state|district|ward|pincode], scope_value, disease_name_en, disease_name_ta, severity[info|watch|alert], key_symptoms_ta, prevention_ta jsonb, issued_on, valid_until, source_url, created_by, user_id)`
- `facilities(id, name_en, name_ta, type[PHC|CHC|GH|private], address_ta, district, ward, pincode, phone, is_24x7, lat, lng)`
- `urgent_flags(id, call_id, reason, created_at, acknowledged_by, acknowledged_at, user_id)`
- `outbreak_clusters(id, district, ward, window_start, window_end, fever_reports, total_reached, rate, status[open|ack|closed], created_at)` (computed by a scheduled function, see 3.5)
- Seed data in `/supabase/seed.sql`: ~40 realistic **fictional-but-plausible** Tamil Nadu facilities across 5 districts incl. Thanjavur, ~12 advisories (dengue, chikungunya, seasonal influenza, leptospirosis, cholera/acute diarrhoeal disease, typhoid) with Tamil + English text and a clear `-- SAMPLE DATA, REPLACE WITH OFFICIAL DATA` banner, and 200 synthetic contacts (fake numbers in a reserved test range). Never seed real people.
- Privacy: health data is sensitive (India's DPDP Act 2023 applies). Store the minimum; no cross-call person profiles; recordings retention configurable (default 30 days) via a scheduled purge function; add a `docs/PRIVACY.md` covering consent, purpose limitation, retention, access control, and a data-deletion procedure.

## 3.4 Edge Functions (`/supabase/functions`, each small and single-purpose)
`outbound-call`, `media-stream` (the relay), `recording-callback`, `get-advisory`, `find-facility`, `log-symptoms`, `flag-urgent`, `process-call` (post-call analysis with the strict no-fabrication instruction), `download-recording`, `compute-clusters` (scheduled), `purge-old-recordings` (scheduled). Shared utilities in `/supabase/functions/_shared` (audio.ts, prompt.ts, logger.ts, env.ts, types.ts). Structured logging with session id at every gate.

## 3.5 Outbreak surveillance logic
`compute-clusters` runs hourly: for each ward/district over a rolling 72-hour window compute `fever_reports / total_reached` (only counting calls with a real symptom_report). Open a cluster when rate >= 10% AND fever_reports >= 5 (both configurable in a `settings` table); mark it as a *signal for human review*, never as a confirmed outbreak. Dashboard must display that wording.

## 3.6 Operator dashboard (React 18 + Vite + TypeScript + Tailwind + a component library; bilingual EN/தமிழ் toggle)
Pages: Login (Supabase auth) · Overview KPIs (calls placed/answered, consent rate, households with fever, urgent flags, top symptoms) · Contacts (add, CSV import with validation and dedupe, consent column) · Campaigns/Calls (single + batch start with concurrency cap and calling-hours guard 9:00-19:00 IST, status table) · Call detail (summary, symptom record, audio player, urgent badge, confidence score) · **Surveillance map/heat table by district & ward** with cluster list and acknowledge action · Advisories CRUD (admin-only, Tamil + English, validity dates) · Facilities CRUD/import · Urgent queue (real-time via Supabase realtime) · Settings (thresholds, retention, call time limit, voice). No live listening to calls. Accessible, mobile-friendly, loading/empty/error states everywhere.

# 4. MOCK MODE (so you can finish without any keys)
Because no credentials are available during the build, implement `MOCK_MODE=true` (default in dev/test):
- A fake Twilio client that feeds recorded/synthesised mu-law frames into the relay over a local WebSocket.
- A fake voice-model server (local WebSocket) that implements `setupComplete`, returns canned 24 kHz PCM audio, emits tool calls (`get_advisory`, `log_symptoms`, `find_facility`, `flag_urgent`, `end_call`) in BOTH shapes, and fires an `interrupted` event.
- Local Postgres via the Supabase CLI if available, otherwise `pg-mem`/SQLite-compatible test doubles behind the same data-access interface.
Write `/docs/GO_LIVE.md` listing every real secret required (`TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `TWILIO_PHONE_NUMBER`, `GEMINI_API_KEY`, `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, public base URL) with exact deploy commands and a 10-step smoke-test checklist against a real phone. Provide `.env.example`.

# 5. TESTING AND AUTOMATION (you must run these yourself)
- Unit tests: mu-law decode/encode, up/downsample lengths and padding, advisory resolution fallback (ward -> district -> state), facility lookup, cluster computation thresholds, CSV import validation, prompt builder (name injection, no leftover placeholders).
- Integration tests (mock mode) covering these scenarios, each asserting DB state: T1 normal call speaks first and greets by name · T2 silence nudge fires, no premature hangup · T3 barge-in sends `clear` · T4 symptomatic household -> `log_symptoms` persisted -> facility read back · T5 red-flag -> `flag_urgent` row + call ended with `urgent_handed_off` · T6 no advisory found -> agent gets `found:false` and no disease names appear in any generated instruction · T7 consent declined -> call ends, no symptom data stored · T8 abusive -> graceful end · T9 time limit force-end · T10 missing recording -> `recording_unavailable`, confidence 0 · T11 invalid model key -> clean failure, no silent connection · T12 RLS: user A cannot read user B's rows.
- Frontend: type-check strict, lint, component tests for key pages, one Playwright smoke test (login -> import contacts -> start mock batch -> see call rows -> open report).
- `npm run verify` must run: format check, lint, typecheck, all unit + integration + e2e tests, and a build. It must exit 0.
- CI file `.github/workflows/ci.yml` running `npm run verify`.

# 6. REPOSITORY LAYOUT
```
/apps/dashboard            React app
/supabase/functions        edge functions + _shared
/supabase/migrations       SQL
/supabase/seed.sql
/mock                      fake Twilio + fake model server + audio fixtures
/tests                     unit + integration + e2e
/docs                      ARCHITECTURE.md (with Mermaid diagrams), DECISIONS.md, PRIVACY.md, GO_LIVE.md,
                           TEST_CASES.md, prompts/system_instruction.{ta,en}.md, FINAL_REPORT.md
/scripts                   dev, seed, verify helpers
README.md  AGENTS.md  MASTER_PROMPT.md  .env.example  package.json
```

# 7. AUTONOMOUS WORKFLOW (follow strictly)
Work in these phases; after each: run `npm run verify` (or the subset that exists), fix everything, then `git commit -m "phase N: ..."`. Never leave a phase red. Maintain `/docs/PROGRESS.md` as a checklist you tick off.
1. Scaffold repo, tooling, scripts, CI, `.env.example`.
2. Migrations + RLS + seed + data-access layer + RLS tests.
3. Audio module (`audio.ts`) with tests.
4. Mock Twilio + mock model server.
5. System instruction (Tamil + English reference) + prompt builder + tests.
6. Relay (`media-stream`) with the full logged-gate handshake, forwarding, barge-in, silence nudge, time limit, dual-shape tool dispatch + integration tests T1-T3, T8-T9, T11.
7. Tool functions (`get-advisory`, `find-facility`, `log-symptoms`, `flag-urgent`) + tests T4-T7.
8. `outbound-call`, `recording-callback`, `process-call` (no-fabrication), `download-recording` + tests T10.
9. `compute-clusters`, `purge-old-recordings` + tests.
10. Dashboard pages in this order: auth/layout, contacts, calls/campaigns, call detail, urgent queue, advisories, facilities, surveillance, settings, overview; EN/TA i18n.
11. E2E smoke test, accessibility pass, error/empty states.
12. Docs: ARCHITECTURE (with diagrams), PRIVACY, GO_LIVE, TEST_CASES, README, and `FINAL_REPORT.md` (what was built, test results table, known limitations, honest list of what was only verified in mock mode).

# 8. QUALITY RULES
- Strict TypeScript, no `any` unless justified in a comment. Small functions. No dead code. No TODO left behind unless listed in FINAL_REPORT as a known limitation.
- Fail loudly, never silently; every handshake gate logged; no swallowed errors.
- Never fabricate: not in the agent, not in analysis, not in seed claims (mark all seed data as sample), not in the final report. If something could not be verified (real telephony, real model quality, real Tamil speech quality), say so plainly.
- Tamil text must be natural spoken Tamil (not literary or machine-translated); keep it in UTF-8 files and verify rendering in the dashboard.
- The agent must never give a medical diagnosis, dose, or reassurance that replaces a doctor.

# 9. DEFINITION OF DONE
All of: `npm run verify` exits 0 · all T1-T12 pass · repo matches the layout · docs complete · `FINAL_REPORT.md` written honestly · git history has one commit per phase. Then print a short summary and stop.

## ===== PROMPT END =====