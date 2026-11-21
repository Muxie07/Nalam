# PRIORITIZED_ACTION_PLAN

Ordered by dependency. Nothing here is started. All of it awaits your approval.

## Phase 0 · Decisions (no code)

1. **Product scope:** keep the public-health fever survey, or move to patient intake/follow-up as in your brief. This changes the data model. I recommend treating patient intake as a new bounded context and keeping the surveillance flows.
2. **Legal and clinical review owner** for consent text, calling window, DPDP basis, the clinical safety script, and retention periods.
3. **Provider strategy:** pilot first (the ElevenLabs+Exotel PoC in the migration plan), and do not retire Twilio+Gemini yet.

## Phase 1 · Make the existing path trustworthy (small, independent fixes)

| #   | Item                                                                                                          | Ref    |
| --- | ------------------------------------------------------------------------------------------------------------- | ------ |
| 1   | Verify Gemini model ID and that a real call connects (one internal-phone smoke test on a paid Twilio account) | R1, R2 |
| 2   | Fix the silence nudge to ignore raw inbound frames, and add a realistic test                                  | B1     |
| 3   | Chunk or queue campaigns above 25 contacts                                                                    | B2     |
| 4   | Monotonic call-status state machine and conditional updates                                                   | B4     |
| 5   | Consistent public-URL signature checks. Scoped, expiring stream tokens. Mandatory dedicated secret            | B5, B6 |
| 6   | One-active-call-per-contact index. Shorter, heartbeat-refreshed slots                                         | B9     |
| 7   | One configurable calling window, set after legal review                                                       | B11    |
| 8   | Add the missing `config.toml` entries and confirm scheduler auth works                                        | R7     |

## Phase 2 · Consent, privacy, deletion (blocks any real patient use)

9. Consent evidence: timestamp, notice version, utterance reference, audit table (B7).
10. Erasure function plus retention jobs for transcripts, reports and symptoms (B8).
11. Disclose third-party AI processing in the consent script and the privacy doc (R4).
12. Role model beyond tenant = user (clinician, supervisor, auditor). Audit log of who viewed which record.

## Phase 3 · Multilingual foundation

13. Language registry, per-language prompts, widen the DB constraint, remove coercions, state-agnostic advisories (B3).
14. Build the evaluation harness and run the language matrix on the current Gemini path. This yields the baseline any vendor must beat.
15. Native-speaker clinical review per language.

## Phase 4 · Product features per the brief

16. Patient entity (identity, verified fields separated from `patient_reported` fields), with encrypted sensitive columns.
17. Intake schema (history, medications, allergies) with an explicit "reported, unverified" provenance on every field.
18. Campaigns: tables, scheduler, retries, outcome tracking, server-side aggregates (B10).
19. Follow-up flow with authorised retrieval of prior data after the patient re-consents.

## Phase 5 · Provider PoC and scale

20. Provider interfaces. ElevenLabs+Exotel PoC. Vendor answers to the Unknowns list.
21. Load tests and the staged scaling plan. Relay relocation only if the tests demand it.

## Definition of "ready for real patients"

Phases 1–3 complete, a written clinical safety sign-off, a successful real-phone test in each launch language, and a legal sign-off. Until then, the existing documentation's "not ready for real outreach" position stands.
