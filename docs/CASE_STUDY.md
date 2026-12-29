# Nalam: case study

Nalam (நலம், "wellbeing") is an AI voice caller for public-health outreach. It phones a household
on an ordinary phone line, holds a short, natural conversation in Tamil (and other Indian
languages), asks whether anyone has fever, recognises danger signs and tells the caller to go to a
hospital or call 108 at once, and saves a structured record for health staff, but only after the
caller agrees to it.

## How it works

- **One live voice model, not a chain.** Caller audio goes straight to Gemini Live and its spoken
  reply comes straight back. There is no speech-to-text → LLM → text-to-speech pipeline, so replies
  are faster and keep the tone of a real conversation.
- **A thin relay.** A small Deno service holds two WebSockets (Twilio ↔ Gemini). It converts audio
  by hand (8 kHz mu-law ↔ 16/24 kHz PCM, no audio library), forwards it, runs the tools
  (`log_symptoms`, `flag_urgent`, `end_call`, hospital finder) and writes to the database. All
  conversation behaviour lives in the prompt; the code enforces only safety and data rules.
- **Same engine for browser and phone.** The browser demo and the phone path share one
  conversation engine, so a fix in one is a fix in both.
- **Dashboard.** React + Supabase: reports with a translated transcript, an urgent queue,
  a hospital directory, and per-user row-level security.

## Results

Measured with `npm run eval`: 30 scripted Tamil calls (11 fever, 9 danger sign, 6 healthy, 4
refusing) through the real phone bridge and the real Gemini Live model. The caller is a second AI
voice reading a script, so these numbers measure the agent's logic, not real callers.

| Measure                           | Final run (one run, 2026-12-08) |
| --------------------------------- | ------------------------------- |
| Fields saved correctly            | 76/76                           |
| Danger signs flagged              | 9/9, with 0 false alarms in 21  |
| Consent recorded correctly        | 30/30                           |
| Health data saved without consent | 0                               |
| Fever days                        | 20/20                           |
| Reply time (simulated line)       | median 1.3 s, p90 2.0 s         |

How it got there. Each step was found by the evaluation and fixed in code, not only in the prompt:

| Run | Fields correct | What the failures showed                                                  | Fix                                                                    |
| --- | -------------- | ------------------------------------------------------------------------- | ---------------------------------------------------------------------- |
| 1   | 76%            | The model asked "how many days?" but often didn't save the answer (11/20) | Day count parsed from the caller's own words when the model forgets    |
| 2   | 93%            | A refused note ended as "completed"; danger calls lost the day count      | Prompt rules for both                                                  |
| 3   | 96%            | 2 of 4 refusals still not recorded                                        | A "no" is recorded the moment it is said                               |
| 4   | 97%            | Consent recorded before the caller answered; a day count made up          | Code guards: consent needs a reply; a count needs the caller to say it |
| 5   | 99% → 100%     | The one "error" was the test's: the caller did give a count               | Expectation corrected (below), saved run re-scored                     |

The correction in run 5: two danger-sign scenarios (danger07, danger08) expected no day count,
on the assumption that the agent hands off before asking. But the caller's script does give one,
and in danger07 the agent asked and saved it correctly. Both now accept either the exact count or
none; a made-up count still fails. Before the correction the same run scored 75/76.

Background noise, the same 11 fever calls with steady street-like noise at half the caller's
loudness:

| Measure                | Noise gate only | Noise gate + RNNoise |
| ---------------------- | --------------- | -------------------- |
| Fields saved correctly | 21/33 (64%)     | 33/33 (100%)         |
| Fever recorded         | 6/11            | 11/11                |
| Slowest replies (p90)  | 8.4 s           | 2.3 s                |

Cost estimate per 85-second call: about $0.12–0.13 (₹11). Twilio India mobile is $0.0496/min, and
Gemini Live audio is $0.005/min in and $0.018/min out on the paid tier. The Gemini free tier is
enough only for testing; real citizens need the paid tier (quota and data-use terms). Twilio's Media Streams fee is not included and unverified.

Real phone calls (3 test calls to India on 2026-12-09, Cloud Run relay with RNNoise, 27 agent
replies, from `phone.reply_latency` logs): median reply 1.5–1.7 s per call, slowest 2.6 s,
measured from the end of the caller's speech on the relay; the phone network adds a little on top.
Two of those calls ran at the same time without trouble. Later real calls on 2026-12-12 and 13
(25 calls, 138 replies): typical reply about 1.9 s (the middle of the 25 per-call medians; 20 of
the 25 under 2 s), slowest logged 5.5 s. Gaps of 6 s or more are treated as silence and are not
counted as replies.

Not measured yet: accuracy with many real people, and more than two calls at once. A real call
also showed a misheard area name (Choolaimedu heard as "துளைமேடு"); area names are now matched
to about 800 OpenStreetMap places by sound (see DECISIONS.md).

## Trade-offs (and why)

| Choice                                            | Why                                                                                                                                                                                                                                                                                                                                                                                | What it would take to change                                                                                             |
| ------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------ |
| Native audio model instead of STT → LLM → TTS     | Lower latency, natural Tamil prosody, interruptions handled by the model.                                                                                                                                                                                                                                                                                                          | Nothing; a cascade would be slower and sound robotic.                                                                    |
| Phone relay on Cloud Run, rest on Supabase        | Supabase Edge (free, no server) capped calls at ~130 s and ~2 s CPU. The same relay code now runs unchanged on Cloud Run (Mumbai, scale to zero, free tier): calls up to 4 minutes. Database, auth and the other functions stay on Supabase, which remains the fallback relay.                                                                                                     | A warm instance (`--min-instances 1`) would remove the 1–3 s cold start after a quiet spell, but is billed all the time. |
| Noise gate + RNNoise on the phone path            | Measured A/B in street noise (11 calls): fields saved 21/33 with the gate alone vs 33/33 with RNNoise, slowest replies 8.4 s → 2.3 s; quiet calls unchanged. RNNoise needs ~17 s CPU per 130 s call, so it runs only on Cloud Run. It cannot remove other voices, such as a TV; the gate handles the gaps between the caller's words. The browser uses built-in noise suppression. | TV-like background speech needs speaker separation, which no free model here does well.                                  |
| Behaviour in the prompt, safety in code           | The model handles natural conversation better than a state machine. But anything that must never fail is enforced in code: no saving without consent, refusals recorded at once, danger signs flagged, fever days parsed from the caller's own words if the model forgets them, and no fabricated numbers.                                                                         | —                                                                                                                        |
| Consent asked in the call, saved only after "yes" | Health data is sensitive (India's DPDP Act 2023). A "no" still gets the awareness talk and danger-sign advice; nothing is saved.                                                                                                                                                                                                                                                   | —                                                                                                                        |
| Recorded "Hello?" clip at the start               | Plays instantly when the call connects, while the model session starts, so the caller never hears silence.                                                                                                                                                                                                                                                                         | —                                                                                                                        |
| Scripted AI callers for evaluation                | Repeatable, free, and runs in 15 minutes, so every prompt change is re-tested on all 30 scenarios.                                                                                                                                                                                                                                                                                 | Real-caller testing needs consenting participants and an ethics/health-department process.                               |
| Test numbers only, no public deployment           | Calling citizens needs health-department approval, clinical review of the script and danger-sign list, and a privacy review.                                                                                                                                                                                                                                                       | Those approvals and an Indian caller number.                                                                             |

## Limitations

- Evaluation uses scripted AI callers; real callers mumble, interrupt and answer out of order, so
  expect lower accuracy.
- Real calls have gone only to test numbers; there is no public deployment. The load
  test used fake providers on a laptop (4 calls per relay instance), not real phones.
- Calls come from a non-Indian Twilio number, so people see a foreign caller ID.
- Loud background speech can still get through the noise gate while the caller talks.
- The danger-sign list and advice have not been reviewed by a clinician. Nalam is not a medical
  device and is not affiliated with any government body.
