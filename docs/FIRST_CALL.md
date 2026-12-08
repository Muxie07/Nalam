# First real call: deploy and smoke test

> **Phone calling is inactive.** NALAM currently runs as a browser voice demo
> ([WEB_VOICE_DEMO.md](WEB_VOICE_DEMO.md)). This guide applies only if telephone calling is deliberately turned on
> later, which requires `TELEPHONY_ENABLED=true`, `VITE_TELEPHONY_ENABLED=true` and a configured telephony provider.

> **Live audio now runs through the Deepgram Voice Agent bridge** (`services/deepgram-voice-agent`, see
> `docs/DEEPGRAM_PIPELINE.md`). Steps below that mention Gemini Live, `GEMINI_MODEL` or the `media-stream`
> logs describe the earlier path and are out of date for live calls. Additionally set `DEEPGRAM_API_KEY`
> and `DEEPGRAM_STREAM_URL`, run the bridge, and read its console output instead of the `media-stream` logs.

This guide places one call, to your own phone. Do not call anyone else until this passes.

## 1. Before you start

1. Upgrade the Twilio account (a trial account blocks `<Stream>` and recording).
2. In the Twilio console, enable voice geographic permissions for India, and confirm the caller number is a non-Indian Twilio number you own.
3. Put your values in a local `.env` (never commit it; see `.env.example`). Required for the live path:
   `GEMINI_API_KEY`, `GEMINI_MODEL`, `STREAM_SIGNING_SECRET` (a new random string of 32+ characters, different from the service key), `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `PUBLIC_BASE_URL` (`https://<project-ref>.supabase.co/functions/v1`), `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `TWILIO_PHONE_NUMBER`, `MOCK_MODE=false`.
4. Run the offline check, then the online checks. These place no calls.

```powershell
npm run preflight
```

```powershell
npx tsx --env-file=.env scripts/preflight.ts --all
```

Fix every `FAIL` before continuing. `--all` also opens one Gemini Live session (no phone audio), reads Supabase, and reads the Twilio account. It prints no secret values.

## 2. Deploy (you run these)

Review the migration `supabase/migrations/202611210008_one_active_call_per_contact.sql` first. It closes stale duplicate active calls and adds a unique index.

```powershell
npx supabase link --project-ref <project-ref>
```

```powershell
npx supabase db push --linked
```

```powershell
npx supabase secrets set --project-ref <project-ref> GEMINI_API_KEY=<value> GEMINI_MODEL=gemini-3.8-live STREAM_SIGNING_SECRET=<value> TWILIO_ACCOUNT_SID=<value> TWILIO_AUTH_TOKEN=<value> TWILIO_PHONE_NUMBER=<value> PUBLIC_BASE_URL=https://<project-ref>.supabase.co/functions/v1 MOCK_MODE=false
```

Deploy every function that changed. Gateway JWT checks follow `supabase/config.toml`.

```powershell
foreach ($f in 'media-stream','outbound-call','call-status','recording-callback','get-advisory','find-facility','log-symptoms','flag-urgent','process-call','download-recording','compute-clusters','purge-old-recordings') { npx supabase functions deploy $f --project-ref <project-ref> }
```

Re-run `npx tsx --env-file=.env scripts/preflight.ts --all`. Everything should now pass, including "tool function accepts the service key".

## 3. Dashboard

In `.env.local`: `VITE_MOCK_MODE=false`, `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`. Sign in as an operator. Add one contact: your own number in `+91…` format, `consent_to_call` ticked, and a real district. Remember the calling window defaults to 09:00 to 19:00 IST.

## 4. The call

1. Start the call to your contact from the dashboard.
2. Answer. You should hear the Tamil greeting asking for the name within a few seconds.
3. Say yes, agree to recording, answer a few questions, then say you have no fever. Let it end the call.
4. Also try once: stay silent after the greeting (expect a nudge after about 12 s), and once interrupt the agent mid-sentence.

## 5. What to send me

Open Supabase, Edge Functions, `media-stream`, Logs, and copy the lines for that call. A healthy call shows these gates in order:

`twilio.websocket` · `twilio.start` · `stream.signature` · `model.credentials` · `call.context` · `model.socket` (started, passed) · `model.setup` · `model.setup_complete` · `model.first_audio` (passed) · `tool.dispatch` (`log_symptoms`, then others) · `call.end`.

Also send the `calls` row (status, outcome, consent_status) and whether a `call_reports` row appeared a minute later.

## 6. If it stops

| Last gate that appears                                          | Likely cause                                                                                                |
| --------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------- |
| nothing in `media-stream` logs                                  | `PUBLIC_BASE_URL` wrong, Twilio could not reach the stream, or the account is still a trial                 |
| `stream.signature` failed                                       | `STREAM_SIGNING_SECRET` differs between functions (set it once, redeploy all)                               |
| `model.credentials` failed                                      | `GEMINI_API_KEY` missing or malformed                                                                       |
| `model.setup_complete` failed or socket closed                  | Gemini rejected the setup (check the close reason in the logs) or the model ID is not available to your key |
| `model.first_audio` failed (`still_waiting`, then `call_ended`) | model connected but produced no audio within 10 s                                                           |
| `tool.dispatch` failed for `log_symptoms` right after consent   | the tool function rejected the service key; re-run preflight `--supabase`                                   |
| call ends right after "yes"                                     | same as above, because consent is recorded through that tool                                                |
| call works but no `call_reports` row                            | recording callback or `process-call` failed; check `recording-callback` and `process-call` logs             |

Nothing here has been run against live services by the assistant. Treat the first call as the real test.
