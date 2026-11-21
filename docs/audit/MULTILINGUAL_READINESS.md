# MULTILINGUAL_READINESS

**Verdict:** NALAM is **Tamil-only in practice** and has never been tested with real speech in any language. A model accepting a language code is not evidence of quality.

## What the code supports today

| Concern                                | Finding (verified)                                                                                                               |
| -------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| Language selection                     | Stored per contact as `ta`/`en` only (DB `CHECK`). Never read by the call path.                                                  |
| Prompt                                 | One Tamil prompt (`instructions.ts`). `preferred_language` is ignored.                                                           |
| Detection / switching                  | None. The prompt has no "switch if the caller asks" rule. Gemini may follow the caller's language, but that is unspecified here. |
| Mid-call fixed phrases                 | Nudge, speak-first and wrap-up directives are English instructions that say "Tamil" (`relay-core.ts`).                           |
| Post-call analysis                     | Prompt says "Tamil public-health call". The transcript may be non-Tamil script.                                                  |
| Mixed language / English medical terms | Not addressed. Symptom keys are English enums, which is good for structure.                                                      |
| Names                                  | `safeCitizenName` keeps `\p{L}\p{M}`, so scripts survive. Pronunciation is unaddressed.                                          |
| Region                                 | `Tamil Nadu` hard-coded for the state-level advisory.                                                                            |
| Dashboard                              | Partial EN/தமிழ் labels only.                                                                                                    |

## What vendors claim (from official pages, not tested)

- **ElevenLabs** (models page): Eleven v4 / v3 list Bengali, Hindi, Kannada, Malayalam, Marathi, Tamil and Telugu. `eleven_multilingual_v2` and Flash v2.5 list only Hindi and Tamil of the seven. The agents language page says "31 languages" for "All" and names none of the seven, and says extra languages move the agent to the "v2.5 Multilingual model". **Conflict: it is not stated which model an agent actually uses.** Scribe STT says "90+ languages" (list not read).
- **Gemini Live:** I did not verify a per-language support list. This needs the current official documentation.
- **Exotel:** says "30+ languages" in marketing copy for its AI agents.
- **VAAKKU:** states only Tamil is live.

## Requirements before claiming any language

1. A per-language prompt authored by a native clinician-linguist. Not machine-translated, spoken register.
2. A language registry (code, display name, ASR/TTS config, number format, greeting) and removal of the `ta` coercions.
3. An explicit switch policy: confirm the language at the start, switch on request, and never silently change.
4. Evaluation on real telephony (8 kHz, noisy, dialect) and not studio audio.

## Language testing matrix (to be executed; all cells currently UNTESTED)

| Language       | Scripted-call WER | Symptom-extraction F1 | Red-flag recall | Dialect/accent set                                    | Code-mix (EN medical terms) | Name pronunciation | Language switch on request | Native review sign-off |
| -------------- | ----------------- | --------------------- | --------------- | ----------------------------------------------------- | --------------------------- | ------------------ | -------------------------- | ---------------------- |
| Tamil (ta)     | UNTESTED          | UNTESTED              | UNTESTED        | Chennai, Kongu, Madurai, Thanjavur, Jaffna-influenced | UNTESTED                    | UNTESTED           | UNTESTED                   | UNTESTED               |
| Hindi (hi)     | UNTESTED          | UNTESTED              | UNTESTED        | Hindustani, Bhojpuri-influenced                       | UNTESTED                    | UNTESTED           | UNTESTED                   | UNTESTED               |
| Telugu (te)    | UNTESTED          | UNTESTED              | UNTESTED        | Telangana, Coastal Andhra                             | UNTESTED                    | UNTESTED           | UNTESTED                   | UNTESTED               |
| Malayalam (ml) | UNTESTED          | UNTESTED              | UNTESTED        | Malabar, Travancore                                   | UNTESTED                    | UNTESTED           | UNTESTED                   | UNTESTED               |
| Kannada (kn)   | UNTESTED          | UNTESTED              | UNTESTED        | North and South Karnataka                             | UNTESTED                    | UNTESTED           | UNTESTED                   | UNTESTED               |
| Bengali (bn)   | UNTESTED          | UNTESTED              | UNTESTED        | West Bengal vs Bangladesh-influenced                  | UNTESTED                    | UNTESTED           | UNTESTED                   | UNTESTED               |
| Marathi (mr)   | UNTESTED          | UNTESTED              | UNTESTED        | Standard, Vidarbha, Konkan                            | UNTESTED                    | UNTESTED           | UNTESTED                   | UNTESTED               |

**Protocol sketch:** at least 100 scripted scenarios per language with native speakers over real PSTN. Include numbers and durations ("three days"), negations ("no cough"), elderly speakers, children's relations vocabulary, and emergency phrases. Score the structured output against ground truth. Gate each language on red-flag recall, not average accuracy. Run each language through both the incumbent and any candidate provider.
