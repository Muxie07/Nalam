# Hosting the Deepgram voice-agent service

The bridge (`services/deepgram-voice-agent/nalam_server.py`) is a long-running Python process. It cannot run on
Supabase Edge Functions. Nothing here has been deployed.

## What the host must provide

| Requirement        | Detail                                                                                                                                                                                                                                                   |
| ------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Runtime            | Python 3.13 (`.python-version`). Dependencies pinned in `uv.lock`: `websockets==15.0.1`, `python-dotenv==1.1.1`                                                                                                                                          |
| Process            | One long-lived process: `python nalam_server.py` (or `npm run voice-agent`). Restart it automatically if it exits (a service manager or container restart policy)                                                                                        |
| Public endpoint    | A public DNS name with a valid TLS certificate, reachable by Twilio over `wss://` on port 443. Twilio supports only `wss`                                                                                                                                |
| WebSocket proxying | If a reverse proxy or platform terminates TLS, it must pass WebSocket upgrades through and use an idle/read timeout longer than the longest call (at least 5 minutes with the default limits). Many proxies default to 60 seconds, which would cut calls |
| Outbound network   | HTTPS/WSS to `agent.deepgram.com` (port 443)                                                                                                                                                                                                             |
| Bind address       | The service listens on `HOST:PORT` (default `127.0.0.1:5000`). Keep it on loopback behind the TLS proxy, or bind `0.0.0.0` only if the platform requires it                                                                                              |
| Health check       | `GET /health` returns `200 ok` over plain HTTP on the same port                                                                                                                                                                                          |
| Instances          | Run **one** instance. The one-time token cache and concurrency counters are in memory; several instances would not share them                                                                                                                            |
| Size               | I/O-bound; no load test has been run. As an unverified starting point, 1 vCPU and 512 MB for the default limit of 5 calls                                                                                                                                |
| Region             | Latency-sensitive. Choose a region close to Deepgram and to Twilio's media region; Deepgram's Voice Agent regional endpoints were not verified                                                                                                           |
| Logs               | The reference prints every agent message, including conversation text and function arguments (for example customer names). Treat host logs as sensitive health data: restrict access and set a retention period                                          |

For local testing, a tunnel that exposes `localhost:5000` as a `wss://` URL works. Tunnel providers' terms and timeouts
were not checked.

## Environment: the Python service (`services/deepgram-voice-agent/.env`)

| Variable                  | Required | Default     | Notes                                                                                                               |
| ------------------------- | -------- | ----------- | ------------------------------------------------------------------------------------------------------------------- |
| `DEEPGRAM_API_KEY`        | yes      | none        | Server-side only                                                                                                    |
| `STREAM_SIGNING_SECRET`   | yes      | none        | 32+ random characters; **must equal** the Supabase secret of the same name. The service refuses to start without it |
| `DEEPGRAM_AUTH_METHOD`    | no       | `header`    | `header` or `subprotocol`; set to the one that passes the live preflight                                            |
| `HOST`                    | no       | `127.0.0.1` |                                                                                                                     |
| `PORT`                    | no       | `5000`      |                                                                                                                     |
| `MAX_CONCURRENT_CALLS`    | no       | `5`         | Deepgram pay-as-you-go allows 45 concurrent Voice Agent sessions per project                                        |
| `START_TIMEOUT_SECONDS`   | no       | `10`        | Time allowed for the Twilio `start` event                                                                           |
| `CALL_TIME_LIMIT_SECONDS` | no       | `240`       | Hard limit per call                                                                                                 |

## Environment: Supabase (Edge Function secrets) and the repo `.env` used by `npm run preflight`

| Variable                                                         | Notes                                                                               |
| ---------------------------------------------------------------- | ----------------------------------------------------------------------------------- |
| `DEEPGRAM_STREAM_URL`                                            | The public `wss://` URL of the service (no query string; Twilio does not allow one) |
| `STREAM_SIGNING_SECRET`                                          | Same value as the service. `outbound-call` now refuses to start calls without it    |
| `DEEPGRAM_API_KEY`, `DEEPGRAM_AUTH_METHOD`                       | Only for `npm run preflight`; not needed by Edge Functions                          |
| `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `TWILIO_PHONE_NUMBER` | Upgraded Twilio account                                                             |
| `PUBLIC_BASE_URL`                                                | `https://<project-ref>.supabase.co/functions/v1`                                    |
| `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `MOCK_MODE=false`   | As before                                                                           |
| `GEMINI_API_KEY`                                                 | Optional now: post-call analysis only                                               |

## Run and verify

```powershell
npm run voice-agent
```

Then, from the repo root, with a real `.env`:

```powershell
npx tsx --env-file=.env scripts/preflight.ts --deepgram
```

```powershell
npx tsx --env-file=.env scripts/preflight.ts --all
```

`--deepgram` opens a real Voice Agent session with each auth method and reports which one works. `--all` also checks
Supabase and Twilio. Neither places a phone call.

## Automated tests vs a real telephone call

Automated (already passing, simulated): `npm run test:python` and the TypeScript suites. They prove the code paths
against fake servers only.

**Real-call test (not run yet).** Do this on an upgraded Twilio account, with your own phone, inside the calling window:

1. `GET https://<your-host>/health` returns `ok`.
2. Preflight `--all` has no `FAIL`, and `--deepgram` shows which auth method passes.
3. Start the call from the dashboard to your own number.
4. Confirm: you hear the greeting within a few seconds; you can talk and it answers; interrupting it stops its speech;
   you can hear it clearly (note any clipping, echo, delay).
5. End the call by hanging up. Within a few seconds the service log should show the session ending and the host's
   Deepgram connection count should return to zero.
6. Try a second call straight after to confirm the service accepts a new session.
7. Try connecting to the `wss://` URL without a token (any WebSocket client): it must close with code 1008.
8. Check the `calls` row status in Supabase and that no `streamToken` or API key appears in any log.

Until all of these pass, do not describe the pipeline as working live.
