# Phone calls with the Gemini conversation

Since 2026-11-30 a telephone call uses the same conversation as the browser voice demo. The relay
runs on Google Cloud Run (`docs/CLOUD_RUN.md`) and has handled real calls to test numbers since
2026-12-09. Calling stays off unless `TELEPHONY_ENABLED=true`.

```
outbound-call ── creates the call ──> Twilio ── Media Stream (mu-law 8 kHz) ──> phone-stream
phone-stream: phone-bridge.ts ⇄ web-voice-core.ts ⇄ gemini-live-adapter.ts ⇄ Gemini Live
saves: calls, symptom_reports, urgent_flags, call_reports (Tamil transcript)
```

## Same as the browser

Consent before saving, symptom record and triage, urgent flag, the fever ending, area matching, the
verified hospital finder, and Tamil records with the caller's original words kept.

## Different on a phone

| Topic      | Behaviour                                                                                                                                                                  |
| ---------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Opening    | A recorded "Hello?" plays at once. The agent says it is an AI and asks only whether it is speaking to the contact. A wrong number ends the call with nothing about health. |
| Location   | Spoken area or landmark only. No GPS, no screen or directions link.                                                                                                        |
| Noise      | RNNoise and an adaptive noise gate clean the caller's audio before it reaches Gemini (RNNoise only on Cloud Run).                                                          |
| Urgent     | Writes a real `urgent_flags` row. The agent never promises that anyone will come.                                                                                          |
| Silence    | Prompts again after 12 s of silence.                                                                                                                                       |
| Time limit | Asks the agent to close 20 s before the limit (default 240 s), then ends. Capped by `PHONE_STREAM_MAX_SECONDS`.                                                            |
| No audio   | Ends the call if the model has not spoken 10 s after setup.                                                                                                                |
| Ending     | Hangs up after Twilio confirms the goodbye has played.                                                                                                                     |
| Records    | **Calls are not recorded**, except numbers listed in `DEMO_RECORD_NUMBERS` (the owner's test phone, for demo clips). The Tamil transcript is saved after consent.          |
| Voice      | Gemini voice Charon by default, set by `WEB_VOICE_GEMINI_VOICE` or the per-call voice.                                                                                     |

## Security

- The stream is refused unless it carries the signed call id **and** an unexpired token, both made
  by `outbound-call` with `STREAM_SIGNING_SECRET`.
- It is accepted only for a call that is `active` and has no consent recorded yet, one stream at a
  time. The Gemini and Twilio keys stay on the server.

## Turning it on for a new project

1. Apply the database migrations, then run `supabase/seed_gov_facilities.sql`.
2. Deploy `outbound-call`, `call-status` and `process-call` to Supabase, and the relay to Cloud Run
   (`docs/CLOUD_RUN.md`). The `phone-stream` Supabase function can serve as a fallback relay, with
   calls capped at about 130 s on the free plan.
3. Set the secrets: `GEMINI_API_KEY`, `STREAM_SIGNING_SECRET` (a long random value, the same in
   Supabase and Cloud Run), `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `TWILIO_PHONE_NUMBER`,
   `PUBLIC_BASE_URL`, `VOICE_STREAM_URL` (the relay's `wss://` address), `TELEPHONY_ENABLED=true`
   and `MOCK_MODE=false`.
4. In the dashboard environment set `VITE_TELEPHONY_ENABLED=true` and `VITE_MOCK_MODE=false`.
5. Add **your own number** as the only consented contact and start one call within the calling
   hours.
6. Check: the greeting is heard, you can interrupt, the goodbye is complete, the call row has an
   outcome, and the Tamil transcript appears in the call report.
7. Set `TELEPHONY_ENABLED=false` again when you finish. Real calls cost money.

## Tested

- Automated (`tests/integration/phone-call.test.ts`): audio conversion both ways, barge-in,
  goodbye then hang-up, symptoms, urgent flag, refusal, caller hang-up, forged or expired
  tokens, silent model, silence prompt, time limit, and report preservation.
- Scripted evaluation (`npm run eval`): 30 calls through this bridge over a simulated 8 kHz line
  with a second Gemini voice as the caller (results in `docs/CASE_STUDY.md`).
- Real calls to test numbers through Cloud Run: 25 calls logged on 2026-12-12 and 13, typical reply
  about 1.9 s from the end of the caller's speech (slowest logged 5.5 s). Two calls ran at the same
  time without trouble.

## Not verified

- Accuracy with many real callers, and on different mobile networks and phones.
- More than three real calls at once. A laptop load test with fake providers carried 4 calls per
  relay instance with RNNoise ([SCALING.md](SCALING.md)).
- Voicemail detection on real lines.
- Twilio calls India only from a non-Indian number, so people see a foreign caller ID.
