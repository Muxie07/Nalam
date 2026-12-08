# India disease knowledge base

**Status: draft for clinician review. Not for deployment.**

**Purpose.** This is background for clinicians writing NALAM's rules and for advisory text. **NALAM must never tell a caller they have, or may have, any of these diseases.** Disease names reach a caller only through a verified area advisory (see [PUBLIC_HEALTH_ADVISORY_SCHEMA.json](PUBLIC_HEALTH_ADVISORY_SCHEMA.json)).

**Markers**

- `[verify]`: the Indian national guideline exists (see the register) but its text was not extracted here.
- `[source pending]`: general clinical knowledge, not checked against an authoritative source in this research. Treat it as a hypothesis for the reviewing doctor.
- Treatment and medicines are deliberately omitted: NALAM does not give them.

## Shared limitation (applies to every profile)

Dengue, chikungunya, malaria, influenza, COVID-19, typhoid, leptospirosis and scrub typhus all commonly start as fever with headache and body pain. WHO notes that the symptoms of the Aedes-borne diseases overlap with each other and with other febrile illnesses (S01 announcement). Only laboratory tests and clinical examination separate them. A symptom count is never a diagnosis.

---

## 1. Dengue

| Field                     | Content                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| ------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Classification            | Viral, vector-borne (arbovirus)                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| Cause                     | Dengue virus, 4 serotypes                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| Transmission              | Bite of infected female _Aedes_ mosquitoes, mainly _Ae. aegypti_ (S05). Day-biting; breeds in stored clean water `[source pending for breeding detail]`                                                                                                                                                                                                                                                                                                                 |
| Incubation                | Symptoms usually begin 4–10 days after infection and last 2–7 days (S05)                                                                                                                                                                                                                                                                                                                                                                                                |
| Common symptoms           | High fever, severe headache, pain behind the eyes, muscle and joint pain, nausea, vomiting, swollen glands, rash (S05)                                                                                                                                                                                                                                                                                                                                                  |
| Less common               | Many infections are mild or without symptoms `[verify S02]`                                                                                                                                                                                                                                                                                                                                                                                                             |
| Warning signs             | Severe abdominal pain; persistent vomiting; rapid breathing; bleeding gums or nose; blood in vomit or stool; fatigue, restlessness; being very thirsty; pale, cold skin; feeling weak. WHO says people with these should **seek care immediately** (S05). CDC adds fluid accumulation, mucosal bleeding, altered mental status, liver enlargement and rising haematocrit (clinical findings) and says patients with warning signs should be managed as inpatients (S04) |
| Timing                    | Critical phase typically 3–8 days after fever onset, usually around the time fever goes down (S04). **A falling fever is not reassurance on its own.**                                                                                                                                                                                                                                                                                                                  |
| Combinations to note      | Fever plus any warning sign. Fever with rash or pain behind the eyes is consistent with dengue but not specific                                                                                                                                                                                                                                                                                                                                                         |
| Risk groups               | Pregnancy; age under 1 or over 65; diabetes, hypertension, asthma, chronic kidney or liver disease, obesity; living alone or poor access to care (CDC Group B1, S04)                                                                                                                                                                                                                                                                                                    |
| Complications             | Plasma leakage with shock, severe bleeding, organ involvement (severe dengue, S04)                                                                                                                                                                                                                                                                                                                                                                                      |
| Medical assessment        | Clinical assessment and blood tests. Warning signs need hospital care (S04, S05; national criteria `[verify S02]`)                                                                                                                                                                                                                                                                                                                                                      |
| Prevention                | Vector control and bite avoidance (S05). Remove or cover water containers; protective clothing; repellents `[verify S02]`                                                                                                                                                                                                                                                                                                                                               |
| Public-health precautions | Community source reduction; notifiable in India `[source pending]`                                                                                                                                                                                                                                                                                                                                                                                                      |
| References                | S01, S02, S04, S05                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| Limitations               | Shares symptoms with chikungunya, malaria, influenza, typhoid. WHO advises avoiding ibuprofen and aspirin in dengue (S05). NALAM must not repeat this as medical advice; it is relevant to the clinician-approved script only                                                                                                                                                                                                                                           |

## 2. Malaria

| Field                | Content                                                                                                                                                                                |
| -------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Classification       | Parasitic, vector-borne                                                                                                                                                                |
| Cause                | _Plasmodium_ species (in India mainly _P. falciparum_ and _P. vivax_) `[verify S07]`                                                                                                   |
| Transmission         | Bite of infected female _Anopheles_ mosquitoes; also blood transfusion and contaminated needles (S06)                                                                                  |
| Incubation           | Symptoms usually start within 10–15 days of the bite (S06)                                                                                                                             |
| Common symptoms      | Fever, headache, chills (S06)                                                                                                                                                          |
| Severe symptoms      | Extreme tiredness; impaired consciousness; multiple convulsions; difficulty breathing; dark or bloody urine; jaundice; abnormal bleeding. WHO: **get emergency care right away** (S06) |
| Combinations to note | Fever with chills and sweating; fever with jaundice or dark urine; fever with confusion                                                                                                |
| Risk groups          | Young children, pregnant women `[verify S07]`                                                                                                                                          |
| Medical assessment   | Blood test (rapid diagnostic test or microscopy) for any fever in an endemic area `[verify S07]`                                                                                       |
| Prevention           | Insecticide-treated nets, repellents, protective clothing, window screens (S06)                                                                                                        |
| References           | S06, S07, S08, S09                                                                                                                                                                     |
| Limitations          | Malaria cannot be told apart from other fevers without a blood test                                                                                                                    |

## 3. Chikungunya

| Field           | Content                                                                                                                                                        |
| --------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Classification  | Viral, vector-borne (arbovirus)                                                                                                                                |
| Transmission    | Infected _Aedes aegypti_ or _Ae. albopictus_ (S17)                                                                                                             |
| Incubation      | Typically 4–8 days, range 2–12 (S17)                                                                                                                           |
| Common symptoms | Abrupt fever, often with severe joint pain; also joint swelling, muscle pain, headache, nausea, fatigue, rash (S17)                                            |
| Severe features | Severe disease needs hospital care; newborns and older people with other conditions are at higher risk (S17). National atypical/severe criteria `[verify S03]` |
| Complications   | Joint pain can last months `[source pending]`                                                                                                                  |
| Prevention      | As for dengue: bite avoidance and vector control (S17)                                                                                                         |
| References      | S03, S17                                                                                                                                                       |
| Limitations     | Overlaps dengue closely; WHO advises avoiding NSAIDs until dengue is ruled out (S17)                                                                           |

## 4. Influenza (seasonal)

| Field           | Content                                                                                                                                             |
| --------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| Classification  | Viral, respiratory                                                                                                                                  |
| Transmission    | Droplets from coughs and sneezes; contaminated hands (S15)                                                                                          |
| Incubation      | About 2 days, range 1–4 (S15)                                                                                                                       |
| Common symptoms | Sudden fever, dry cough, headache, muscle and joint pain, severe malaise, sore throat, runny nose (S15)                                             |
| Warning signs   | WHO: can lead to pneumonia and sepsis; people with other medical issues or severe symptoms should seek care (S15). Specific list `[source pending]` |
| Risk groups     | Pregnant women, children 6 months–5 years, people over 65, people with chronic conditions, health workers (S15 vaccination groups)                  |
| Prevention      | Annual vaccination for risk groups (S15); covering coughs, handwashing `[source pending]`                                                           |
| References      | S15                                                                                                                                                 |

## 5. COVID-19

| Field                                | Content                                                                                          |
| ------------------------------------ | ------------------------------------------------------------------------------------------------ |
| Classification                       | Viral, respiratory (SARS-CoV-2)                                                                  |
| Symptoms, warning signs, risk groups | `[source pending]`. CDC pages returned 404 during this research; use MoHFW/ICMR current guidance |
| NALAM relevance                      | Breathing difficulty and chest pain are already RED regardless of cause                          |

## 6. Tuberculosis

| Field              | Content                                                                                                                                                                                    |
| ------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Classification     | Bacterial, airborne (_Mycobacterium tuberculosis_)                                                                                                                                         |
| Transmission       | Airborne when people with TB cough, sneeze or spit (S16)                                                                                                                                   |
| Symptoms           | Prolonged cough (sometimes with blood), chest pain, weakness, fatigue, weight loss, fever, night sweats (S16)                                                                              |
| NALAM trigger      | NTEP: cough of more than 2 weeks, with or without other symptoms, means presumptive pulmonary TB, to be tested (S23). Children: persistent fever, cough over 2 weeks, or weight loss (S24) |
| Urgency            | ORANGE (prompt testing), not an emergency unless breathless or coughing much blood                                                                                                         |
| Medical assessment | Sputum testing (smear or NAAT) at a government facility, free under NTEP (S23; free-service statement `[source pending]`)                                                                  |
| References         | S16, S23, S24                                                                                                                                                                              |

## 7. Typhoid (enteric fever)

| Field           | Content                                                                                                            |
| --------------- | ------------------------------------------------------------------------------------------------------------------ |
| Classification  | Bacterial, food- and waterborne (_Salmonella_ Typhi)                                                               |
| Transmission    | Usually contaminated food or water (S10)                                                                           |
| Incubation      | Not stated in S10 `[source pending]`                                                                               |
| Symptoms        | Prolonged high fever, fatigue, headache, nausea, abdominal pain, constipation or diarrhoea; some have a rash (S10) |
| Severe features | Serious complications or death in severe cases (S10); specific list `[source pending]`                             |
| Prevention      | Safe water and sanitation, food-handler hygiene, typhoid conjugate vaccine from 6 months (S10)                     |
| References      | S10                                                                                                                |
| Limitations     | Needs blood tests; prolonged fever has many causes                                                                 |

## 8. Leptospirosis

| Field                      | Content                                                                                                                                                                         |
| -------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Classification             | Bacterial, zoonotic                                                                                                                                                             |
| Transmission               | Contact with water or soil contaminated by animal urine (rats, cattle), especially after flooding `[verify S21]`                                                                |
| Symptoms and warning signs | `[verify S21]`. Typical clinical teaching: fever, severe muscle (calf) pain, red eyes; severe disease with jaundice, reduced urine, bleeding, breathlessness `[source pending]` |
| NALAM question             | Exposure: wading in flood water or working in fields/drains in recent weeks `[verify S21]`                                                                                      |
| References                 | S21 (URL failed), S26 (no content), S27                                                                                                                                         |

## 9. Acute diarrhoeal disease and gastroenteritis

| Field                             | Content                                                                                                                                                                   |
| --------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Definition                        | Three or more loose or liquid stools a day (S18)                                                                                                                          |
| Transmission                      | Contaminated food and water; person to person with poor hygiene (S18)                                                                                                     |
| Danger                            | Dehydration. Severe dehydration means at least two of: lethargy or unconsciousness, sunken eyes, unable to drink or drinks poorly, skin pinch goes back very slowly (S18) |
| When to see a health professional | Persistent diarrhoea, blood in stool, or signs of dehydration (S18)                                                                                                       |
| Prevention                        | Safe water, sanitation, handwashing with soap, exclusive breastfeeding to 6 months, rotavirus vaccine (S18)                                                               |
| References                        | S18, S20                                                                                                                                                                  |

## 10. Cholera

| Field                  | Content                                                                                                                                                                 |
| ---------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Cause and transmission | _Vibrio cholerae_ in contaminated food or water (S11)                                                                                                                   |
| Incubation             | 12 hours to 5 days (S11)                                                                                                                                                |
| Key symptom            | Severe acute watery diarrhoea that can be fatal within hours if untreated (S11)                                                                                         |
| NALAM pattern          | Sudden large-volume watery diarrhoea, especially several people in one household or street at once: ORANGE, RED with dehydration signs. Report clusters to the operator |
| Prevention             | Safe water, sanitation and hygiene; oral cholera vaccine (S11)                                                                                                          |
| References             | S11                                                                                                                                                                     |

## 11. Viral hepatitis A and E

| Field           | Content                                                                                                                                              |
| --------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| Transmission    | Faecal-oral via contaminated food or water (S12, S13)                                                                                                |
| Incubation      | Hepatitis A usually 14–28 days (S12); hepatitis E 2–10 weeks, average 5–6 (S13)                                                                      |
| Symptoms        | Fever, malaise, loss of appetite, nausea, abdominal discomfort, dark urine, jaundice (S12); hepatitis E also pale stools, itching (S13)              |
| High-risk group | **Pregnant women with hepatitis E**, especially in the second or third trimester, are at increased risk of liver failure, fetal loss and death (S13) |
| Severe          | Rare fulminant hepatitis (S12, S13); confusion or bleeding with jaundice `[source pending]`                                                          |
| Prevention      | Sanitation, safe water, hygiene; hepatitis A vaccine (S12)                                                                                           |
| References      | S12, S13                                                                                                                                             |

## 12. Measles

| Field         | Content                                                                                                                                  |
| ------------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| Transmission  | Airborne; infectious from 4 days before to 4 days after the rash (S14)                                                                   |
| Incubation    | Symptoms begin 7–14 days after exposure (S14)                                                                                            |
| Symptoms      | Fever, runny nose, cough, red watery eyes, small white spots inside the cheeks; rash 3–5 days after first symptoms (S14)                 |
| Complications | Blindness, encephalitis, severe diarrhoea with dehydration, ear infection, pneumonia; in pregnancy, miscarriage or premature birth (S14) |
| Prevention    | Two vaccine doses (S14)                                                                                                                  |
| References    | S14                                                                                                                                      |

## 13. Chickenpox

`[source pending]` for all fields. Viral (varicella-zoster), airborne; itchy blistering rash with fever. Higher risk in pregnancy, newborns and people with weak immunity. Source to obtain: WHO or MoHFW.

## 14. Meningitis (added: emergency to recognise)

| Field        | Content                                                                                                                            |
| ------------ | ---------------------------------------------------------------------------------------------------------------------------------- |
| Symptoms     | Fever, neck stiffness, confusion, headache, light sensitivity, nausea and vomiting; less often seizures, coma, limb weakness (S19) |
| Infants      | Unusual behaviour, irritability, weak continuous cry, poor feeding, bulging soft spot (S19)                                        |
| Sepsis signs | Cold hands and feet, fast breathing; a non-blanching rash with meningococcal sepsis (S19)                                          |
| Urgency      | A medical emergency needing urgent attention (S19): **RED**                                                                        |
| References   | S19                                                                                                                                |

## 15. Other regionally important conditions (sources to obtain)

| Condition                                           | Why include                                         | Status             |
| --------------------------------------------------- | --------------------------------------------------- | ------------------ |
| Scrub typhus                                        | Common cause of acute febrile illness in Tamil Nadu | `[source pending]` |
| Japanese encephalitis / acute encephalitis syndrome | Fever with altered sensorium in children            | `[source pending]` |
| Rabies (animal bites)                               | Time-critical prevention after a bite               | `[source pending]` |
| Heat-related illness                                | Seasonal                                            | `[source pending]` |
| Acute flaccid paralysis                             | Notifiable syndrome in children under 15 (S25)      | Read in part       |

## Telling overlapping diseases apart (for clinicians, never for callers)

| Feature reported                          | Fits                         | Does not exclude     |
| ----------------------------------------- | ---------------------------- | -------------------- |
| Severe joint pain and swelling            | Chikungunya (S17)            | Dengue               |
| Pain behind the eyes, rash                | Dengue (S05)                 | Chikungunya, others  |
| Chills and sweating cycles                | Malaria (S06)                | Many fevers          |
| Prolonged fever with abdominal symptoms   | Typhoid (S10)                | Dengue, hepatitis    |
| Fever, cough, red eyes, then rash         | Measles (S14)                | Other viral rashes   |
| Flood-water exposure, red eyes, calf pain | Leptospirosis `[verify S21]` | Dengue, scrub typhus |
| Cough over 2 weeks, weight loss           | TB (S16, S23)                | Other lung disease   |
