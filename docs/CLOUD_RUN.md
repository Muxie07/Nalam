# Running the phone relay on Google Cloud Run

**Status: prepared, not deployed.** The container runs locally (plain Deno 2.9.8: WebSocket upgrade
accepted, bad stream signature refused with code 1008). It has not run on Cloud Run because that
needs a Google Cloud billing account, which is the owner's decision.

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

## Deploy (owner runs these)

```bash
# 1. One-time: a Google Cloud project with billing, and the gcloud CLI signed in.
gcloud config set project YOUR_PROJECT
gcloud services enable run.googleapis.com cloudbuild.googleapis.com

# 2. Build from the repo root (uses ./Dockerfile) and deploy. Mumbai region is closest to callers.
gcloud run deploy nalam-phone-stream --source . --region asia-south1 \
  --port 8000 --timeout 600 --concurrency 8 --cpu 1 --memory 512Mi \
  --min-instances 0 --max-instances 3 --allow-unauthenticated \
  --set-env-vars TELEPHONY_ENABLED=true,MOCK_MODE=false,PHONE_STREAM_MAX_SECONDS=300,CALL_TIME_LIMIT_SECONDS=240 \
  --set-secrets GEMINI_API_KEY=gemini-key:latest,SUPABASE_SERVICE_ROLE_KEY=supabase-service-key:latest,STREAM_SIGNING_SECRET=stream-signing-secret:latest,TWILIO_AUTH_TOKEN=twilio-auth-token:latest \
  --set-env-vars SUPABASE_URL=https://YOUR_PROJECT.supabase.co,TWILIO_ACCOUNT_SID=AC...
```

Secrets go in Google Secret Manager (`gcloud secrets create gemini-key --data-file=-`), never in
the command line or the image. `--allow-unauthenticated` is needed because Twilio cannot send a
Google identity token; every stream is still refused unless it carries the call id signature and
short-lived token that `outbound-call` creates (same check as on Supabase).

```bash
# 3. Point outbound calls at the new relay (wss, same path-less URL Cloud Run prints).
supabase secrets set VOICE_STREAM_URL=wss://nalam-phone-stream-XXXX.a.run.app
```

To go back, set `VOICE_STREAM_URL` to the Supabase function URL again; both can run side by side.

## Check after deploying

1. `curl -i https://…run.app/` returns `426 WebSocket upgrade required` (or 403 if telephony is off).
2. Place one test call from the dashboard; `gcloud run services logs read nalam-phone-stream`
   shows `twilio.start passed`, `stream.signature passed`, first audio, and `phone.reply_latency`.
3. A call longer than 130 s is no longer cut off.
