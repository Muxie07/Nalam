# Decisions

- **Architecture:** a phone-to-provider-to-thin-relay-to-live-model path, with handshake gates, model-owned conversation logic, exact-key tool lookup, and honest post-call analysis.
- **Mock-first operation:** no credentials are present. Development defaults to mock mode and fake contacts use invalid fixtures so no real person can be contacted.
- **Single audio model session:** the live path is Gemini Live over WebSocket, with hand-coded mu-law and PCM conversion in a small Supabase Edge Function helper; no speech-to-text/text-to-speech cascade is introduced.
- **Health safety:** sample advisories are visibly labeled and cannot be represented as current official outbreak facts. Emergency advice is fixed and conservative; the assistant does not diagnose or prescribe.
- **Data minimization:** operational records are tenant-scoped by `user_id`; recordings are opt-in and scheduled for deletion after configurable retention.
- **Frontend:** React, TypeScript, Vite, Tailwind CSS 4, and DaisyUI. Tests use Vitest and Playwright.
- **Runtime constraints:** Supabase Edge Functions target Deno; deterministic domain logic stays importable by Node tests where possible.
