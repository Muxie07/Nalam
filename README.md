# NALAM

NALAM is a mock-first, Tamil-first public-health calling and surveillance platform for Tamil Nadu health teams. A live call uses one Gemini Live audio session through a small Supabase Edge Function relay. The dashboard supports tenant-scoped contacts, campaigns, call review, urgent follow-up, advisory/facility records, surveillance signals, and settings.

## Local demo

```powershell
npm install
npm run dev
```

Open `http://localhost:5173` and enter the local demo. Import a CSV with `name,phone` and optional `district,ward,pincode,preferred_language,consent_to_call`. Demo data stays in browser memory. Starting a demo campaign never places a real call. The seed data is labeled sample and must not be presented as official guidance.

## Verification

```powershell
npm run verify
```

The verification script runs formatting, lint, strict TypeScript, unit and integration tests, one Playwright browser flow, and a production build.

## Live deployment

Read [docs/FINAL_REPORT.md](docs/FINAL_REPORT.md), [docs/GO_LIVE.md](docs/GO_LIVE.md), [docs/PRIVACY.md](docs/PRIVACY.md), and [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) before configuring credentials. Live outreach requires explicit call permission, 09:00–19:00 IST calling hours, a deployed Supabase project, Twilio, Gemini, verified official health data, and reviewed consent/privacy language.
