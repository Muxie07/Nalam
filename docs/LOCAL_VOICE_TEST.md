# Local browser voice test

This development-only path tests the NALAM Tamil voice prompt with Gemini Live in a browser. It opens a local Node WebSocket relay; it does not call Twilio, create campaign/call rows, write symptom reports, or send urgent notifications. The Twilio `outbound-call` and `media-stream` path remains separate and unchanged.

## Requirements and cost

- Current Chrome or Edge, a microphone, and the dashboard already running at `http://localhost:5173`.
- The local server reads `GEMINI_API_KEY` from its process environment or `supabase/functions/.env`. It checks the value's expected Gemini key format without showing it. If the page reports a missing/invalid key, update the server-side value and reload the page. The key is never read by Vite or sent to the browser. Do not add it under a `VITE_` name.
- The dashboard must be open on localhost and signed in if live dashboard mode is enabled. The local voice session itself does not call Supabase.
- The configured Live model defaults to `gemini-3.8-live`, matching the current server-side relay model setting. Set `GEMINI_MODEL` in the server environment or `supabase/functions/.env` only when intentionally using a different supported Live model.
- Google lists a free tier for Gemini 3.8 Live, but eligibility and remaining quota depend on the Google project and cannot be checked by NALAM. If paid Standard usage applies, Google's current listed audio prices are $0.005 per minute of audio input and $0.018 per minute of audio output. Gemini charges by token use and session context, so actual charges can vary; the app does not change billing plans or models. See [Gemini API pricing](https://ai.google.dev/gemini-api/docs/pricing) and [Live API billing guidance](https://ai.google.dev/gemini-api/docs/live-api/best-practices#pricing-billing).

The page shows this disclosure and requires an unchecked-by-default acknowledgement before the Start button becomes available. Every local voice session has a four-minute server-side limit.

## Start the app

Run these in separate terminals from the repository root:

```powershell
npm run dev
```

```powershell
npm run voice:test:server
```

Open [http://localhost:5173](http://localhost:5173), sign in as usual, then select **Voice test** in the sidebar. The local relay listens only on `127.0.0.1:8787` and accepts WebSocket connections from the localhost dashboard origin.

## Test a conversation

1. Confirm the status says the local backend and server-side Gemini key are ready.
2. Read the cost/privacy notice and select its acknowledgement checkbox.
3. Click **Start Voice Test** and allow microphone access.
4. Wait for **Listening** and the Tamil opening prompt, then answer naturally.
5. Watch the connection state and live transcript (if Gemini returns transcription events). Speak over the assistant to check interruption handling.
6. Click **Stop session** to close Gemini, release the microphone, stop scheduled audio, and clear the audio devices.

The local test prompt explicitly describes itself as a test and states that NALAM does not persist its audio or health answers. Advisory and facility tools report unavailable; symptom and urgent tools only return local simulation results. Avoid real patient information. A local urgent flag does not notify anyone; contact emergency services directly for a real emergency.

## Verification limits

Automated tests use the repository's fake Gemini WebSocket and do not open a paid Live API session, request a real microphone, or verify spoken Tamil quality. A successful build or mock relay test is not proof of a live Gemini account, microphone permissions, or audio hardware compatibility.
