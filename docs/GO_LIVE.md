# Go-live guide

> **Phone calling is inactive.** NALAM currently runs as a browser voice demo
> ([WEB_VOICE_DEMO.md](WEB_VOICE_DEMO.md)). This guide applies only if telephone calling is deliberately turned on
> later, which requires `TELEPHONY_ENABLED=true`, `VITE_TELEPHONY_ENABLED=true` and a configured telephony provider.

Live calling is off by default. Use a separate Supabase/Twilio project for staging. Replace every sample advisory and facility with current, verified official records before inviting a citizen.

## Required secrets and settings

Configure these only in Supabase Edge Function secrets (or an equivalent secure secret store):

| Name                        | Purpose                                                                                 |
| --------------------------- | --------------------------------------------------------------------------------------- |
| `TWILIO_ACCOUNT_SID`        | Twilio account API identifier                                                           |
| `TWILIO_AUTH_TOKEN`         | Twilio API auth and callback signature verification                                     |
| `TWILIO_PHONE_NUMBER`       | Purchased/verified outbound E.164 number                                                |
| `GEMINI_API_KEY`            | Gemini Live and post-call analysis                                                      |
| `SUPABASE_URL`              | Supabase project API URL                                                                |
| `SUPABASE_SERVICE_ROLE_KEY` | Server-only database access for Edge Functions                                          |
| `PUBLIC_BASE_URL`           | Exact HTTPS function base, normally `https://PROJECT.supabase.co/functions/v1`          |
| `STREAM_SIGNING_SECRET`     | Optional HMAC secret for stream and call-status IDs; if omitted the service key is used |

Optional settings: `MOCK_MODE=false`, `GEMINI_MODEL`, `GEMINI_ANALYSIS_MODEL`, `GEMINI_VOICE`, `CALL_TIME_LIMIT_SECONDS`, `RECORDING_RETENTION_DAYS`, `CLUSTER_RATE_THRESHOLD`, `CLUSTER_MIN_REPORTS`, and `DASHBOARD_ORIGIN`. Browser build settings are `VITE_MOCK_MODE=false`, `VITE_SUPABASE_URL`, and `VITE_SUPABASE_ANON_KEY`; the anon key is public by design, but row policies must be enabled and verified.

## Deploy

Install the Supabase CLI and authenticate using the current official CLI instructions. From the repository root:

```powershell
supabase login
supabase link --project-ref YOUR_PROJECT_REF
supabase db push
supabase secrets set MOCK_MODE=false TWILIO_ACCOUNT_SID=AC... TWILIO_AUTH_TOKEN=... TWILIO_PHONE_NUMBER=+91... GEMINI_API_KEY=... PUBLIC_BASE_URL=https://YOUR_PROJECT.supabase.co/functions/v1 STREAM_SIGNING_SECRET=... DASHBOARD_ORIGIN=https://YOUR_DASHBOARD_HOST
supabase functions deploy media-stream --no-verify-jwt
supabase functions deploy get-advisory
supabase functions deploy find-facility
supabase functions deploy log-symptoms
supabase functions deploy flag-urgent
supabase functions deploy outbound-call
supabase functions deploy call-status --no-verify-jwt
supabase functions deploy recording-callback --no-verify-jwt
supabase functions deploy process-call
supabase functions deploy download-recording
supabase functions deploy compute-clusters --no-verify-jwt
supabase functions deploy purge-old-recordings
```

Supabase supplies `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` to Edge Functions automatically; do not try to add reserved `SUPABASE_` names as custom secrets. Build the dashboard with the Supabase project URL and anon key in the frontend build environment, then host the generated `dist` directory behind HTTPS. Set `DASHBOARD_ORIGIN` to the exact deployed dashboard origin. Do not put the service role key or Twilio credentials in Vite variables.

Advisory and facility writes require the authenticated user's trusted Supabase `app_metadata.role` claim to equal `admin`; set this claim only through a server-side administrative workflow. User-editable metadata is not an authorization source. Other authenticated operators can read current records but cannot change them.

`compute-clusters` runs hourly from the database itself (pg_cron + pg_net, migrations `202612100013` and `202612100014`). Deploy it with `--no-verify-jwt` (as in `supabase/config.toml`; the function checks the key itself), then store two values in Supabase Vault once, in the SQL editor, using the project's **secret** API key (`sb_secret_...`, from `supabase projects api-keys --reveal`):

```sql
select vault.create_secret('https://<project-ref>.supabase.co', 'project_url');
select vault.create_secret('<sb_secret_ key>', 'service_role_key');
```

Check it with `select public.run_compute_clusters();` and, a few seconds later, `select status_code, content from net._http_response order by id desc limit 1;` (expect 200). `purge-old-recordings` is not scheduled because phone calls are not recorded; schedule it the same way if recording is ever turned on.

## Ten-step real-phone smoke checklist

1. Confirm the selected Twilio number can call the test phone and that all callback URLs use the exact public HTTPS base.
2. Confirm Row-Level Security and tenant isolation with two distinct operator accounts.
3. Add one internal test contact with explicit call permission; live calling is allowed from 09:00 to 19:00 IST by default (configurable with `CALL_WINDOW_START`/`CALL_WINDOW_END`) and rejected outside that window.
4. Place a test call and verify the opening first confirms identity only, then discloses automation and recording.
5. Decline recording and verify the call ends with no recording SID, symptom row, transcript, or health facts stored.
6. Agree to recording and verify the recording begins only after the consent-only action; confirm the caller can still stop the call.
7. Complete the symptom flow and inspect the exact persisted symptom fields, then test exact-area advisory and facility fallback.
8. Test an urgent report and confirm the spoken 108/hospital instruction, urgent flag, operator queue, and human acknowledgement.
9. Confirm a signed completed-recording callback, audio playback authorization, truthful transcript/report, confidence score, and analysis failure behavior.
10. Run the scheduled cluster and purge functions in staging; verify signals say “human review,” expired provider media is deleted, and metadata is cleared.

Stop live rollout if any item fails. Confirm Tamil voice quality and clinical/consent wording with qualified Tamil-speaking health staff. The mock test results do not establish provider delivery, speech quality, legal compliance, or clinical suitability.
