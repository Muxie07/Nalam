# Phone calls with the Gemini conversation

Since 2026-11-30 a telephone call can use the same conversation as the browser voice demo. It is
**inactive** until `TELEPHONY_ENABLED=true`, and it has **never run on a real phone**: it was
tested with simulated Twilio streams only.

```
outbound-call ── creates the call ──> Twilio ── Media Stream (mu-law 8 kHz) ──> phone-stream
phone-stream: phone-bridge.ts ⇄ web-voice-core.ts ⇄ gemini-live-adapter.ts ⇄ Gemini Live
saves: calls, symptom_reports, urgent_flags, call_reports (Tamil transcript)
```

## Same as the browser

Consent before saving, symptom record and triage, urgent flag, the fever ending, the verified
hospital finder, Tamil/English/Hindi/Telugu/Kannada/Malayalam, and Tamil records with the
original words kept.

## Different on a phone

| Topic      | Behaviour                                                                                                                                                                   |
| ---------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Opening    | Says it is an AI and asks only whether it is speaking to the contact. A wrong number ends the call with nothing about health.                                               |
| Location   | Spoken area or landmark only. No GPS, no screen or directions link.                                                                                                         |
| Urgent     | Writes a real `urgent_flags` row. The agent still promises nobody will come.                                                                                                |
| Silence    | Prompts again after 12 s of silence.                                                                                                                                        |
| Time limit | Asks the agent to close 20 s before the limit, then ends. Capped by `PHONE_STREAM_MAX_SECONDS`.                                                                             |
| No audio   | Ends the call if the model has not spoken 10 s after setup.                                                                                                                 |
| Ending     | Hangs up after Twilio confirms the goodbye has played.                                                                                                                      |
| Records    | **No audio is recorded.** The Tamil transcript is saved after consent, with `data_source: live_transcript` and confidence 0 (no analysis was run). `process-call` keeps it. |
| Voice      | The "Phone-call voice" in Settings (default Aoede; choose Leda to match the browser).                                                                                       |

## Security

- The stream is refused unless it carries the signed call id **and** an unexpired token, both made
  by `outbound-call` with `STREAM_SIGNING_SECRET`.
- It is accepted only for a call that is `active` and has no consent recorded yet, one stream at a
  time. The Gemini and Twilio keys stay on the server.

## Turning it on (after upgrading Twilio)

Nothing here has been deployed. Do these in order.

1. Apply the database migrations that are not yet on your project, including
   `202611290010_gov_facility_directory.sql`, then run `supabase/seed_gov_facilities.sql`.
2. Deploy `phone-stream`, `outbound-call`, `call-status` and `process-call`.
3. Set the function secrets: `GEMINI_API_KEY`, `STREAM_SIGNING_SECRET` (a long random value),
   `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `TWILIO_PHONE_NUMBER`, `PUBLIC_BASE_URL`,
   `VOICE_STREAM_URL=wss://<project>.supabase.co/functions/v1/phone-stream`,
   `TELEPHONY_ENABLED=true`, `MOCK_MODE=false`.
4. In the dashboard environment set `VITE_TELEPHONY_ENABLED=true` and `VITE_MOCK_MODE=false`.
5. Add **your own number** as the only consented contact and start one call, between 09:00 and
   19:00 IST.
6. Check: the greeting is heard, you can interrupt, the goodbye is complete, the call row has an
   outcome, and the Tamil transcript appears in the call detail.
7. Set `TELEPHONY_ENABLED=false` again when you finish.

## Tested

- Automated (`tests/integration/phone-call.test.ts`): audio conversion both ways, barge-in,
  goodbye then hang-up, symptoms, urgent flag, refusal, caller hang-up, forged or expired
  tokens, silent model, silence prompt, time limit, and report preservation.
- Simulated calls with real Gemini and 8 kHz caller audio: a two-day fever with a hospital search
  (about 115 s; replies started 1.2 s after the caller stopped, median), a wrong number, and a
  silent line.

## Not verified

- A real Twilio call: audio quality on a mobile network, echo, background noise, voicemail.
- The functions running in Supabase's Deno runtime, including saving after the caller hangs up.
- The free plan's 150 s limit leaves little room for a slow caller. A paid plan (400 s) is safer.
- Twilio calls India only from a non-Indian number, so people see a foreign caller ID.
