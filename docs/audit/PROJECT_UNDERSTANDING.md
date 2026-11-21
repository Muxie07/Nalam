# PROJECT_UNDERSTANDING

Audit date: 2026-11-21. Read-only audit of the repository at commit `39b23a4`. No source was edited, nothing deployed, no calls placed.

## 1. What NALAM is today (verified from code)

A **Tamil-first, household fever-surveillance caller** for Tamil Nadu health teams, not a patient-intake platform.

- An operator imports citizen contacts (name, phone, pincode/ward/district, `ta|en`, call consent).
- `outbound-call` places a Twilio call. TwiML connects a Media Stream to `media-stream`, a Deno relay that bridges to Gemini Live.
- The agent confirms identity and discloses it is automated. After spoken consent it starts recording and asks about household fever and related symptoms. It reads an admin-maintained advisory and a nearby facility, flags red flags, and ends the call.
- `log_symptoms` writes one `symptom_reports` row per call. `process-call` sends the recording to Gemini for a summary. `compute-clusters` turns 72-hour fever rates by district/ward into "signals for human review".
- A React dashboard covers contacts, calls, urgent queue, advisories, facilities, clusters and settings.

Per `docs/FINAL_REPORT.md`, only mock mode and local tests have been verified. A Twilio Trial call was rejected (restricted parameters). No real call has succeeded.

## 2. What NALAM is supposed to become (your brief)

A multilingual (Tamil, Hindi, Telugu, Malayalam, Kannada, Bengali, Marathi, ...) voice platform for healthcare organisations. It would do patient intake and follow-up: symptoms, history, medications, allergies. It would keep patient records that persist, retrieve them for authorised follow-ups, and run campaigns with retries.

**The gap is large.** There is no patient entity, no longitudinal record, no medications/allergies/history fields and no follow-up flow. There is no campaign entity or retry. Only Tamil and English exist in the schema, and the prompt is Tamil-only. The current product is a public-health survey caller, and the new vision is a different product that reuses the telephony and voice plumbing.

## 3. VAAKKU reference

Only one page exists: `https://vaakku.org/`. Its links are in-page anchors only, with no separate about, pricing, privacy or demo page. The audio demo player showed 0:00/0:00, so I could not hear it.

| Class                           | Items                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| ------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Verified (explicit on page)** | "Voice infrastructure for a billion citizens". Natural-language phone conversations "in the citizen's own language". Workflow: upload dataset, define objective, system handles scheduling, dialling, speaking, listening and structured extraction. Tamil is "First language live". Extraction of sentiment, voting intent, civic complaints and demographics. Claims of call recording, audit trails and "data residency within India". "<2s" voter-lookup latency (a lookup, not turn latency). "10M+ calls designed for" (a design target). "Early deployment", early-access CTA. Pilot: voter awareness call, Pattukkottai. Use cases listed include "Disaster and public health communications" and "Appointment confirmations and follow-ups". |
| **Not stated**                  | Telephony provider, speech/LLM vendors, other languages, pricing, consent handling, retention, access control, measured concurrency.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| **Inferred**                    | Primary customer is an election-awareness programme for a state government. Architecture is likely similar to NALAM's (the earlier Vaakku project report that this repo's `docs/DECISIONS.md` cites was not available to me, so I did not verify that).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| **Relevant to NALAM**           | Dataset-in, objective-in, structured-out campaign model. Vernacular-first framing. Structured extraction per call. Audit trails. India data residency as a selling point.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| **Irrelevant**                  | Voter-roll lookup, booth information, voting-intent extraction.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |

Do not copy VAAKKU's branding or content.

## 4. Users and workflows

- **Operator/health worker**: imports contacts, starts calls, reviews reports, acknowledges urgent flags.
- **Admin**: JWT `app_metadata.role=admin`. Maintains advisories and facilities.
- **Citizen/patient**: receives the call. Has no self-service path today to withdraw consent or request deletion.

See `END_TO_END_FLOW_AUDIT.md` for the traced journeys.

## 5. Direct answers

- **What is working** (verified by running them today): `tsc -b` and ESLint pass. 37 unit and 48 integration tests pass, all against mocks. Code-reading evidence supports consent-gated recording, a per-tenant 3-call slot lock, and exact-key lookups. I did not run Playwright, the build, or the SQL tests, which need a local Supabase.
- **What is broken**: see `BUG_AND_RISK_REPORT.md` (the silence nudge never fires on real calls, campaigns over 25 contacts fail, status callbacks can overwrite failures, language is hard-wired to Tamil).
- **What is incomplete**: patient model, follow-ups, campaigns and retries, multilingual support, erasure, any real-world validation.
- **What blocks the multilingual patient experience**: schema constraints, a Tamil-only prompt and analysis, a hard-coded state, and no evaluation harness for speech quality.
- **ElevenLabs + Exotel**: not proven better. See `ELEVENLABS_EXOTEL_MIGRATION_PLAN.md`.
- **Fix first**: see `PRIORITIZED_ACTION_PLAN.md`.
