# NALAM

# NALAM

NALAM is a mock-first, Tamil-first public-health calling and surveillance platform for Tamil Nadu health teams. It uses a single Gemini Live audio session per call through a thin Supabase Edge Function relay. The dashboard presents operational data and sample-only advisories/facilities; replace every sample record with verified official information before deployment.

## Local development

1. Run `npm install`.
2. Run `npm run dev`.
3. Run `npm run verify`.

`MOCK_MODE=true` is the default and requires no credentials. See [docs/GO_LIVE.md](docs/GO_LIVE.md) before configuring real telephony or model access. No real calls should be made from a development project.
