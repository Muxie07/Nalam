# Clinical triage protocol (draft)

**Status: draft for clinician review. No rule here may be deployed until a qualified Indian clinician has approved it, with the approval recorded (name, registration, date, protocol version).**

NALAM is a survey and escalation tool. It does not diagnose. It sorts what a caller reports into one of four categories and gives the approved response for that category.

## 1. Core rules

1. **One red flag is enough.** Any single RED sign makes the household RED, whatever else was reported. This is supported by WHO and CDC wording that people with dengue warning signs or severe malaria symptoms should seek care immediately (S04, S05, S06), meningitis is a medical emergency (S19), and any IMNCI general danger sign in a child needs urgent referral (S22).
2. **No symptom counts.** The number of symptoms never sets the category. A category comes from specific signs, duration, who is affected, and approved combinations.
3. **Highest category wins.** The household category is the highest category of any member. It never goes down later in the call.
4. **Facts already given are used.** If the caller has said the duration, NALAM gives the advice for that duration. It never says "if it lasts more than N days" when it already knows (see section 6).
5. **Stop asking when the category is RED.** No further survey questions. Give the emergency instruction.
6. **Unknown is not normal.** A sign that was not asked about is recorded as `not_collected`, never as absent.

## 2. Categories

### GREEN: no reported health concern

| Item      | Content                                                                                                                                                         |
| --------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Trigger   | Caller reports no illness; one confirmation question ("so nobody has fever, cold, cough or anything?") is answered no                                           |
| Questions | None further                                                                                                                                                    |
| Response  | Thank them; optional short general prevention (see [PREVENTION_GUIDANCE.md](PREVENTION_GUIDANCE.md)); if a verified area advisory exists, its prevention points |
| Evidence  | Programme design choice, not clinical guidance                                                                                                                  |
| Approval  | Programme lead                                                                                                                                                  |

### YELLOW: mild symptoms

| Item      | Content                                                                                                                                                                                                                                               |
| --------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Trigger   | Symptoms reported, none ORANGE or RED, and duration known to be short                                                                                                                                                                                 |
| Examples  | Fever for 1 day with no warning sign; runny nose and sore throat; mild cough under 2 weeks                                                                                                                                                            |
| Questions | At most: how many days; then one warning-sign question that covers breathing difficulty, repeated vomiting, bleeding, drowsiness or confusion. Children: able to drink? Pregnancy if a woman of reproductive age is affected (asked gently, optional) |
| Response  | Rest and fluids; explain _specifically_ which changes mean seeing a doctor (the warning signs) and the duration limit **as a future condition**, because the duration is not yet reached                                                              |
| Evidence  | Warning signs: S04, S05, S06, S18, S22. Duration limit: **not sourced**; NALAM currently uses "more than 2 days" from its original specification                                                                                                      |
| Approval  | Clinician must set the duration limit and wording                                                                                                                                                                                                     |

### ORANGE: prompt medical assessment (same day or as soon as possible)

| Item                     | Content                                                                                                                                                                                                                     |
| ------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Triggers (sourced)       | Blood in stool (S18); persistent diarrhoea (S18); signs of some dehydration (S18); cough more than 2 weeks (S23, S24); jaundice (S12, S13, S25); weight loss with cough or fever (S16, S23)                                 |
| Triggers (need approval) | Fever lasting beyond the approved limit (NALAM spec: more than 2 days); fever with vomiting or diarrhoea; fever with rash; fever with severe joint pain; infant fever (proposed RED, see below); pregnancy with any symptom |
| Questions                | Only those that could raise the category to RED: the warning-sign question. No further detail-gathering                                                                                                                     |
| Response                 | Clear, direct advice to see a doctor today at the nearest PHC or hospital, with the reason stated ("because it has already been three days"). If a verified facility lookup returns a result, give it                       |
| Evidence                 | As listed; S18 says "consult a health professional", it does not specify "same day". The time frame is a clinical decision                                                                                                  |
| Approval                 | Clinician must approve each trigger and the time frame wording                                                                                                                                                              |

### RED: potential emergency

| Item                                | Content                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| ----------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Triggers (sourced)                  | Difficulty breathing or fast breathing with fever (S05, S06); confusion, drowsiness that is hard to rouse, unconsciousness (S05, S06, S19, S22); seizures (S06, S19, S22); bleeding from gums, nose, in vomit or stool with fever (S04, S05, S06); severe abdominal pain with fever (S04, S05); persistent vomiting or cannot keep fluids down (S04, S05, S22); severe dehydration (S18); pale cold skin with fever (S05); dark or bloody urine with fever (S06); fever with neck stiffness or non-blanching rash (S19); child not able to drink or breastfeed (S22); sudden limb weakness in a child (S25) |
| Triggers (NALAM rules, need source) | Infant under 3 months with fever; pregnant woman with fever; chest pain with breathlessness; cannot drink fluids (adult)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| Questions                           | **None.** Stop the survey                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| Response                            | Brief empathy, then: go to the nearest hospital now or call 108 for an ambulance. Mention 104 only for non-emergency guidance. Record `flag_urgent` with the caller's words. In the browser demo, say plainly that nobody has been notified                                                                                                                                                                                                                                                                                                                                                                 |
| Evidence                            | As listed                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| Approval                            | Clinician approval of the list and the exact spoken wording; operations approval of the follow-up process (who calls back, how fast)                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |

## 3. Evaluation order during a call

1. After every answer, check for RED signs in what was just said, for every household member mentioned. If found, stop and respond.
2. When the "anyone unwell?" question is answered no, confirm once, then GREEN.
3. For each affected member: duration (unless already said), then the single warning-sign question (unless already answered).
4. Apply ORANGE triggers to the facts collected.
5. Otherwise YELLOW.
6. Save the structured record (see [STRUCTURED_SYMPTOM_MEMORY_SCHEMA.json](STRUCTURED_SYMPTOM_MEMORY_SCHEMA.json)) before giving advice, so data survives a dropped call.
7. Give the response for the household category, naming the member and the reason.

## 4. Vulnerable groups

| Group                             | Proposed handling                                                           | Basis                                                                       |
| --------------------------------- | --------------------------------------------------------------------------- | --------------------------------------------------------------------------- |
| Infant under 3 months             | Any fever: RED                                                              | NALAM rule; IMNCI young-infant chart expected to support `[source pending]` |
| Child 2 months–5 years            | IMNCI general danger signs: RED                                             | S22                                                                         |
| Pregnant woman                    | Fever: RED (NALAM rule). Jaundice: at least ORANGE, clinician to decide RED | S13 (hepatitis E risk); danger signs `[source pending]`                     |
| Age over 65, chronic illness      | Lower threshold: ORANGE for fever with any additional symptom               | CDC Group B1 (S04); threshold is a clinical decision                        |
| Living alone, poor access to care | Consider ORANGE                                                             | S04 (social risk)                                                           |

## 5. When NALAM must not continue the survey

- Any RED trigger.
- The caller is distressed (death in family, serious illness): empathy first; offer to end the call.
- The caller asks for a diagnosis or medicine: say NALAM cannot give that and direct them to a doctor or 104.

## 6. The duration bug in the current demo, and the fix

The caller said "my brother has had fever for three days". The agent later said "if anyone has fever for more than two days, see a doctor". The cause: the advice was a fixed conditional sentence, not computed from the recorded duration.

Required behaviour:

- Duration is a stored fact per member (`fever_days: 3`, `source: explicit`).
- The advice step reads it. If the limit is already exceeded: "It has already been three days, so please take him to a doctor today."
- The conditional form is used only when the duration is known and below the limit, or unknown (then the agent asks for it first).

## 7. Mapping to the current NALAM demo code (review findings)

The uncommitted browser-demo code from this session (`supabase/functions/_shared/web-voice-triage.ts`) implements levels `green`, `follow_up`, `see_doctor_today`, `urgent`. Compared with this protocol:

| Code rule                                                                                                | Status                                                                               |
| -------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------ |
| `red_flag` or breathlessness or bleeding: urgent                                                         | Consistent with RED                                                                  |
| Fever for **more than 2** days: see doctor today                                                         | Matches the specification (fixed 2026-11-27); limit still needs a clinician decision |
| Fever with loose stools or vomiting: see doctor today                                                    | Not sourced as stated; needs approval                                                |
| ~~Fever with 2 or more other symptoms~~                                                                  | Removed 2026-11-27 (was a symptom-count threshold)                                   |
| Any affected member: follow_up                                                                           | Matches YELLOW                                                                       |
| Missing: confusion, seizure, neck stiffness, dehydration, infant/pregnancy, cough over 2 weeks, jaundice | Not representable with today's 11 symptom keys                                       |
