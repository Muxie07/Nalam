# Scaling NALAM beyond 3 concurrent calls

Status 2026-12-23. What was built and measured locally, and what each step to 25, 100 and 1,000
concurrent calls needs. **Every number below was measured on a laptop against fake Twilio and fake
Gemini servers. No real call, provider quota or Cloud Run instance was involved.**

## 1. Measured: calls per relay process

How: `npx tsx scripts/load-test/run.ts` (not part of `npm run verify`) starts the real
`supabase/functions/phone-stream/index.ts` under Deno 2.9.8, exactly as the Cloud Run container
runs it, behind a wrapper that redirects the Gemini socket to a local fake and refuses every other
outside request. N fake Twilio streams send 20 ms mu-law frames on a fixed clock; the caller talks
2 s of every 5 s (recorded Tamil speech from `voice-samples/` over a constant noise floor), the
fake Gemini streams 2 s of 24 kHz agent audio in 40 ms chunks every 5 s and sends transcripts.
Calls start 150 ms apart; each level is measured for 30 s after a 4 s settle. Raw results:
`scripts/load-test/results/2026-12-23-*.json`.

Machine: AMD Ryzen 7 5800HS laptop (8 cores / 16 threads), Windows 11, Node 22 harness on the
same machine. "Pinned" runs restrict the relay process to one logical core (closest to a 1 vCPU
Cloud Run instance); "unpinned" lets it use all 16. **This is not a cloud vCPU.** A Cloud Run vCPU
may be slower than one Ryzen core, and other work (including other agents) shared this laptop.

### Pinned to one core

| RNNoise | Calls | Relay CPU (% of 1 core) | RSS MB | Event-queue delay p99 / max (ms) | Agent audio latency p50 / p99 (ms) | Agent frames > 20 ms late | Caller audio delivered | First audio p50 / max (ms) | Dropped streams |
| ------- | ----: | ----------------------: | -----: | -------------------------------: | ---------------------------------: | ------------------------: | ---------------------: | -------------------------: | --------------: |
| off     |     1 |                     2.6 |     56 |                        0.3 / 0.7 |                             1 / 12 |                      0.4% |                   100% |                    15 / 15 |               0 |
| off     |     4 |                     3.7 |     60 |                        0.3 / 1.3 |                              1 / 2 |                        0% |                   100% |                      2 / 2 |               0 |
| off     |     8 |                     7.9 |     66 |                        0.4 / 0.7 |                              1 / 2 |                        0% |                   100% |                      1 / 2 |               0 |
| off     |    16 |                     9.3 |     75 |                        0.2 / 0.8 |                              1 / 3 |                      0.2% |                   100% |                      1 / 2 |               0 |
| off     |    32 |                    12.7 |     95 |                        0.8 / 8.3 |                              2 / 6 |                      0.2% |                   100% |                      1 / 4 |               0 |
| off     |    48 |                    20.3 |    133 |                        1.6 / 4.4 |                              2 / 8 |                        0% |                   100% |                     1 / 26 |               0 |
| off     |    64 |                    28.7 |    140 |                        3.0 / 7.0 |                              3 / 9 |                        0% |                   100% |                     1 / 37 |               0 |
| rnnoise |     1 |                    24.4 |     87 |                        0.3 / 4.2 |                              3 / 5 |                        0% |                   100% |                    15 / 15 |               0 |
| rnnoise |     2 |                    29.8 |     85 |                        4.2 / 8.4 |                             5 / 10 |                      0.4% |                   100% |                      4 / 4 |               0 |
| rnnoise |     4 |                    56.0 |     90 |                      13.1 / 22.6 |                             7 / 23 |                      2.6% |                   100% |                     6 / 10 |               0 |
| rnnoise |     6 |                    85.5 |    104 |                       31 / 4,546 |                        20 / 11,806 |                       48% |                   100% |                      1 / 2 |               0 |
| rnnoise |     8 |                    93.1 |    170 |                  11,009 / 11,009 |                    14,101 / 26,587 |                      100% |                    89% |                     2 / 72 |               1 |
| rnnoise |    10 |                    92.5 |    172 |                  20,081 / 20,081 |                    22,108 / 48,828 |                      100% |                    66% |                 9 / 27,092 |               3 |
| rnnoise |    16 |                      96 |    163 |                  10,734 / 10,734 |                          522 / 567 |                      100% |                     3% |                34 / 36,114 |              15 |

(The 1-call RNNoise row includes loading the RNNoise WASM; from 2 calls on it costs ~14% of a
core per call. The 12-call RNNoise row is omitted: the relay was still draining the backlog of the
10-call level and 8 of 12 streams dropped. Pinned 2-call "off" had one 425 ms stall, most likely
from other processes on core 0; it did not recur at higher levels.)

### Unpinned (16 logical cores available)

| RNNoise | Calls | Relay CPU (% of 1 core) | Event-queue delay p99 (ms) | Agent audio p99 (ms) | Late frames | Delivered | Dropped |
| ------- | ----: | ----------------------: | -------------------------: | -------------------: | ----------: | --------: | ------: |
| off     |    32 |                    13.2 |                       0.14 |                    3 |          0% |      100% |       0 |
| rnnoise |     4 |                    56.9 |                       10.1 |                   16 |        0.4% |      100% |       0 |
| rnnoise |     8 |                    99.4 |                     10,112 |               31,406 |        100% |       99% |       1 |

More cores do not help: RNNoise runs on the relay's single JavaScript thread, so one relay process
saturates one core at ~7 calls whatever the machine has.

Metric notes: _event-queue delay_ is how long a message posted to the relay's own task queue
waits, i.e. how late a Twilio frame would be handled (the timer-based lag is also in the JSON but
is dominated by Windows' 15.6 ms timer resolution). _Agent audio latency_ is fake Gemini chunk
sent → Twilio media received. _First audio_ is Twilio `start` → the recorded "Hello?" frame.
Caller speech onset (first loud frame → loud audio at Gemini) stayed at 110–170 ms p95 at every
healthy level; that is the noise gate and 40 ms batching, not load.

### What it means

| Mode                                | Safe calls per relay process (≈ per vCPU) | Basis                                                                                        |
| ----------------------------------- | ----------------------------------------: | -------------------------------------------------------------------------------------------- |
| RNNoise on (production since 12-09) |                                     **4** | 56% CPU, p99 13 ms queue delay, p99 23 ms agent audio. 6 calls already gave 4–12 s stalls.   |
| RNNoise off                         |                                    **40** | 64 calls used 29% of a core with no late frames; 40 leaves headroom for what the fake omits. |

The fakes omit real tool calls (database writes, the hospital finder), the post-call Tamil
translation (refused here) and TLS to Google and Twilio. Those add per-call work, so the "off"
figure is set well under the measured 64.

**Recommended Cloud Run settings (RNNoise on):** keep `--cpu 1 --memory 512Mi --concurrency 4`
(the current deployment is confirmed, not changed), `--timeout 600`, and size
`--max-instances = ceil(peak calls / 4)` plus one spare. Set `--min-instances 1` during calling
hours to avoid the 1–3 s cold start before "Hello?". If a staging soak on real Cloud Run shows
CPU above ~70% at 4 calls, drop to `--concurrency 3`. A larger `--cpu` does not raise capacity
per instance until RNNoise moves to worker threads (one per vCPU), which is the main code change
for stage 3. With RNNoise off: `--concurrency 40 --cpu 1 --memory 512Mi`.

## 2. The call queue (migration `202612230015_call_queue.sql`)

Before: `outbound-call` dialled at most 3 contacts per operator and returned the rest as
"pending"; the dashboard left them selected for the operator to retry by hand.

Now:

| Piece                           | What it does                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| ------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `settings.max_concurrent_calls` | Per-operator cap, default **3**, check constraint **1–100**. Read by both `reserve_outbound_call_slot` (unchanged signature, still used by `trial-outbound`) and the queue.                                                                                                                                                                                                                                                                                           |
| `call_jobs` table               | One row per contact to call: `queued → dialing → in_call → done / failed / cancelled`, `attempts`, `max_attempts` (default 3, max 5), `next_attempt_at`, `call_id`, `last_error`. A partial unique index allows **one open job per contact**. RLS: owners read; owners may delete jobs not on the line; all writes go through service-role functions.                                                                                                                 |
| `enqueue_call_jobs`             | Adds only consented, non-sample contacts of that operator. A contact with an open job is reported, not queued twice.                                                                                                                                                                                                                                                                                                                                                  |
| `claim_call_jobs`               | Per operator: takes the **same advisory lock** as `reserve_outbound_call_slot`, expires dead slots, settles orphaned jobs, cancels jobs whose contact withdrew consent, then selects ready jobs `FOR UPDATE SKIP LOCKED` up to the free slots, skipping contacts with an active call. For each it inserts the `calls` row (status `active`) and the slot in the same transaction, so the cap, the `calls_one_active_per_contact` index and the queue cannot disagree. |
| Trigger `calls_settle_call_job` | When a call leaves `active`: `completed`, any consent answer, an outcome, or an urgent flag → `done` (never called again automatically). `no_answer` (includes busy and cancelled) or `failed` → queued again after 5, 10, 20 … min (cap 60), until `max_attempts` → `failed`.                                                                                                                                                                                        |
| `record_call_job_error`         | Permanent Twilio errors (invalid or opted-out number, account restriction) stop the job at once; others are retried within the bound.                                                                                                                                                                                                                                                                                                                                 |
| `call-dispatcher` Edge Function | Service key only. Does nothing unless `TELEPHONY_ENABLED=true`, `MOCK_MODE=false` and inside calling hours (IST, `CALL_WINDOW_START/END`). Claims up to `DISPATCH_BATCH_LIMIT` (25) and spaces Twilio requests to `TWILIO_CALLS_PER_SECOND` (default 1).                                                                                                                                                                                                              |
| Scheduling (`202612230016`)     | pg_cron runs the dispatcher every minute (skipped when nothing waits), and `call-status` wakes it whenever a call ends and frees a slot.                                                                                                                                                                                                                                                                                                                              |
| `outbound-call`                 | Validates and enqueues up to 200 contacts per request, dials the first ≤10 claimable at once, returns `queued_contact_ids`. Mock mode and the telephony-off gate are unchanged.                                                                                                                                                                                                                                                                                       |
| Slot heartbeat                  | Queued calls' slots start at call time limit + 3 min (7 min at the default 240 s), instead of limit + 10 min (old outbound-call) or 2 h (migration default). The relay calls `heartbeat_outbound_call_slot` every 45 s, setting expiry to now + 150 s; it never revives an expired slot or extends an ended call. A dead relay frees its slot within ~150 s.                                                                                                          |

Tests: `tests/integration/call-queue-db.test.ts` (21 cases on PGlite with every migration
applied: cap default and changes, racing dispatchers, one job and one call per contact, consent
withdrawal, retries and backoff, permanent errors, orphan recovery, slot expiry, heartbeat, RLS),
`tests/unit/call-dispatch.test.ts` (calling hours, CPS spacing, provider error handling, heartbeat
timers) and `tests/integration/outbound-call-queue.test.ts`.

**Not verified:** PGlite has one connection, so racing dispatchers run one after another. True
lock contention between sessions (one dispatcher skipping a row another holds) needs a
multi-connection Postgres (local Supabase stack or staging). The migrations,
the functions and the relay were deployed on 2026-12-29: the every-minute pg_cron job runs, the
dispatcher answers the database's own request (200, nothing queued) and refuses one without the
service key. Real queued calls, retries, the `call-status` wake-up and heartbeats from a live call
are still untested.

## 3. Staged plan

Provider facts as of 2026-12-23, from the sources linked; re-check before acting on them.

- Twilio places calls to India only from non-Indian numbers (people see a foreign caller ID).
  TRAI reserves the **1600** number series for government and BFSI service calls
  ([TRAI direction, 19 Nov 2025](https://www.trai.gov.in/sites/default/files/2025-11/Direction_19112025_0.pdf)),
  which a state health department would use through an Indian operator, not Twilio.
- Twilio's default is **1 call per second** per account, self-serve up to 15
  ([Twilio CPS](https://www.twilio.com/docs/glossary/cps)).
- Cloud Run: default 100 instances per region, up to 1,000 concurrent requests per instance,
  request timeout up to 60 min ([Cloud Run quotas](https://docs.cloud.google.com/run/quotas)).
- Gemini Live (`gemini-live-1`): free tier 5 concurrent sessions and 20 requests per day; Tier 1
  100 concurrent sessions ([AI Studio rate limits](https://aistudio.google.com/docs/rate-limits)).
  The free tier cannot carry even stage 1 for a working day.

| Stage      | Cap setting                       | Cloud Run (RNNoise on)                                                                                                                                                                              | Provider quotas                                                                                                                                                                                    | Telephony                                                                                                                | Database and dashboard                                                                                                                                                                                                   | Must be proven first                                                                                                                                       |
| ---------- | --------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Now: 3** | `max_concurrent_calls = 3`        | 1 vCPU, `--concurrency 4`, 0–3 instances (as deployed)                                                                                                                                              | Twilio 1 CPS is ample. Gemini free tier (5 sessions, 20 requests/day) is already too small for a working day.                                                                                      | Twilio, non-Indian caller ID.                                                                                            | As is.                                                                                                                                                                                                                   | Apply 0015/0016 on a staging project; one real call shows the heartbeat (`slot.heartbeat_*` absent from logs) and the queue fills a freed slot.            |
| **25**     | 25 for the pilot operator         | `--max-instances 8`, `--min-instances 1` in calling hours (7 busy + 1 spare)                                                                                                                        | Gemini **Tier 1** (100 sessions) at least. Twilio 1 CPS fills 25 lines in ~25 s; ~0.1 CPS steady at 4-minute calls. Confirm both limits and spend caps in writing.                                 | Start procurement of an Indian provider on the TRAI 1600 series (government use); lead times are long.                   | Unchanged; PostgREST handles 25 calls of tool writes. Dispatcher every minute plus wake-up.                                                                                                                              | Real-provider soak: 5, 10, then 25 calls for 30 min each. Pass: p95 first audio < 1.5 s, drop rate < 1%, cost per completed call recorded.                 |
| **100**    | per-operator caps summing to 100  | `--max-instances 30`, `--min-instances 3`                                                                                                                                                           | Gemini above Tier 1 (100 sessions is the whole ceiling; ask for ≥ 130 with headroom for the post-call translation requests). Twilio CPS raised to ~5 (self-serve up to 15) so retries do not wait. | Move to the Indian provider (1600-series caller ID, SIP or media streams into the same relay). Twilio stays as fallback. | Server-side dashboard aggregates (KPIs, top symptoms, surveillance as SQL views or RPCs instead of 500/300-row client loads). Supavisor pooling for any direct connections. Alerts on drop rate and first-audio latency. | Callback storm test (duplicate and out-of-order status webhooks). Multi-connection Postgres test of concurrent `claim_call_jobs` (SKIP LOCKED contention). |
| **1,000**  | raise the 100 check via migration | 250 one-vCPU instances exceeds the default 100 per region: request a quota increase, or move RNNoise to worker threads on 4-vCPU instances (~16 calls each, **unmeasured**), and/or a second region | Gemini enterprise / Vertex AI capacity with a written concurrent-session commitment, plus a fallback voice path. Telephony CPS ≥ 20 at the carrier.                                                | Carrier-grade SIP trunks with CPS and concurrency in contract; media close to the relay region.                          | Partition `calls` and `call_reports` by month; dispatcher every 10 s (pg_cron seconds) or a dedicated worker; cache advisories and facilities; async tool path.                                                          | Chaos tests (kill relay instances mid-call: slots free in ≤ 150 s, jobs retry), and a 1-hour soak at 1,000.                                                |

Beyond 1,000 the earlier assessment stands: carrier-grade arrangements and a rebuilt data plane,
not tuning.

## 4. Deploying the queue (done on the linked project on 2026-12-29; steps for a new project)

1. Apply `202612230015_call_queue.sql` and `202612230016_schedule_call_dispatcher.sql` to a
   staging project first (`supabase db push` against staging). 0016 needs pg_cron, pg_net and the
   two Vault secrets already used by compute-clusters.
2. Deploy `call-dispatcher`, `outbound-call`, `call-status` and the relay (Cloud Run image and the
   Supabase fallback `phone-stream`), so every relay sends heartbeats before slots get the shorter
   lifetime. A relay without heartbeats (the older Deepgram bridge) still works: its slot lasts the
   call time limit + 3 min.
3. Optional settings: `TWILIO_CALLS_PER_SECOND` (default 1), `DISPATCH_BATCH_LIMIT` (default 25).
4. Raise the cap per operator only after the stage's proof: `update settings set
max_concurrent_calls = 25 where user_id = '…';`
