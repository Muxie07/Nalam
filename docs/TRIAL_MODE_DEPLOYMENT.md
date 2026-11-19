# NALAM Trial Gather Mode

Trial Gather Mode is a separate, turn-based voice path: Twilio `<Gather>` posts speech recognition results to `trial-gather`; the function decrypts short-lived conversation state, calls Gemini text generation, then returns TwiML `<Say>` and another `<Gather>`. Health turns remain encrypted in the callback token and are not written to the database. Audio recording is not enabled.

Each callback turn is claimed atomically. Before any turn processing (including Gemini), the claim is fenced into `outcome_unknown`; that state is terminal for automatic retries. Successful results are persisted only as AES-GCM ciphertext. If Gemini or result persistence has an ambiguous outcome, a later callback does not invoke Gemini again. The call should be treated as interrupted and reviewed from metadata only; do not reset the row to `processing` to retry. This favors avoiding duplicate health conversations over automatic recovery.

This does not use Gemini Live or Media Streams. Production `outbound-call` and `media-stream` continue using the existing streaming flow.

## Secrets

Configure these in Supabase Edge Function secrets (names only here): `TRIAL_TWILIO_ACCOUNT_SID`, `TRIAL_TWILIO_AUTH_TOKEN`, `TRIAL_TWILIO_PHONE_NUMBER`, `GEMINI_API_KEY`, `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `PUBLIC_BASE_URL`, `MOCK_MODE=false`, and `TRIAL_STATE_ENCRYPTION_KEY`. Trial Mode never falls back to the production `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, or `TWILIO_PHONE_NUMBER`. Existing `STREAM_SIGNING_SECRET` is optional; the service role key is the signing fallback. `GEMINI_TRIAL_MODEL` is optional and defaults to `GEMINI_ANALYSIS_MODEL` or `gemini-2.5-flash`.

Generate the dedicated 32-byte AES key locally with PowerShell:

```powershell
[Convert]::ToBase64String([Security.Cryptography.RandomNumberGenerator]::GetBytes(32))
```

Store the output as `TRIAL_STATE_ENCRYPTION_KEY`; do not put it in Vite variables or source files.

## Deploy

The `trial_gather_turns` table and RPCs are required by both functions. Apply the migration to the intended Supabase project before deploying either function. This migration has not been applied as part of this verification task. For a remote project, review the migration and confirm the project reference before running the following commands:

```powershell
npx supabase link --project-ref <project-ref>
npx supabase db push --linked
npx supabase functions deploy trial-gather --no-verify-jwt --project-ref <project-ref>
npx supabase functions deploy trial-outbound --project-ref <project-ref>
```

The public callback must have JWT verification disabled because Twilio authenticates it with `X-Twilio-Signature`; the outbound function keeps Supabase JWT verification enabled. Configure the listed Edge Function secrets in the Supabase dashboard or through a secure secret-entry workflow before making any call. Do not put credential values into source control or shell history.

For local Trial Mode database tests, with Docker Desktop running, use the repository wrapper:

```powershell
  npm run test:trial-db
```

**Authoritative command:** `npm run test:trial-db`. Prerequisites: start the local Supabase stack with `npx supabase start` and ensure local migrations are applied. The wrapper reads `supabase status --output env` in memory, creates a test auth user and parent call, sends two simultaneous local PostgREST RPC requests, verifies one `claimed` and one `processing` result, then runs the SQL suite. It never prints or saves the local service-role key, refuses non-loopback API URLs, and cleans up its fixed local fixtures even after failure. The concurrency check uses concurrent PostgREST requests, not dblink.

`npx supabase test db` is also repeatable on its own and runs the same 29 SQL state/security assertions. When no wrapper-created race result exists, the SQL test makes a deterministic single-claim fixture for those state-transition assertions. It does not prove concurrency; use the authoritative wrapper command for that. The SQL test inserts a valid `auth.users` and `public.calls` parent fixture for the fixed Call SID and removes its own fixtures within the test transaction.

The status command must use `--output env`; `--env` is not a `status` flag. The wrapper keeps the environment output in memory and does not print or save credentials.

`supabase start` initializes the local database and applies local migrations; it does not target the linked remote project. No remote migrations or functions are changed by this test workflow.

`trial-outbound` requires Supabase Auth. Its current request sends `To`, `From`, a custom `Url`, `Method=POST`, and `Timeout=30` to the Twilio Calls API. Twilio's documented Voice trial Create Call allowlist does not include `From`, `Method`, or `Timeout`, and requires one of Twilio's sample instruction URLs rather than NALAM's custom `Url`. Therefore this outbound custom-webhook flow is not compatible with that trial API allowlist. Do not remove the callback URL or substitute a Twilio sample template and claim it tests NALAM; that would not reach `trial-gather`. Confirm account/API eligibility before using this path. See [Twilio's Voice trial restrictions](https://www.twilio.com/docs/usage/trials/try-out-voice#make-a-call).

When the account/API permits NALAM's custom callback URL, set `PUBLIC_BASE_URL` to the externally reachable Supabase functions base, with no trailing slash:

```text
https://<project-ref>.supabase.co/functions/v1
```

The outbound function sends Twilio this initial POST URL (the values are generated per call):

```text
https://<project-ref>.supabase.co/functions/v1/trial-gather?callId=<call-uuid>&signature=<call-hmac>
```

Each `<Gather action>` then appends `&state=<url-encoded-opaque-aes-gcm-token>`. `state` contains encrypted conversation state only; health text must never be added as a URL parameter. The callback validator signs the exact absolute URL received by the Edge Function, including scheme, host, path, and the full raw query string, followed by POST form parameter names in sorted order and each value. Thus query parameters are already part of the URL input; they must not be separately decoded, re-ordered, added, or removed by a proxy. POST fields such as `CallSid`, `SpeechResult`, and `Confidence` are included in the signature input.

Do not configure the Twilio number's account-level voice webhook to `trial-gather`: outbound calls set this callback URL per call. Keep the existing number webhook for its existing inbound production behavior.

**Deployment verification still required:** repository tests can validate the URL construction and signature algorithm, but cannot prove the URL Twilio actually requests after Supabase routing/proxying. After deployment, inspect the configured Twilio call URL and the request URL as seen by the deployed function (without logging `state` or sensitive POST content), then validate `X-Twilio-Signature` against the exact public HTTPS URL and Twilio POST fields. Confirm the deployed hostname, scheme, path, query parameter spelling/order/encoding, and absence of redirects. Do not call Trial Mode deployment-verified until a signed callback reaches the deployed function successfully.

## Try it

Use the dashboard's authenticated Supabase session to invoke `trial-outbound` with a contact ID that belongs to the signed-in user, has explicit call consent, is not sample data, and has a valid E.164 phone number. On a trial account, the recipient must also be verified. Observe the call row and Supabase Edge Function logs by call ID. No recording is made. Caller speech is transcribed by Twilio and sent to Gemini for a text response; responses use Twilio `<Say>`.

## Troubleshooting

- `trial_telephony_configuration_incomplete`: check server-side secrets, public HTTPS base URL, and `MOCK_MODE=false`.
- `contact_not_eligible` or `contact_phone_must_be_e164`: verify ownership, explicit call consent, sample flag, and phone format.
- `twilio_call_rejected`: inspect the Twilio call log and error code; trial recipient and TwiML feature restrictions are account-side.
- Callback `401`: ensure Twilio's signature validates against the exact externally visible HTTPS URL and that the current Auth Token is configured.
- “security validation expired”: state is bound to the Call SID, authenticated with AES-GCM and expires after 15 minutes; start a new test call.
- Gemini failures end the trial call safely. Check API key/model access in Edge Function configuration without logging credentials.

Do not claim trial compatibility until a real Twilio trial call succeeds. Automated tests must use mocks; do not use them to dial real numbers.
