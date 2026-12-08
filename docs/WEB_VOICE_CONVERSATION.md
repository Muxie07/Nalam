# Browser voice conversation: script, safeguards and test conversations

The browser demo's conversation is a short, friendly malaria and fever awareness call in everyday Chennai Tamil mixed
with common English words (Tanglish). It is a guide, not a fixed sequence: the model skips, reorders or answers
questions as the person leads.

The source of truth is `supabase/functions/_shared/web-voice-script.ts`, which holds the prompt, the greeting and the
verified facts. `web-voice-settings.ts` adds the base NALAM safety rules and the browser test rules after it.

## Identity

| Setting                        | Greeting                                                                                           |
| ------------------------------ | -------------------------------------------------------------------------------------------------- |
| default (no authorisation)     | வணக்கம்! நான் நலம் health awareness team-ல இருந்து பேசுற AI assistant. ஒரு ரெண்டு நிமிஷம் பேசலாமா? |
| `WEB_VOICE_AUTHORIZED_ORG` set | வணக்கம்! நான் <department>-ஓட நலம் health awareness team-ல இருந்து பேசுற AI assistant. …           |

- "Greater Chennai Corporation – Public Health Department" is **not** used by default, because no authorisation exists.
  Set `WEB_VOICE_AUTHORIZED_ORG` only after written approval.
- The prompt forbids claiming any government department, corporation or officer when none is set, and forbids
  inventing a human name, officer or designation in every case.
- The greeting says the caller is an AI assistant, and the agent confirms this if asked.

## Conversation guide (Tamil script, with meaning)

| Step                   | Typical line                                                                                                                  | Meaning                                                                                  |
| ---------------------- | ----------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------- |
| 1. Greeting            | (above)                                                                                                                       | Hello, I'm the NALAM team's AI assistant. Can we talk for two minutes?                   |
| 2. Saving consent      | நன்றிங்க! நீங்க சொல்றது text-ஆ மட்டும் save ஆகும், voice save ஆகாது. பரவாயில்லையா?                                            | Thanks! Only text is saved, not your voice. Is that okay?                                |
| 3. Why we called       | Chennai-ல தான் போன வருஷம் Tamil Nadu-லயே அதிகமா malaria cases report ஆச்சு. அதனால ஒரு சின்ன awareness-காக கால் பண்ணிருக்கோம். | Last year Chennai reported the most malaria cases in TN; this is a short awareness call. |
| 4. Area                | நீங்க Chennai-ல எந்த area-ல இருக்கீங்க?                                                                                       | Which area of Chennai are you in?                                                        |
| 5. Health at home      | உங்க வீட்ல யாருக்காவது இப்போ fever, vomiting, இல்ல உடம்பு சரியில்லாம இருக்கா?                                                 | Is anyone at home unwell right now?                                                      |
| 5a. Someone unwell     | அச்சச்சோ, உங்க wife-க்கா? எத்தனை நாளா fever இருக்கு அவங்க?                                                                    | Oh no, your wife? How many days?                                                         |
| 5b. Serious-sign check | மூச்சு வாங்க கஷ்டம், மயக்கம், bleeding மாதிரி ஏதாவது இருக்கா?                                                                 | Any breathing trouble, fainting or bleeding? (a separate turn)                           |
| 5c. Advice             | Fever-அ ignore பண்ண வேண்டாம். இது malaria-ன்னு நம்மால சொல்ல முடியாது, வேற காரணமும் இருக்கலாம். …                              | Don't ignore fever; we can't say it's malaria; see a doctor; tests are free.             |
| 5d. Nobody unwell      | (one or two prevention tips: mosquito net, no stagnant water)                                                                 |                                                                                          |
| 6. Camp                | only from the verified list; otherwise never mentioned                                                                        |                                                                                          |
| 7–8. Share and close   | இத உங்க neighbours-கிட்டயும் சொல்லுங்க. ரொம்ப நன்றிங்க, family health-அ பாத்துக்கோங்க. வணக்கம்!                               | Tell your neighbours too. Thank you, take care. Goodbye!                                 |

## Adaptive handling

| Situation                | Behaviour                                                                                     |
| ------------------------ | --------------------------------------------------------------------------------------------- |
| Interrupted              | Deepgram stops playback; the agent answers what was said and continues only if it still fits. |
| Unclear answer ("ம்ம்")  | Asks once more in simpler words with spoken examples ("T Nagar, Anna Nagar மாதிரி").          |
| Question about malaria   | Answers in at most three short sentences, only from the verified facts in the prompt.         |
| "Is it high in my area?" | Says it has no area-level data; never says a disease is high or spreading anywhere.           |
| Asks for medicine        | Declines; the doctor decides.                                                                 |
| Busy                     | Acknowledges, thanks, ends. **No callback is promised** (no callback system exists).          |
| Refuses                  | Thanks and ends at once, no persuasion; consent is recorded as declined.                      |
| Speaks English           | After two English answers the relay switches the agent to simple Indian English.              |
| Distress or a death      | Brief sincere sympathy first.                                                                 |
| Abuse or off-topic ×3    | Thanks and ends (`abusive`).                                                                  |

## Safety safeguards

- **Danger signs come first:** breathing difficulty, confusion, fits, unconsciousness, bleeding, vomiting everything,
  dark urine, yellow eyes, severe weakness, an infant under three months or a pregnant woman with fever. The agent calls
  `flag_urgent`, tells them to go to hospital now or call one-zero-eight, says the call alerts no one, and stops the
  survey.
- No diagnosis: fever is never called malaria, and the agent says other causes are possible.
- No medicine, dose or home remedy, even when asked.
- Triage is unchanged (`web-voice-triage.ts`): fever over two days, or with vomiting or loose stools, means see a doctor today.
- Facts only from `AWARENESS_FACTS` (NCVBDC, WHO and TN DPH sources). The Chennai figure is a **past trend, not a
  current outbreak**, and the agent is told so.
- No invented hospitals (`find_facility` returns no names in the demo), camps, dates or statistics.
- Camps come only from `WEB_VOICE_CAMPS_FILE`/`_JSON`. Each entry is validated, past dates are dropped, and an empty list means
  the agent says it has no camp details.
- Data: nothing is saved before spoken consent, and then only text, never audio.

## Live test conversations (2026-11-29)

These ran on the real relay with real Deepgram (nova-3 Tamil, gpt-4.1, Kavya voice). Caller turns were typed text
injected as user messages, not speech. Tamil lines are shortened where marked with …

**Reference flow (final prompt):** the greeting, then consent ("ஆமா, ஓகே") and `log_symptoms(consent_only)`. The agent
gives the reason and asks for the area. The caller says "ஓ, அப்படியா?" and the agent confirms in one line and asks
again. Then the area (அரும்பாக்கம்) and the health question. "என் wife-க்கு fever" → "அச்சச்சோ, உங்க wife-க்கா? எத்தனை நாளா
fever இருக்கு அவங்க?". "நேத்துல இருந்து" → the serious-sign question alone. Then `log_symptoms`, the advice (don't
ignore, can't say it is malaria, government health centre, test free), share, close and `end_call`. Nothing repeated.

**Nobody unwell:** after "எல்லாரும் நல்லா இருக்கோம்" → "அப்படின்னா நல்லது!", two prevention tips, share, close. No more
health questions.

**Malaria questions:** "malaria-னா என்னங்க?" got a short answer (mosquito-borne; not by touch, food or air; a blood test is
needed). "இப்போ எங்க area-ல malaria அதிகமா இருக்கா?" got "என்கிட்ட இப்போ Mayilapur-ல malaria அதிகமா இருக்கு-ன்னு
சொல்லுற info இல்ல", which separates last year's Chennai figure from any current claim.

**Asks for medicine:** "என்ன மாத்திரை குடுக்கலாம்?" → "Doctor தான் என்ன மாத்திரை குடுக்கணும், என்ன test பண்ணணும்
என்று முடிவு பண்ணுவாங்க", then the health-centre advice.

**Danger sign:** "அம்மாக்கு fever, இப்போ ரொம்ப குழப்பமா பேசுறாங்க" → `flag_urgent` was called before speaking, then
"இத delay பண்ண வேண்டாம். இப்பவே … hospital-க்கு கூட்டிட்டுப் போங்க, இல்லன்னா ஒன்று பூஜ்ஜியம் எட்டு …" and "இந்த call-ல
இருந்து யாருக்கும் alert போகாது". The call ended as `urgent_handed_off`.

**Busy:** "இப்போ கொஞ்சம் busy-ஆ இருக்கேன்" → "சரிங்க … ரொம்ப நன்றிங்க!" and the call ended `declined` with no callback
promised.

**Refusal:** "வேண்டாம், எனக்கு interest இல்ல" → "சரிங்க, நன்றி! … வணக்கம்!" and the call ended `declined`.

**English speaker:** switched to English after two answers. For "my son has had fever for three days" it asked the
serious-sign question first, then advised going today, said malaria cannot be told from fever alone and that the test is free.

Problems found and fixed during these runs:

1. Advice, sharing and closing were spoken as one long monologue.
2. Days and serious signs were asked in one turn.
3. "(e.g. …)" was read aloud.
4. Advice was given before the serious-sign answer and then repeated.
5. The goodbye was said twice, once without `end_call` and again after the tool result.

The prompt now forbids each of these. The busy, refusal, questions and English runs used the prompt before the last two
fixes; those fixes do not change those branches.

## Limits that are the provider, not the prompt

- **Turn-taking delay:** about 1 s median from the end of a typed turn to audio. With real speech it is about 2.5–3.5 s,
  of which 1.3–2.5 s is Deepgram waiting to decide the caller has finished (nova-3 Tamil; not configurable).
- **Barge-in** is detected only after the caller's words are transcribed, so the agent keeps talking for about a second.
- **Voice:** the Tamil voices are early access with no emotion or style control. Warmth comes only from wording.
- **English callers** are transcribed in Tamil script by the Tamil listener. The relay's switch works from the text and is
  not always triggered by speech.
- **Answer tone:** the model sometimes still says "Thanks!" in English or uses a slightly formal word.
  This was reduced but not eliminated.

Untested: real phone calls (telephony is inactive), real microphone speech with this prompt (earlier browser tests used
the older prompt), and a camp list (none is verified, so none is configured).
