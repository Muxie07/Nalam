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

Cost estimate per 85-second call: about $0.12–0.13 (₹11). Twilio India mobile is $0.0496/min, and
Gemini Live audio is $0.005/min in and $0.018/min out on the paid tier. The Gemini free tier covers
a pilot. Twilio's Media Streams fee is not included and unverified.

Not measured yet: reply time on real phone calls (logging is in place as `phone.reply_latency`),
accuracy with real people, and many calls at once.

## Trade-offs (and why)

| Choice                                            | Why                                                                                                                                                                                                                                                                                                        | What it would take to change                                                                                                          |
| ------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------- |
| Native audio model instead of STT → LLM → TTS     | Lower latency, natural Tamil prosody, interruptions handled by the model.                                                                                                                                                                                                                                  | Nothing; a cascade would be slower and sound robotic.                                                                                 |
| Supabase Edge Functions for the relay             | Free, no server to run, and the database and auth are already there.                                                                                                                                                                                                                                       | Calls are capped at ~130 s (150 s platform limit). The same code runs unchanged on Cloud Run: Dockerfile + `docs/CLOUD_RUN.md` ready. |
| Adaptive noise gate, not RNNoise, on the phone    | Measured: RNNoise needs ~17 s of CPU per 130 s call; Supabase allows ~2 s. The gate costs almost nothing and stops the agent answering a TV between the caller's words. The browser uses built-in noise suppression.                                                                                       | Move the relay to an always-on server; then add RNNoise (open source, ~13% of one vCPU per call).                                     |
| Behaviour in the prompt, safety in code           | The model handles natural conversation better than a state machine. But anything that must never fail is enforced in code: no saving without consent, refusals recorded at once, danger signs flagged, fever days parsed from the caller's own words if the model forgets them, and no fabricated numbers. | —                                                                                                                                     |
| Consent asked in the call, saved only after "yes" | Health data is sensitive (India's DPDP Act 2023). A "no" still gets the awareness talk and danger-sign advice; nothing is saved.                                                                                                                                                                           | —                                                                                                                                     |
| Recorded "Hello?" clip at the start               | Plays instantly when the call connects, while the model session starts, so the caller never hears silence.                                                                                                                                                                                                 | —                                                                                                                                     |
| Scripted AI callers for evaluation                | Repeatable, free, and runs in 15 minutes, so every prompt change is re-tested on all 30 scenarios.                                                                                                                                                                                                         | Real-caller testing needs consenting participants and an ethics/health-department process.                                            |
| Trial Twilio number, no live deployment           | Calling citizens needs health-department approval, clinical review of the script and danger-sign list, and a privacy review.                                                                                                                                                                               | Those approvals, an Indian number and an upgraded Twilio account.                                                                     |

## Limitations

- Evaluation uses scripted AI callers; real callers mumble, interrupt and answer out of order, so
  expect lower accuracy.
- Phone calls are capped at about 130 s until the relay moves off Supabase Edge.
- Loud background speech can still get through the noise gate while the caller talks.
- The danger-sign list and advice have not been reviewed by a clinician. Nalam is not a medical
  device and is not affiliated with any government body.
