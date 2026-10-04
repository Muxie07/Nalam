# Test coverage

`npm run verify` runs format check, ESLint, strict TypeScript, Vitest unit/integration suites, Playwright, and Vite production build.

| Prompt case                                                        | Coverage in this repository                                                                      |
| ------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------ |
| T1 speaks first and uses citizen name                              | Mock relay integration + prompt tests                                                            |
| T2 silence nudge                                                   | Mock relay integration                                                                           |
| T3 barge-in clear                                                  | Mock relay integration                                                                           |
| T4 symptoms persist and exact facility lookup                      | Health tool integration                                                                          |
| T5 urgent flag and handoff outcome                                 | Health-tool integration and relay lifecycle                                                      |
| T6 no advisory means no invented diseases                          | Advisory integration and prompt test                                                             |
| T7 declined consent stores no symptoms                             | Health-tool integration                                                                          |
| T8 abusive graceful end                                            | Relay lifecycle integration                                                                      |
| T9 time limit force-end                                            | Relay lifecycle integration                                                                      |
| T10 missing recording produces unavailable report and confidence 0 | Pure fallback report unit test; no live Twilio callback/database deployment is available locally |
| T11 invalid model key ends without silent connection               | Relay lifecycle integration                                                                      |
| T12 tenant isolation                                               | RLS migration/source assertion and pure ownership test; not a live two-user Supabase test        |
| Operator E2E                                                       | Playwright login → CSV import → mock batch → open honest call report                             |

Audio conversion unit tests cover mu-law known values, upsample/decimation lengths, 160-sample padding, and round-trip tolerance. Additional unit tests cover exact advisory/facility resolution, CSV validation and deduplication, cluster thresholds, call-hour/E.164 checks, signed callback verification, consent-only handling, and unavailable reports.

The local mock uses synthetic audio and a local fake model server. It does not test real telephony, Gemini behavior, the Supabase Auth provider, deployed RLS enforcement, Tamil speech quality, or production callback timing.
