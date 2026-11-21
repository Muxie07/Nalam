# SCALABILITY_ASSESSMENT

**No capacity figure here is measured.** No load test has ever been run. Numbers below are limits found in code or vendor documentation, or engineering targets.

## Verified limits in the current code

| Limit                                | Value                                                                   | Source                                     |
| ------------------------------------ | ----------------------------------------------------------------------- | ------------------------------------------ |
| Concurrent outbound calls per tenant | **3** (advisory-locked slot table, 2 h expiry)                          | `migrations/…0006`                         |
| Contacts per start request           | 25 (and the dashboard does not respect it, B2)                          | `outbound-call`                            |
| Dial rate                            | Batches of 3 awaited sequentially inside one HTTP request               | `outbound-call`                            |
| Queue                                | None. Over-capacity contacts are only "left selected" in the UI         | `App.tsx`                                  |
| Call length                          | 240 s default, 30–3600 s configurable                                   | settings                                   |
| Tool-call hops                       | relay → HTTP edge function → PostgREST (2 extra network calls per tool) | `media-stream`                             |
| Analytics scans                      | up to 100,000 rows loaded into memory per run                           | `compute-clusters`, `purge-old-recordings` |
| Recording analysis                   | up to 15 MB base64-encoded in one invocation                            | `process-call`                             |
| Dashboard                            | 500/300/300 rows, client-side aggregation                               | `App.tsx`                                  |

## Bottlenecks, in likely order

1. **Per-tenant slot cap of 3** is a hard ceiling by design. Anything above it needs an explicit decision and a different capacity model.
2. **WebSocket relay inside Supabase Edge Functions.** Each call holds two sockets for minutes. The platform's concurrent-instance, wall-clock, CPU and memory limits for long-lived WebSockets were **not verified**. This is the first thing to test. Likely migration target at larger scale: a dedicated relay service (containers) with the same logic.
3. **No durable queue or scheduler.** Retries, calling windows and CPS pacing do not exist, and a dialler needs them.
4. **Postgres via PostgREST** with a service key per request. Connection pressure appears with many tool calls and callbacks per second. Pooler configuration was not examined.
5. **Provider limits:** Twilio per-account CPS and concurrency (not read). Gemini Live concurrent session quota (not read). If moving: Exotel vSIP 200 calls/min default and 3,000 concurrent calls per media server, ElevenLabs plan concurrency of 4–40 and Enterprise "elevated".
6. **Observability:** logs are structured per session id, but there are no metrics, no per-call latency timings, no alerting, and no dead-letter handling for failed callbacks.

## Failure recovery today

Relay death leaves `calls.status='active'` until Twilio's status callback, or the slot expires after 2 h. `process-call` failure returns 500, which makes Twilio retry the callback (behaviour unverified). A callback failure after a successful call can leave the report missing or doubled.

## Staged plan (targets, each gated by load-test evidence)

| Stage              | Required before moving on                                                                                                                                                                                                              |
| ------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **1–5 concurrent** | Fix B1–B4, B9. Confirm WebSocket stability on Supabase for a 4-minute call. Real-phone smoke tests across 3 carriers. Slot TTL and heartbeat.                                                                                          |
| **10–25**          | Durable campaign queue with retries and a calling-window scheduler. Raise the tenant cap deliberately. Metrics: setup latency, first-audio latency, dropped calls. Confirm Twilio/Gemini (or alternative) account quotas in writing.   |
| **50–100**         | Move the relay out of Edge Functions to a horizontally scaled service if tests show limits. Pooled DB connections. Server-side aggregates for the dashboard. Backpressure and CPS pacing. Cost dashboards.                             |
| **1,000**          | Multi-region or multi-instance relay with sticky routing per call. Async tool path (queue plus cache for advisories/facilities). Partitioned `calls`/`reports` tables. Provider enterprise contracts with CPS guarantees. Chaos tests. |
| **10,000+**        | Not a tuning exercise. It requires carrier-grade arrangements, provider-side capacity commitments, a regional telephony topology and a rebuilt data plane. No claim possible from this codebase.                                       |

## Load-test strategy

1. Fake provider sockets (the existing mock Twilio/model can seed this) driven at ramping concurrency: measure relay CPU, memory, event-loop lag and sockets per instance.
2. Real-provider soak with internal numbers: 5, then 10 calls, 30 minutes.
3. Callback storm test: replay duplicate and out-of-order status and recording webhooks.
4. DB test: concurrent `reserve_outbound_call_slot` (the SQL harness `npm run test:trial-db` exists, not run today).
5. Pass criteria written first: p95 first-audio latency, call-drop rate, cost per completed call.
