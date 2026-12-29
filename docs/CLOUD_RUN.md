# Running the phone relay on Google Cloud Run

**Status: deployed (2026-12-09), live phone calls route here.** Service `nalam-phone-stream` in
`asia-south1` (Mumbai), 1 vCPU, 512 MiB, 0–3 instances, 600 s request timeout, calls up to 4
minutes. Checked live: a plain request gets `426`, a WebSocket opens in ~340 ms, and a stream with a
bad signature is refused with code 1008. Real calls to test numbers have gone through it since
2026-12-09. The Supabase function stays deployed as the fallback. Updated 2026-12-29 (revision
`nalam-phone-stream-00017-fur`: slot heartbeat, low-pass filter on the agent's voice, capped
fever-day reminder). Checked without a call: `426` on a plain request, unsigned stream refused with 1008. To roll back: `gcloud run services update-traffic nalam-phone-stream --region asia-south1
--to-revisions nalam-phone-stream-00016-brf=100`.

**RNNoise: on since 2026-12-09** (`NOISE_SUPPRESSION=rnnoise`, `--concurrency 4`). In the
street-noise evaluation (11 fever calls, steady traffic-like noise at half the caller's loudness)
it raised correctly saved fields from 21/33 to 33/33 and cut the slowest replies (p90) from 8.4 s
to 2.3 s. In quiet calls it changed nothing measurable (75/76 with it; the one miss was a code bug
in the day-count fallback, since fixed). See `docs/EVAL_RESULTS-fever-street0.5*.md` and
`docs/EVAL_RESULTS-rnnoise.md`.

## Why move it

The phone relay (`supabase/functions/phone-stream`) is a Supabase Edge Function today. Two Supabase
limits shape every call:

| Limit                               | Supabase Edge (free)                   | Cloud Run                           |
| ----------------------------------- | -------------------------------------- | ----------------------------------- |
| Connection length                   | 150 s, so calls are capped at ~130 s   | Request timeout up to 60 min        |
| CPU per call                        | ~2 s in total                          | A whole vCPU while the call is open |
| Server-side noise removal (RNNoise) | Not possible: needs ~17 s CPU per call | Possible: ~13% of one vCPU per call |

The RNNoise figure was measured in this repo's session: 130 s of 8 kHz phone audio, upsampled to
48 kHz, through `@shiguredo/rnnoise-wasm` (Apache-2.0), took 17–19 s of CPU in Node 22 on an
idle AMD Ryzen 7 5800HS laptop (about 133 ms per second of audio, best of three runs). That is
far above Supabase's ~2 s, and a cloud vCPU is usually no faster than this laptop.

The code is the same: `phone-stream/index.ts` uses only `Deno.serve`, `Deno.upgradeWebSocket` and
relative imports, so it runs unchanged on plain Deno. Nothing else in the system moves; the
dashboard, database and other functions stay on Supabase.

## Cost

Cloud Run has a monthly free allowance (2 million requests and roughly 180,000–240,000
vCPU-seconds depending on the billing mode; check the
[live pricing page](https://cloud.google.com/run/pricing)). One 2-minute call uses about 120
vCPU-seconds with 1 vCPU, so on the order of 1,500 calls a month fit in the free allowance. With
`--min-instances 0` there is no charge while idle, but the first call after a quiet spell waits for
a cold start (about 1–3 s) before "Hello?" plays. A warm instance (`--min-instances 1`) removes
that but is billed all the time.

## Deploy

```bash
# 1. One-time: a Google Cloud project with billing, and the gcloud CLI signed in.
gcloud config set project YOUR_PROJECT
gcloud services enable run.googleapis.com cloudbuild.googleapis.com secretmanager.googleapis.com   artifactregistry.googleapis.com billingbudgets.googleapis.com

# 2. Secrets in Secret Manager (values from stdin, never on the command line), readable by the
#    Cloud Run service account. STREAM_SIGNING_SECRET must be the same value as in Supabase,
#    because outbound-call signs each stream with it.
printf %s "$VALUE" | gcloud secrets create gemini-key --data-file=-   # likewise the other three
gcloud secrets add-iam-policy-binding gemini-key   --member=serviceAccount:PROJECT_NUMBER-compute@developer.gserviceaccount.com   --role=roles/secretmanager.secretAccessor

# 3. New projects only: the build runs as the same account and needs the Cloud Build role, or the
#    first deploy fails with "storage.objects.get access denied".
gcloud projects add-iam-policy-binding YOUR_PROJECT   --member=serviceAccount:PROJECT_NUMBER-compute@developer.gserviceaccount.com   --role=roles/cloudbuild.builds.builder

# 4. Build from the repo root (./Dockerfile; .gcloudignore uploads only the relay) and deploy.
gcloud run deploy nalam-phone-stream --source . --region asia-south1   --port 8000 --timeout 600 --concurrency 4 --cpu 1 --memory 512Mi   --min-instances 0 --max-instances 3 --allow-unauthenticated   --set-env-vars TELEPHONY_ENABLED=true,MOCK_MODE=false,PHONE_STREAM_MAX_SECONDS=300,CALL_TIME_LIMIT_SECONDS=240,NOISE_SUPPRESSION=rnnoise   --set-env-vars SUPABASE_URL=https://YOUR_PROJECT.supabase.co,TWILIO_ACCOUNT_SID=AC...   --set-secrets GEMINI_API_KEY=gemini-key:latest,SUPABASE_SERVICE_ROLE_KEY=supabase-service-key:latest,STREAM_SIGNING_SECRET=stream-signing-secret:latest,TWILIO_AUTH_TOKEN=twilio-auth-token:latest

# 5. A budget alert (emails at 50%, 90% and 100%).
gcloud billing budgets create --billing-account=BILLING_ACCOUNT   --display-name="Nalam budget alert" --budget-amount=500INR   --threshold-rule=percent=0.5 --threshold-rule=percent=0.9 --threshold-rule=percent=1.0
```

`--allow-unauthenticated` is needed because Twilio cannot send a Google identity token; every
stream is still refused unless it carries the call id signature and short-lived token that
`outbound-call` creates (same check as on Supabase). `--concurrency 4` leaves CPU headroom for
RNNoise: the 2026-12-23 load test measured ~14% of one laptop core per call, 4 calls healthy and 6
calls already stalling ([SCALING.md](SCALING.md)). Add instances, not vCPUs, for more calls.

```bash
# 6. Point outbound calls at the new relay.
supabase secrets set VOICE_STREAM_URL=wss://nalam-phone-stream-XXXX.asia-south1.run.app
```

To go back: `supabase secrets set VOICE_STREAM_URL=wss://YOUR_PROJECT.supabase.co/functions/v1/phone-stream`.
Both relays can run side by side.

## Check after deploying

1. `curl -i https://…run.app/` returns `426 WebSocket upgrade required` (or 403 if telephony is off).
2. Place one test call from the dashboard; `gcloud run services logs read nalam-phone-stream`
   shows `twilio.start passed`, `stream.signature passed`, first audio, and `phone.reply_latency`.
3. A call longer than 130 s is no longer cut off.
