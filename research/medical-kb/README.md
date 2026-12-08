# NALAM symptom intelligence: research package

**Draft, 27 Nov 2026. For review by qualified Indian clinicians. Not approved for use with the public.**

Research and data design only. No NALAM code, Deepgram, Supabase or Twilio configuration was changed to produce it.

## Contents

| #   | File                                                                           | What it is                                                                                         |
| --- | ------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------- |
| 1   | [MEDICAL_SYMPTOM_TAXONOMY.md](MEDICAL_SYMPTOM_TAXONOMY.md)                     | Symptoms by category, everyday Tamil phrasing, standalone urgency, mapping to NALAM's current keys |
| 2   | [INDIA_DISEASE_KNOWLEDGE_BASE.md](INDIA_DISEASE_KNOWLEDGE_BASE.md)             | Disease profiles (background for clinicians, never for diagnosing callers)                         |
| 3   | [SYMPTOM_COMBINATION_MATRIX.md](SYMPTOM_COMBINATION_MATRIX.md)                 | Scenarios A–D and 30 combination rules                                                             |
| 4   | [CLINICAL_TRIAGE_PROTOCOL.md](CLINICAL_TRIAGE_PROTOCOL.md)                     | GREEN / YELLOW / ORANGE / RED, evaluation order, vulnerable groups                                 |
| 5   | [STRUCTURED_SYMPTOM_MEMORY_SCHEMA.json](STRUCTURED_SYMPTOM_MEMORY_SCHEMA.json) | Per-call memory with provenance on every fact, plus a worked example                               |
| 6   | [PUBLIC_HEALTH_ADVISORY_SCHEMA.json](PUBLIC_HEALTH_ADVISORY_SCHEMA.json)       | Verified area advisories                                                                           |
| 7   | [PREVENTION_GUIDANCE.md](PREVENTION_GUIDANCE.md)                               | Sourced prevention lines and lines to avoid                                                        |
| 8   | [NALAM_CONVERSATIONAL_EXAMPLES.md](NALAM_CONVERSATIONAL_EXAMPLES.md)           | English and Tamil sample conversations                                                             |
| 9   | [MEDICAL_SOURCE_REGISTER.md](MEDICAL_SOURCE_REGISTER.md)                       | Every source, with verification status                                                             |
| 10  | [CLINICAL_VALIDATION_GAPS.md](CLINICAL_VALIDATION_GAPS.md)                     | What is unverified and what clinicians must decide                                                 |
| —   | [datasets/](datasets/)                                                         | `symptoms.csv`, `combinations.csv`, `sources.csv`                                                  |

## How much is verified

- **Read and checked:** 14 WHO and CDC pages (dengue, malaria, typhoid, cholera, hepatitis A and E, measles, influenza, TB, chikungunya, diarrhoeal disease, meningitis; CDC dengue clinical care). IMNCI general danger signs, NTEP presumptive TB and IDSP syndromes were read only in part.
- **Located but not read:** the Indian national dengue, chikungunya and malaria documents (NCVBDC 2023–2025) and the WHO 2025 arboviral guideline. These should take precedence once read.
- **Not found:** leptospirosis (NCDC), pregnancy and young-infant danger signs, adult chest pain, COVID-19/influenza warning signs, heat illness, animal bites, scrub typhus.

Statements are marked `[verify]` or `[source pending]` wherever they depend on the last two groups.

## Final research report

### 1. What NALAM must collect

Per affected household member: relation; whether an infant (under 3 months) or a child under 5; pregnancy (if relevant and consented); each symptom with the caller's own words; **duration in days**; whether it is getting worse; and the answer to one combined warning-sign question. Per household: size, district (as stated), consent, and relevant exposures (flood water, animal bite). Each fact is tagged explicit, confirmed, uncertain, inferred or not collected.

### 2. Combinations that warrant further questions

Fever with headache and body pain; fever with rash, pain behind the eyes, severe joint pain, or chills and sweating; fever with vomiting or diarrhoea; fever with jaundice or dark urine; diarrhoea in children or with possible dehydration; cough of unknown duration. In each case the further questions are limited to duration and warning signs. See matrix rows C01–C08, C12, C29, C30.

### 3. Signs that require immediate escalation (RED)

Difficulty or fast breathing; confusion, unusual drowsiness, unconsciousness or seizures; bleeding (gums, nose, vomit) with fever; severe abdominal pain or persistent vomiting with fever; severe dehydration; pale cold skin or severe weakness with fever; dark or bloody urine with fever; fever with neck stiffness or a non-blanching rash; in a child, not able to drink, vomiting everything, convulsions, lethargy; sudden limb weakness in a child. Sourced to WHO, CDC and IMNCI. NALAM's own additional RED rules (infant under 3 months with fever, pregnancy with fever, chest pain) still need a source.

### 4. What goes into structured memory

The schema in file 5: members, symptom records, exposures, assessments with the triggering facts and protocol rule IDs, the household category (never lowered), advisories spoken, and open questions. Nothing is merged across calls.

### 5. How the AI should use memory

- Before every question, check `open_questions` and skip anything already known.
- After every answer, re-run the RED check for all members.
- Compute the category in code from stored facts, not in the language model, then give the language model the category, member and spoken reason to phrase.
- Advice must cite the stored fact ("since it has been three days").
- Name a disease only from a verified, current advisory for the exact area.

### 6. Ready for clinician review now

`datasets/symptoms.csv`, `datasets/combinations.csv`, the triage protocol, the memory and advisory schemas, and the conversational examples. All are drafts with sources attached row by row.

### 7. Decisions that need expert approval

The fever-duration limit; ORANGE time frame wording; fever with blood in stool (ORANGE vs RED); pregnancy and infant rules; thresholds for older adults; the exact spoken RED instruction; whether to mention blood tests; and all Tamil wording. Full list: [CLINICAL_VALIDATION_GAPS.md](CLINICAL_VALIDATION_GAPS.md) section C.

### 8. How this should eventually integrate into NALAM

1. Clinicians review and approve; record approvals and a protocol version.
2. Replace the 11 symptom keys in the `log_symptoms` tool with taxonomy IDs and the per-fact provenance from the memory schema.
3. Implement the combination matrix as a versioned rules table (PostgreSQL), evaluated by a small tested rules engine in the relay, so the category never depends on the language model alone. Remove the current symptom-count rule.
4. Extend the existing `advisories` table with the verification, authority and validity fields, and speak only verified rows.
5. Give the language model the computed category and reason to phrase in everyday Tamil, with the approved fixed sentence for RED.
6. Test every matrix row as a scripted conversation in both directions (escalates when it should; does not when it shouldn't), plus native-speaker review of recognition of Tamil symptom words.
7. Monitor ORANGE and RED calls with human review.
