# Medical symptom taxonomy

**Status: draft for clinician review. Not for deployment.** Source IDs refer to [MEDICAL_SOURCE_REGISTER.md](MEDICAL_SOURCE_REGISTER.md).

## How to read this

- **ID** is a stable code for storage (`SYM-...`). NALAM's current tool uses 11 keys; the mapping is at the end.
- **How people say it** gives everyday Tamil phrases a caller might use. They are **unreviewed** and need checking by native speakers from different districts before use in speech recognition or prompts.
- **On its own** is the urgency the symptom carries even with nothing else reported:
  - `RED` means a potential emergency.
  - `ORANGE` means prompt medical assessment.
  - `CONTEXT` means it depends on duration, who is affected and what else is present.
- **Capture** lists the details worth recording, only if the caller offers them or one short question gets them.
- A symptom is never evidence of a specific disease. The taxonomy records what the caller _reported_.

## A. General

| ID                       | Symptom                             | How people say it (Tamil, unreviewed)                 | Capture                                                                                  | On its own     | Sources            |
| ------------------------ | ----------------------------------- | ----------------------------------------------------- | ---------------------------------------------------------------------------------------- | -------------- | ------------------ |
| SYM-GEN-FEVER            | Fever                               | காய்ச்சல், ஃபீவர், உடம்பு சுடுது, அனலா இருக்கு        | Who; onset day; days so far; continuous or comes and goes; measured temperature if known | CONTEXT        | S05, S06, S10, S25 |
| SYM-GEN-CHILLS           | Chills, shivering                   | குளிர் காய்ச்சல், நடுக்கம், குளிர்ந்து நடுங்குது      | With fever? Recurring pattern?                                                           | CONTEXT        | S06                |
| SYM-GEN-SWEATS           | Sweating after fever / night sweats | காய்ச்சல் விட்டதும் வியர்க்குது, ராத்திரி வியர்க்குது | Night sweats with cough or weight loss                                                   | CONTEXT        | S06, S16           |
| SYM-GEN-FATIGUE          | Fatigue, tiredness                  | சோர்வு, டயர்டா இருக்கு, ஒண்ணும் செய்ய முடியல          | Can they do daily activity?                                                              | CONTEXT        | S06, S16           |
| SYM-GEN-WEAKNESS-SEVERE  | Severe weakness, cannot get up      | எழுந்திருக்கவே முடியல, ரொம்ப தளர்ந்து போயிட்டாங்க     | With fever; cold hands/feet                                                              | RED with fever | S05, S06           |
| SYM-GEN-BODYPAIN         | Body and muscle pain                | உடம்பு வலி, கை கால் வலி, உடம்பெல்லாம் குத்துது        | With fever                                                                               | CONTEXT        | S05, S15, S17      |
| SYM-GEN-HEADACHE         | Headache                            | தலைவலி                                                | Severity (caller's words); with fever; with neck stiffness                               | CONTEXT        | S05, S06, S19      |
| SYM-GEN-APPETITE         | Loss of appetite                    | பசி இல்ல, சாப்பிட பிடிக்கல                            | Duration                                                                                 | CONTEXT        | S12, S13           |
| SYM-GEN-WEIGHTLOSS       | Unintended weight loss              | எடை குறைஞ்சிருச்சு, மெலிஞ்சுட்டாங்க                   | Over weeks; with cough/fever                                                             | ORANGE         | S16, S23           |
| SYM-GEN-COLD-EXTREMITIES | Cold, pale hands and feet           | கை கால் சில்லுனு இருக்கு, உடம்பு வெளுத்துப் போச்சு    | With fever or diarrhoea                                                                  | RED            | S05, S19           |
| SYM-GEN-THIRST           | Extreme thirst                      | ரொம்ப தாகமா இருக்கு                                   | With vomiting/diarrhoea/fever                                                            | CONTEXT        | S05, S18           |

## B. Respiratory

| ID                        | Symptom                 | How people say it                                    | Capture                             | On its own                                                                     | Sources              |
| ------------------------- | ----------------------- | ---------------------------------------------------- | ----------------------------------- | ------------------------------------------------------------------------------ | -------------------- |
| SYM-RESP-COUGH            | Cough                   | இருமல்                                               | Duration in days/weeks; with fever  | CONTEXT; ORANGE if more than 2 weeks                                           | S16, S23, S25        |
| SYM-RESP-COUGH-DRY        | Dry cough               | வறட்டு இருமல்                                        | Duration                            | CONTEXT                                                                        | S15                  |
| SYM-RESP-COUGH-PRODUCTIVE | Cough with phlegm       | சளியோட இருமல், கோழை வருது                            | Duration; colour not needed         | CONTEXT                                                                        | S16                  |
| SYM-RESP-HAEMOPTYSIS      | Coughing blood          | இருமும்போது ரத்தம் வருது                             | —                                   | ORANGE (RED if large amount or with breathlessness) `[source pending for RED]` | S16                  |
| SYM-RESP-BREATHLESS       | Difficulty breathing    | மூச்சு விட கஷ்டம், மூச்சு வாங்குது, மூச்சு இரைக்குது | At rest or on effort; getting worse | RED                                                                            | S05, S06, NALAM rule |
| SYM-RESP-FASTBREATH       | Fast breathing          | வேகமா மூச்சு விடுறாங்க                               | Child or adult                      | RED with fever                                                                 | S05, S19             |
| SYM-RESP-CHEST            | Chest pain or tightness | நெஞ்சு வலி, நெஞ்சு அடைக்குது                         | With breathlessness, sweating       | RED with breathlessness `[source pending]`                                     | —                    |
| SYM-RESP-THROAT           | Sore throat             | தொண்டை வலி, தொண்டை கரகரப்பு                          | —                                   | CONTEXT                                                                        | S15                  |
| SYM-RESP-RUNNYNOSE        | Runny nose              | மூக்கு ஒழுகுது, சளி பிடிச்சிருக்கு                   | —                                   | CONTEXT                                                                        | S14, S15             |
| SYM-RESP-CONGESTION       | Blocked nose            | மூக்கடைப்பு                                          | —                                   | CONTEXT                                                                        | —                    |

Note: in Tamil, **சளி** can mean a cold, a runny nose or phlegm. Ask one short clarifying question instead of guessing.

## C. Gastrointestinal

| ID                          | Symptom                                    | How people say it                                                       | Capture                              | On its own                          | Sources       |
| --------------------------- | ------------------------------------------ | ----------------------------------------------------------------------- | ------------------------------------ | ----------------------------------- | ------------- |
| SYM-GI-DIARRHOEA            | Diarrhoea (3+ loose stools a day)          | பேதி, வயித்தால போகுது, லூஸ் மோஷன்                                       | Times per day; days; watery or not   | CONTEXT                             | S18           |
| SYM-GI-WATERY-PROFUSE       | Large-volume watery diarrhoea              | தண்ணி மாதிரி நிறைய போகுது                                               | With vomiting; signs of dehydration  | ORANGE (RED with dehydration signs) | S11, S18      |
| SYM-GI-DYSENTERY            | Blood or mucus in stool                    | மலத்துல ரத்தம், சீதபேதி                                                 | Who; with fever                      | ORANGE                              | S18           |
| SYM-GI-PERSISTENT-DIARRHOEA | Diarrhoea lasting many days                | பல நாளா பேதி நிக்கல                                                     | Days                                 | ORANGE                              | S18           |
| SYM-GI-VOMIT                | Vomiting                                   | வாந்தி                                                                  | Times; keeps fluids down?            | CONTEXT                             | S05, S22      |
| SYM-GI-VOMIT-PERSISTENT     | Repeated vomiting, cannot keep fluids down | எது குடுத்தாலும் வாந்தி, தண்ணி கூட நிக்கல                               | —                                    | RED                                 | S04, S05, S22 |
| SYM-GI-BLOOD-VOMIT          | Blood in vomit                             | வாந்தியில ரத்தம்                                                        | —                                    | RED                                 | S05           |
| SYM-GI-NAUSEA               | Nausea                                     | குமட்டல், வாந்தி வர்ற மாதிரி இருக்கு                                    | —                                    | CONTEXT                             | S05           |
| SYM-GI-ABDPAIN              | Abdominal pain                             | வயிறு வலி                                                               | Caller's severity; where; with fever | CONTEXT                             | S10           |
| SYM-GI-ABDPAIN-SEVERE       | Severe or persistent abdominal pain        | வயிறு ரொம்ப வலிக்குது, தாங்க முடியல                                     | With fever                           | RED with fever                      | S04, S05      |
| SYM-GI-DEHYDRATION          | Signs of dehydration                       | வாய் வறண்டு போச்சு, யூரின் ரொம்ப குறைவா போகுது, கண் குழி விழுந்திருக்கு | Drinks poorly? Drowsy?               | ORANGE; RED if severe (see triage)  | S18, S20      |

## D. Fever patterns (vector-borne and infectious indicators)

These are patterns that **warrant questions about warning signs**. None of them identifies a disease.

| ID                          | Pattern                                          | Why it matters                                                                                 | Sources            |
| --------------------------- | ------------------------------------------------ | ---------------------------------------------------------------------------------------------- | ------------------ |
| PAT-FEVER-HEADACHE-BODYPAIN | Fever with headache and body pain                | Overlaps dengue, chikungunya, malaria, influenza, typhoid and others                           | S05, S06, S15, S17 |
| PAT-FEVER-RETROORBITAL      | Fever with pain behind the eyes                  | Listed among dengue symptoms; not specific                                                     | S05                |
| PAT-FEVER-JOINTPAIN         | Fever with severe joint pain or swelling         | Typical of chikungunya; also dengue                                                            | S17, S05           |
| PAT-FEVER-RASH              | Fever with rash                                  | Dengue, chikungunya, measles, typhoid (some), meningococcal disease (non-blanching)            | S05, S14, S17, S19 |
| PAT-FEVER-BLEEDING          | Fever with bleeding (gums, nose, stool, vomit)   | Dengue severe sign; severe malaria                                                             | S04, S05, S06      |
| PAT-FEVER-CHILLS-SWEATS     | Fever with chills and sweating                   | Malaria symptoms include fever, headache, chills                                               | S06                |
| PAT-FEVER-ABDOMINAL         | Fever with abdominal pain, vomiting or diarrhoea | Typhoid, dengue warning signs, gastroenteritis                                                 | S04, S10, S18      |
| PAT-FEVER-PROLONGED         | Fever lasting many days                          | Typhoid ("prolonged high fever"); TB (fever over weeks); NALAM's 2-day rule `[source pending]` | S10, S16, S24      |
| PAT-FEVER-JAUNDICE          | Fever with yellow eyes or dark urine             | Hepatitis A/E, severe malaria, leptospirosis `[verify S21]`                                    | S06, S12, S13      |

## E. Neurological

| ID                        | Symptom                                                  | How people say it                              | On its own                                                        | Sources       |
| ------------------------- | -------------------------------------------------------- | ---------------------------------------------- | ----------------------------------------------------------------- | ------------- |
| SYM-NEURO-CONFUSION       | Confusion, altered behaviour                             | குழப்பமா பேசுறாங்க, தெளிவில்லாம இருக்காங்க     | RED                                                               | S05, S06, S19 |
| SYM-NEURO-SEIZURE         | Seizure, fits                                            | வலிப்பு, ஃபிட்ஸ் வந்துச்சு                     | RED                                                               | S06, S19, S22 |
| SYM-NEURO-UNCONSCIOUS     | Unconscious or cannot be woken                           | மயங்கிட்டாங்க, எழுப்பினாலும் எழுந்துக்கல       | RED                                                               | S06, S22      |
| SYM-NEURO-DROWSY          | Unusual sleepiness, lethargy                             | ரொம்ப தூக்கமா இருக்காங்க, சோர்ந்து கிடக்காங்க  | RED in children (IMNCI); RED with fever in adults                 | S04, S22      |
| SYM-NEURO-NECKSTIFF       | Neck stiffness                                           | கழுத்து விறைப்பா இருக்கு, கழுத்த வளைக்க முடியல | RED with fever                                                    | S19           |
| SYM-NEURO-HEADACHE-SEVERE | Severe headache                                          | தலை வெடிக்கிற மாதிரி வலி                       | ORANGE; RED with neck stiffness, confusion or vomiting `[verify]` | S19           |
| SYM-NEURO-DIZZY           | Dizziness, faintness                                     | தலை சுத்துது, மயக்கமா வருது                    | CONTEXT (with diarrhoea/vomiting suggests dehydration)            | S18           |
| SYM-NEURO-WEAKNESS-LIMB   | Sudden weakness or floppiness of a limb (child under 15) | கை கால் திடீர்னு தளர்ந்து போச்சு               | RED; also notifiable (AFP)                                        | S25           |

## F. Skin

| ID                      | Symptom                                            | How people say it                           | On its own                              | Sources       |
| ----------------------- | -------------------------------------------------- | ------------------------------------------- | --------------------------------------- | ------------- |
| SYM-SKIN-RASH           | Rash, red spots                                    | தடிப்பு, சிவப்பு புள்ளிகள்                  | CONTEXT                                 | S05, S14, S17 |
| SYM-SKIN-RASH-NONBLANCH | Rash that does not fade when pressed, purple spots | அழுத்தினாலும் மறையாத ஊதா புள்ளிகள்          | RED with fever                          | S19           |
| SYM-SKIN-BRUISE         | Unusual bruising                                   | காரணமில்லாம ஊதா நிறத் திட்டு                | ORANGE; RED with fever `[verify]`       | S05           |
| SYM-SKIN-ITCH           | Itching                                            | அரிப்பு                                     | CONTEXT                                 | S13           |
| SYM-SKIN-BLISTERS       | Fluid-filled blisters                              | கொப்புளம், அம்மை போட்டிருக்கு               | CONTEXT (chickenpox) `[source pending]` | —             |
| SYM-SKIN-INFECTION      | Painful red swollen skin, pus                      | சீழ் பிடிச்சிருக்கு, சிவந்து வீங்கியிருக்கு | ORANGE `[source pending]`               | —             |

## G. Other public-health symptoms

| ID                | Symptom                               | How people say it                 | On its own                                                         | Sources       |
| ----------------- | ------------------------------------- | --------------------------------- | ------------------------------------------------------------------ | ------------- |
| SYM-OTH-JAUNDICE  | Yellow eyes or skin                   | மஞ்சள் காமாலை, கண் மஞ்சளா இருக்கு | ORANGE                                                             | S12, S13, S25 |
| SYM-OTH-DARKURINE | Dark or bloody urine                  | யூரின் கருப்பா / ரத்தமா போகுது    | ORANGE; RED with fever (severe malaria lists dark or bloody urine) | S06, S12      |
| SYM-OTH-LOWURINE  | Very little urine                     | யூரின் ரொம்ப குறைவா போகுது        | ORANGE; RED with fever or diarrhoea `[verify S21]`                 | S04           |
| SYM-OTH-URINARY   | Burning or frequent urination         | யூரின் போகும்போது எரிச்சல்        | CONTEXT `[source pending]`                                         | —             |
| SYM-OTH-REDEYE    | Red, watery or sticky eyes            | கண் சிவப்பு, மெட்ராஸ் ஐ           | CONTEXT (measles if with fever, cough and rash)                    | S14           |
| SYM-OTH-SWELLING  | Swelling (face, legs, joints)         | வீக்கம்                           | CONTEXT `[source pending]`                                         | S17           |
| SYM-OTH-BLEEDING  | Bleeding from gums, nose or elsewhere | ஈறுல ரத்தம், மூக்குல ரத்தம்       | RED with fever                                                     | S04, S05, S06 |

## H. Additional categories recommended

| Category                         | Examples                                                                                  | Why                                                                      | Status                                                                  |
| -------------------------------- | ----------------------------------------------------------------------------------------- | ------------------------------------------------------------------------ | ----------------------------------------------------------------------- |
| Infants and young children       | Not able to drink or breastfeed; vomits everything; convulsions; lethargic or unconscious | IMNCI general danger signs (child 2 months–5 years) need urgent referral | S22 (read in part)                                                      |
| Young infants (under 2–3 months) | Any fever, poor feeding                                                                   | NALAM rule; IMNCI young-infant chart expected to cover it                | `[source pending]`                                                      |
| Pregnancy                        | Fever, bleeding, severe headache, convulsions, reduced fetal movement                     | NALAM rule; hepatitis E and measles carry specific pregnancy risks       | S13, S14; danger signs `[source pending]`                               |
| Animal bites and scratches       | Dog, cat or monkey bite                                                                   | Rabies risk; same-day care                                               | `[source pending]`                                                      |
| Heat illness                     | Confusion or collapse in heat, hot dry skin                                               | Seasonal in Tamil Nadu                                                   | `[source pending]`                                                      |
| Snakebite                        | —                                                                                         | Rural Tamil Nadu                                                         | Out of scope; immediate 108 `[source pending]`                          |
| Mental distress                  | Expressions of hopelessness or self-harm                                                  | A survey call may surface it                                             | Out of scope; needs a clinician-approved protocol and verified helpline |

## Mapping to NALAM's current symptom keys

The live `log_symptoms` tool accepts 11 keys. They are too coarse for the matrix in this package; a richer list should replace them only after review.

| Current key        | Taxonomy IDs                                               | Information lost today                          |
| ------------------ | ---------------------------------------------------------- | ----------------------------------------------- |
| fever              | SYM-GEN-FEVER                                              | Pattern, measured temperature                   |
| cough              | SYM-RESP-COUGH (+ DRY/PRODUCTIVE)                          | Duration in weeks, blood                        |
| breathlessness     | SYM-RESP-BREATHLESS, SYM-RESP-FASTBREATH                   | At rest vs effort                               |
| rash               | SYM-SKIN-RASH, SYM-SKIN-RASH-NONBLANCH                     | Non-blanching rash (emergency)                  |
| joint_pain         | SYM-GEN-BODYPAIN, PAT-FEVER-JOINTPAIN                      | Body pain vs joint pain are merged              |
| headache           | SYM-GEN-HEADACHE, SYM-NEURO-HEADACHE-SEVERE                | Severity                                        |
| eye_pain           | PAT-FEVER-RETROORBITAL, SYM-OTH-REDEYE                     | Pain behind eyes vs red eyes are merged         |
| vomiting           | SYM-GI-VOMIT, SYM-GI-VOMIT-PERSISTENT                      | Cannot keep fluids down (emergency)             |
| loose_stools       | SYM-GI-DIARRHOEA, SYM-GI-DYSENTERY, SYM-GI-WATERY-PROFUSE  | Blood in stool                                  |
| bleeding           | SYM-OTH-BLEEDING, SYM-GI-BLOOD-VOMIT, SYM-RESP-HAEMOPTYSIS | Site                                            |
| unusual_sleepiness | SYM-NEURO-DROWSY                                           | Confusion, seizure, unconsciousness are missing |

Missing entirely today: chest pain, confusion, seizure, neck stiffness, jaundice, dark/low urine, abdominal pain, dehydration, cold extremities, weight loss, pregnancy and infant status.

Machine-readable copy: [datasets/symptoms.csv](datasets/symptoms.csv).
