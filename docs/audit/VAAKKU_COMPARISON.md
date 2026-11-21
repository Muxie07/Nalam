# VAAKKU_COMPARISON (addendum to the audit)

Scope: Gemini Live + Twilio only, as requested. Sources: the Vaakku project report (May 2026, text extracted from the PDF), the NALAM code, and Google/Twilio documentation fetched 2026-11-21. Nothing was run against live services. This addendum **corrects three earlier audit statements** (marked ⟲).

## What Vaakku proves, and what it does not

The report says the Twilio+Gemini Live design ran on real calls: several thousand pilot calls, and "tested against real telephones". It gives no model ID, no setup JSON, no Twilio account tier, and no VAD settings. Its code snippets cover the audio conversion, the greeting, the tools, the nudge and barge-in. Anything beyond that is not evidenced by the report.

## Differences from the version that worked

| Area | Vaakku (worked) | NALAM (never completed a live call) | Effect |
| --- | --- | --- | --- |
| Setup message | Audio response, voice, instruction, 2 tools | Same, **plus `enableAffectiveDialog: true` at setup level, always** (`relay-core.ts` `buildModelSetup`; the caller passes no options) | Google's capabilities page says affective dialog is "Removed in Gemini 3.8 Live (omit)". It is not in the documented setup fields. Whether Google rejects or ignores the field was not documented, but it is the most likely cause of a call that dies at `model.setup_complete`. |
| Silence nudge | Fires when the **model** goes quiet for 12 s: "You have gone silent. Respond to the caller…" | Resets on **every inbound caller frame**, and the text says "the caller has been silent" | The timer cannot expire on a live call. Reset only on model audio and tool activity, as Vaakku does. |
| First-audio gate | Logged explicitly | **Ends the call as failed after 3 s** (`firstAudioTimeoutMs`) | A slow first response (long Tamil prompt, cold connection) would kill a healthy call. |
| Recording | Started when the stream connects | Started after spoken consent, through a tool call → edge function → Twilio REST | More moving parts. Any failure in that chain ends the call (`consent_only` failure → `end('failed')`). |
| Tool path | Relay services tools itself | Relay → HTTP to another edge function with `verify_jwt = true` in `config.toml`, called with the service-role key | If the project's service key is not a JWT (newer `sb_secret_…` format), the gateway rejects every tool call. Unverified. Check which key the deployed project uses. |
| Account tier | A real working Twilio setup | Twilio **trial** was used for the failed attempt | Twilio's docs say `<Stream>` and recording are blocked on trial accounts, and that trial REST calls allow only `To`, a template URL and `statusCallback`. Media Streams cannot work on a trial account. |
| mu-law decode | `((mant<<1)+33)<<(exp+2)` | `(((mant<<3)+0x84)<<exp)-0x84` | NALAM's is the standard G.711 form. Vaakku's omits the bias subtraction. NALAM is fine here. |
| 24→8 kHz decimation | Take every 3rd sample, zero-pad to 160 | Identical | ⟲ Earlier I rated this a LOW/MEDIUM quality risk. Vaakku shipped the same code in the field, so it is LOW. |

## Corrections to the earlier audit

- ⟲ **R1 (model ID):** Google's models page does list `gemini-3.8-live` as the default Live model, so the ID is valid. What I should have flagged is the setup payload (above), not the ID.
- ⟲ **B1 reasoning:** the fix stands, but I overstated one point. Twilio's docs I read do not say frames arrive continuously during silence. The defect is that NALAM changed the nudge's meaning from "model silent" (Vaakku) to "caller silent", and resets it on inbound audio.
- ⟲ **B12:** downgraded to LOW as above.

## Verified facts that matter for Gemini Live + Twilio

- **Gemini endpoint:** `…v1beta.GenerativeService.BidiGenerateContent?key=…`. NALAM matches. Input is 16 kHz PCM, output 24 kHz, and audio-only sessions last up to about 15 minutes, so a 4-minute call is safe.
- **3.8 Live:** proactive audio is permanently on. `thinkingLevel` must be omitted. `behavior: BLOCKING` is supported. `realtimeInput.text` is accepted mid-session, so the "speak first" text works.
- **Languages:** Google lists Tamil, Hindi, Telugu, Malayalam, Kannada, Bengali and Marathi among its supported languages, but the page also says native-audio models choose the language automatically. Real speech quality remains untested.
- **Twilio:** `<Connect><Stream>` needs `wss` and no query string in the URL (NALAM complies). Default 1 call per second on the Calls API, while `outbound-call` fires 3 at once, so expect queuing or throttling. Outbound to India must come from a non-Indian number. Twilio requires recipient consent for commercial calls.

## Still unverified

Real audio quality, Tamil conversation quality, callback behaviour behind Supabase, and the service-key format on the deployed project.
