# NALAM: Tamil public-health voice agent

NALAM (நலம், "wellbeing") phones households on an ordinary phone line and holds a short,
natural conversation in spoken Tamil. It asks whether anyone at home has fever, recognises danger
signs and tells the family to go to a hospital or call 108 at once, and gives health staff a
structured report, saved only after the caller agrees.

**Live page with a recorded call:** [nalam-beta.vercel.app](https://nalam-beta.vercel.app)

> **Status: working prototype.** Tested on real phone calls to test numbers. It is not deployed
> for the public, and no government body has adopted or approved it. The danger-sign list and
> wording have not had a clinical review.

## What it does

- **One speech-to-speech model, not a chain.** Caller audio goes to Gemini Live and its spoken
  reply comes straight back. There is no speech-to-text → LLM → text-to-speech pipeline.
- **A thin relay** between Twilio and Gemini converts audio by hand (8 kHz mu-law ↔ 16/24 kHz PCM,
  no audio library), runs the tools and writes to the database. It runs on Google Cloud Run.
- **Conversation in the prompt, safety in code.** Nothing is saved without consent, a "yes" counts
  only if the caller actually answered, a refusal is recorded at once, fever days are saved only if
  the caller said them, and danger signs raise an urgent flag even if the model forgets to.
- **Dashboard** for health staff: call reports with colour-coded fever and emergency cells and Excel
  export, an urgent queue, an area map of fever signals for human review, a government hospital
  directory, and a browser voice demo.

## Results

| Measure                                              | Result                                                     |
| ---------------------------------------------------- | ---------------------------------------------------------- |
| Reply time on real phone calls                       | about 1.9 s typical (25 test calls, 138 replies, Dec 2026) |
| Fields saved correctly (30 scripted calls)           | 76/76                                                      |
| Danger signs flagged                                 | 9/9, with 0 false alarms in 21 other calls                 |
| Health data saved without consent                    | 0                                                          |
| Fields saved in street noise, before → after RNNoise | 21/33 → 33/33                                              |
| Automated tests                                      | 417 (unit, integration, Python, browser)                   |

The scripted calls use a second AI voice as the caller, so they measure the agent's logic, not real
callers. Details, the run-by-run history and trade-offs: [docs/CASE_STUDY.md](docs/CASE_STUDY.md).

## Architecture

```mermaid
flowchart LR
    Operator[Health staff] --> UI[React dashboard]
    UI -->|Auth, read/write| DB[(Supabase Postgres + RLS)]
    UI -->|Start consented call| Outbound[outbound-call function]
    Outbound -->|Calls API + signed stream| Twilio[Twilio Voice]
    Citizen[Citizen phone] <-->|Phone audio| Twilio
    Twilio <-->|8 kHz mu-law Media Stream| Relay[phone-stream relay on Cloud Run]
    Relay <-->|PCM audio + tool calls, one session| Gemini[Gemini Live]
    Relay -->|Checked tool results| DB
    DB --> UI
```

1. Staff start a call for contacts who agreed to be called. The server checks sign-in, calling
   hours and consent, and allows at most three active calls per account.
2. Twilio dials and opens a Media Stream to the relay. The relay refuses any stream without a valid
   signature and an unexpired token.
3. A recorded "Hello?" plays at once while a fresh Gemini Live session starts.
4. The agent says it is an AI, confirms the name, explains why it is calling, asks the area and
   asks permission to take a note. Only then does it ask about fever, days and symptoms.
5. Tool calls (`log_symptoms`, `flag_urgent`, `check_area`, `end_call` and others) are checked in
   code before anything is saved.
6. Calls are not recorded, except for test numbers listed in `DEMO_RECORD_NUMBERS`. The transcript
   is saved after consent.
7. An hourly job looks at the last 72 hours and shows an area as a signal for human review when it
   has at least 5 fever reports and a fever rate of at least 10%. It never calls it an outbreak.

More detail: [docs/PHONE_PATH.md](docs/PHONE_PATH.md), [docs/CLOUD_RUN.md](docs/CLOUD_RUN.md) and
[docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

## Technology

| Area      | Technologies                                                                     |
| --------- | -------------------------------------------------------------------------------- |
| Dashboard | React 19, TypeScript, Vite 7, Tailwind CSS 4, daisyUI, Leaflet + OpenStreetMap   |
| Backend   | Supabase Postgres with row-level security, Deno Edge Functions, Google Cloud Run |
| Voice     | Twilio Voice + Media Streams, Gemini Live API over WebSocket, RNNoise            |
| Testing   | Vitest, Playwright, PGlite, Python unittest, ESLint, Prettier                    |

## Repository layout

```text
apps/dashboard/        React dashboard
supabase/functions/    Edge Functions; the phone relay and shared code are in _shared/
supabase/migrations/   Postgres schema, row-level policies and scheduled jobs
scripts/eval/          Scripted-call evaluation against the real model
mock/                  Fake Twilio and model servers for tests
tests/                 Unit, integration and browser tests
docs/                  Architecture, decisions, privacy, deployment and results
portfolio/             The public project page
```

## Run it locally

Needs Node.js 20.19+ or 22.12+. No credentials are needed for the mock dashboard or the tests.

```powershell
npm ci
npm run verify
npm run dev
```

Open [http://localhost:5173](http://localhost:5173). The dashboard starts in mock mode; mock
campaigns never phone anyone. `npm run verify` runs formatting, lint, strict TypeScript, all tests
and the build.

The evaluation calls the real Gemini model and needs `GEMINI_API_KEY` (the free tier is enough):

```powershell
npm run eval
```

Real calls need Twilio, Gemini and Supabase credentials set as server secrets, never in source or
the browser. `.env.example` lists the variables; [docs/GO_LIVE.md](docs/GO_LIVE.md) and
[docs/CLOUD_RUN.md](docs/CLOUD_RUN.md) give the deployment steps. Phone calls stay off unless
`TELEPHONY_ENABLED=true`, and real calls cost money.

## Privacy

Health information is sensitive, and India's DPDP Act 2023 applies. Permission to call, to note
health details and to record are separate. Data is protected by row-level security, and keys stay
on the server. See [docs/PRIVACY.md](docs/PRIVACY.md). This design does not by itself establish
legal compliance or clinical suitability.

## Limitations

- Accuracy with many real callers has not been measured; the evaluation uses scripted AI callers.
- No clinical review of the danger-sign list or the advice yet.
- Three calls at a time per account by default (a setting, up to 100), with a durable call queue. A
  local load test puts one relay instance at 4 calls with RNNoise; nothing above 3 concurrent calls
  has been tried with real phones ([docs/SCALING.md](docs/SCALING.md)).
- Calls come from a non-Indian Twilio number, so people see a foreign caller ID.
- Another person's voice, such as a loud TV, cannot be removed from the line.
- The dashboard's Tamil has not yet been reviewed by health-department staff. Saved data (names,
  areas, reasons, transcripts) is shown as it was stored, in whatever language it was saved.

## Further reading

- [Case study: results and trade-offs](docs/CASE_STUDY.md)
- [Design decisions](docs/DECISIONS.md)
- [Phone path](docs/PHONE_PATH.md)
- [Cloud Run relay](docs/CLOUD_RUN.md)
- [Evaluation results](docs/EVAL_RESULTS.md)
- [Privacy](docs/PRIVACY.md)

There is no license file yet, so reuse and redistribution are not granted.
