# Clinical validation gaps

Everything here must be resolved by qualified Indian clinicians (and, where noted, the state health department) before any rule is used with the public.

## A. Sources located but not read

| Gap                                                                                                                                                        | Impact                                                                                  | Action                                                              |
| ---------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------- | ------------------------------------------------------------------- |
| NCVBDC dengue 2023 (S02), chikungunya 2023 (S03), malaria ASHA module 2025 (S07) were downloaded but their text could not be extracted in this environment | Indian warning signs, grouping and referral criteria are taken from WHO and CDC instead | Reviewer reads S02, S03, S07 and reconciles every `[verify]` marker |
| WHO arboviral guideline 2025 (S01) recommendations not extracted                                                                                           | Latest GRADE recommendations not reflected                                              | Extract the triage-relevant recommendations                         |
| NCDC leptospirosis guideline (S21) URL returned 404; WHO leptospirosis page returned no content                                                            | Leptospirosis row is unsourced                                                          | Obtain the current NCDC document                                    |
| IDSP/IHIP case definitions only partly read; versions differ (S25)                                                                                         | Syndrome codes may not match IHIP                                                       | Use the current IHIP definitions                                    |

## B. Not sourced at all

Pregnancy danger signs; fever in young infants; adult chest pain; COVID-19 and influenza warning signs; heat illness; animal bites and rabies; scrub typhus; Japanese encephalitis/AES; chickenpox; mental distress protocol and helpline. See the register.

## C. Decisions only a clinician can make

| #   | Decision                                                                          | Notes                                                                                                                         |
| --- | --------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------- |
| 1   | **Fever duration limit** for "see a doctor"                                       | Original NALAM specification says "more than 2 days". The current demo code uses "2 or more days". No source found for either |
| 2   | Time frame wording for ORANGE ("today", "within 24 hours", "as soon as possible") | S18 says "consult", without a time                                                                                            |
| 3   | Fever with blood in stool: ORANGE or RED                                          | WHO lists blood in stool as a severe dengue sign (S05) and as a "consult" sign for diarrhoea (S18)                            |
| 4   | Fever with diarrhoea or vomiting (no other sign): YELLOW or ORANGE                | C12                                                                                                                           |
| 5   | Fever with rash, severe joint pain, or chills: YELLOW or ORANGE                   | C04, C05, C07                                                                                                                 |
| 6   | Pregnancy: is any fever RED? Jaundice?                                            | NALAM rule says fever is RED                                                                                                  |
| 7   | Infant age cut-off (under 2 or under 3 months)                                    | NALAM says 3 months; IMNCI young infant is under 2 months `[verify]`                                                          |
| 8   | Older adults and chronic illness: lower threshold?                                | C30                                                                                                                           |
| 9   | Whether NALAM may say "a blood test is worth doing" when an advisory exists       | Borderline medical advice                                                                                                     |
| 10  | Whether to ask pregnancy status, and how                                          | Sensitive; consent and wording                                                                                                |
| 11  | The exact spoken RED instruction in Tamil                                         | Must be short, unambiguous and tested with callers                                                                            |
| 12  | Whether 104 is the right non-emergency number for Tamil Nadu                      | Operational check                                                                                                             |

## D. Known problems in the current NALAM demo (found during this research)

| Problem                                                                                                                                     | Where                                                                                              | Severity                                                |
| ------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------- | ------------------------------------------------------- |
| ~~Fever with 2 or more other symptoms escalated to "see doctor today"~~                                                                     | **Fixed 2026-11-27:** removed; only named signs and combinations are used                          | —                                                       |
| ~~Fever threshold was "2 or more days"~~                                                                                                    | **Fixed 2026-11-27:** now "more than 2 days", matching the specification; still awaits decision C1 | —                                                       |
| Only 11 symptom keys; confusion, seizure, neck stiffness, chest pain, jaundice, dehydration, infant and pregnancy status cannot be recorded | `supabase/functions/_shared/prompt.ts` tool schema                                                 | RED signs can be said but not stored as structured data |
| `joint_pain` merges body pain and joint pain; `eye_pain` merges pain behind the eyes and red eyes                                           | Same                                                                                               | Loses distinctions relevant to triage                   |
| Prevention script includes "bathe daily"                                                                                                    | `supabase/functions/_shared/web-voice-script.ts`                                                   | See PREVENTION_GUIDANCE section 6                       |
| Advice relies on the language model for most rules; only part of the category is computed in code                                           | Relay                                                                                              | Move category computation to a reviewed rules engine    |
| Closing advice is sometimes spoken twice in the demo (observed in live tests this session)                                                  | Relay / end_call handling                                                                          | Not a clinical issue, but undermines trust              |
| Tamil phrasing not reviewed by native speakers or clinicians                                                                                | Script and this package                                                                            | Needed before any public use                            |

## E. Speech-recognition risks

- Tamil words for symptoms vary by district and are often mixed with English; speech-to-text may mis-hear "மூச்சு" (breath) or numbers of days. **An uncertain RED sign should be treated as RED** (schema rule), and one read-back question is allowed.
- Duration phrases ("ரெண்டு மூணு நாளா" = two or three days) should be stored as the upper bound with `uncertain` provenance, for safety.

## F. Governance

- Each rule needs: an owner, the approving clinician's name and registration number, approval date, protocol version, and review date.
- Changes to RED rules need two clinician approvals.
- Calls flagged RED or ORANGE should be sampled for human review to measure missed and false escalations.
- DPDP Act 2023: health data is sensitive; store only what the protocol needs, and keep the memory per call (no cross-call profiles). See `docs/PRIVACY.md`.
