# NALAM implementation report

## Delivered

NALAM is a mock-first, Tamil-first public-health calling and surveillance prototype for Tamil Nadu health teams. The Vaakku project report supplied with the request informed the phone-to-live-model architecture, handshake gates, exact-key lookup, fresh model sessions, and honest post-call analysis pattern. Its election use case and pilot results were not carried into this health product.

- A React/TypeScript operator dashboard for contacts and CSV import, campaigns, call review, urgent follow-up, advisories, facilities, surveillance signals, and settings.
- Supabase migrations and tenant-scoped RLS policies, with administrator-only advisory and facility changes based on trusted `app_metadata.role` claims.
- Supabase Edge Functions for consent-aware outbound calls, Twilio media relay and callbacks, Gemini Live, exact advisory/facility lookup, health tools, post-call reports, cluster review signals, and recording purge.
- Separate call, recording, and household-health consent gates. Recording begins only after affirmative spoken consent is persisted.
- A database-backed limit of three active outbound call slots per tenant. Contacts that exceed current capacity stay selected in the dashboard for an operator to retry; there is no durable queue yet.
- Local mocks and synthetic fixtures. Mock campaigns stay in browser memory and never place calls.
- Separate browser voice-test and Twilio Trial Gather implementations. Trial Gather state is encrypted and callback turns use database-backed idempotency metadata; trial-account custom outbound URL compatibility is not established and the current trial request was rejected by Twilio's restricted-parameter response.
- Architecture, privacy, test coverage, and go-live guidance in this `docs` directory.

The assistant is instructed not to diagnose or prescribe. Emergency language is fixed and conservative, and surveillance output is a signal for human review rather than a confirmed outbreak.

## Verification

`npm run verify` completed successfully during the 2026-11-19 cleanup audit:

| Check                                   |                       Result |
| --------------------------------------- | ---------------------------: |
| Prettier, ESLint, and strict TypeScript |                       Passed |
| Unit tests                              |                    37 passed |
| Integration tests                       |                    48 passed |
| Playwright operator workflow            |                     1 passed |
| Vite production build                   | Passed (chunk-size advisory) |

The operator workflow imports contacts, starts a mock campaign, and opens a call report. The test matrix in [TEST_CASES.md](TEST_CASES.md) maps the requested conversation cases to their coverage and records which checks are source-level only.

## Deployment status and remaining validation

Earlier project notes reported that, on 2026-10-04, six migrations and 12 Edge Functions were deployed to the user's Supabase project. The user later reported deployment of Trial Mode. This cleanup did not verify the hosted project, migration ledger, deployed function versions, or secrets. A Twilio Trial Mode request has since returned a restricted-parameters HTTP 400; no follow-up call was made.

Twilio call delivery, Gemini Live audio, callback timing, Tamil voice quality, and production RLS behavior remain unverified. Before a real test call, configure the local dashboard's `.env.local` with the project's URL and publishable key, sign in with an operator account, and use an internal test phone during the permitted calling window.

Latest local database verification was not available: `npm run test:trial-db` exited because the local Supabase status environment could not be read. It printed no credentials. The SQL test suite must be rerun after the local Supabase stack and supported CLI status access are available.

Before any real outreach:

1. Verify tenant policies with two operator accounts in the deployed project.
2. Test the full consent and recording lifecycle using an internal test phone, including declined consent, signed callbacks, post-call failure handling, retention deletion, and the three-call cap under concurrent requests.
3. Replace sample health data with current official sources and have qualified Tamil-speaking health staff review speech, health, and emergency wording.
4. Review the citizen notice, legal basis, operator roles, retention periods, and deletion process with appropriate privacy/legal counsel.

The dashboard has partial English/Tamil labels and is not fully translated. The app does not provide self-service erasure or a durable retry queue. Symptom and report records have no automated expiry in this build. See [GO_LIVE.md](GO_LIVE.md) and [PRIVACY.md](PRIVACY.md) for operational details. These docs do not assert legal compliance or clinical suitability.
