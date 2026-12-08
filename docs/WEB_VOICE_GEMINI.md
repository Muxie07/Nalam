# Browser voice with Google Gemini Live

Since 2026-11-29 the browser voice demo uses the **Gemini Live API** by default: native audio
in and audio out from one model, with no separate speech-to-text or text-to-speech step. The
Deepgram Voice Agent remains as a fallback (`WEB_VOICE_PROVIDER=deepgram`). Its code, settings
and credentials are unchanged. Twilio and the phone relay are not touched.

## How it works

```
browser (mic 16 kHz PCM) ⇄ NALAM relay (web-voice-core.ts) ⇄ gemini-live-adapter.ts ⇄ Gemini Live (wss)
```

- `supabase/functions/_shared/gemini-live-adapter.ts` presents a Gemini Live session to the
  existing relay in the message shapes it already handles. The relay's sign-in, spoken
  consent, symptom saving, triage, urgent warning, `end_call` handling, session limits and
  storage are therefore shared with the Deepgram fallback rather than copied.
- `gemini-live-settings.ts` builds the session from the same conversation prompt, safety
  paragraphs and tools as Deepgram, plus a short voice-style and language section.
- Model: `gemini-3.8-live` is the stable Live model in Google's list. The key also has access to
  `gemini-3.1-flash-live-preview` (legacy) and `gemini-2.5-flash-native-audio-*`. Tamil (`ta`)
  is a supported Live language, and native-audio models detect the language themselves, so
  Tamil–English code-switching needs no setting.
- Tools are declared as JSON Schema (`parametersJsonSchema`). On 3.8 every tool blocks the reply
  until the result arrives, except `end_call`, which is non-blocking and answered `WHEN_IDLE`.
- Interruptions: Gemini's own voice activity detection (600 ms end-of-speech silence, 100 ms
  prefix padding, `START_OF_ACTIVITY_INTERRUPTS`). `interrupted` clears browser playback, and a
  tool call Gemini cancels because of an interruption is never answered.
- Reply check: if the caller finished speaking and Gemini produced nothing for 8 s, the adapter
  asks it once to reply. Live tests saw it stay silent after a short answer, about one turn in eight.

## Security

- The key is `GEMINI_API_KEY`, read only on the server: from the environment, or from
  `supabase/functions/.env` locally, where the existing key already was. It appears only in the
  server-to-Google WebSocket URL. Ephemeral tokens are not needed because the browser never
  connects to Google. It talks only to the NALAM relay, which checks the Supabase sign-in first.
- Verified in the real-browser run: the page contacted only the dashboard, the relay and the
  (fake) Supabase host, and no Google endpoint.
- The browser cannot choose the model, prompt, voice or tools.

## Voice

Seven voices recorded the same greeting through the live relay and were rated blind by an
audio-capable Gemini model (`gemini-3.5-flash`), on a 1–10 scale. This is model judgement,
not human listening. Please listen yourself before relying on it.

| Voice              | Tamil pronunciation | Youthful | Friendly | Reassuring | Natural |
| ------------------ | ------------------- | -------- | -------- | ---------- | ------- |
| **Leda** (default) | 9                   | 8        | 9        | 9          | 9       |
| Vindemiatrix       | 9                   | 8        | 9        | 8          | 9       |
| Aoede              | 9                   | 8        | 8        | 8          | 8       |
| Sulafat            | 9                   | 8        | 8        | 8          | 8       |
| Puck (male)        | 9                   | 7        | 8        | 8          | 8       |
| Achird (male)      | 8                   | 7        | 8        | 8          | 7       |
| Laomedeia          | 8                   | 7        | 8        | 8          | 7       |

Autonoe was rejected by the Live API. Change the voice with `WEB_VOICE_GEMINI_VOICE`.

## Live tests (real audio)

Caller speech was real audio: Tamil and English phrases synthesised with a different voice
(Deepgram `flux-gokul-ta`). It was streamed as a continuous 20 ms microphone feed through the
real relay to the real Gemini Live API. One further run used the real dashboard in Chromium with a
fake microphone device. About 50 sessions were run in total.

| Scenario                                                  | Result                                                                                                                        |
| --------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------- |
| Greeting, consent, area, wife with fever, advice, closing | Correct flow. Consent saved first, symptom record saved, triage `follow_up`. One question per turn, single closing.           |
| Nobody unwell                                             | Two prevention tips, closing.                                                                                                 |
| Danger sign (mother confused)                             | `flag_urgent` before speaking; hospital/108 advice; "this call alerts no one"; ended `urgent_handed_off` (after a prompt fix) |
| English caller                                            | Consent asked in English (after a fix); mostly English; occasional Tamil sentences remain                                     |
| Barge-in ("how does malaria spread?")                     | Playback cleared; question answered; flow resumed                                                                             |
| Refusal                                                   | Thanked; ended `declined`                                                                                                     |
| Real browser (Chromium)                                   | Provider shown, consent, hospital search, facility panel with Maps links, interruption, session ended by the agent            |

Timing: from the end of the caller's speech to the first agent audio, the median was **1.1–1.8 s**
across runs (worst 2.7 s, ignoring one 8 s case). With Deepgram it was about 2.6–3.6 s.

### Problems found and fixed during testing

1. **Symptom reports were rejected (an existing bug that also affected the Deepgram demo).**
   The tool schema requires only `consent_given`, but the shared validation also needs
   `anyone_with_fever` and `red_flag`. Models usually omit them, so the household report was not
   saved. The browser relay now derives missing flags from what the caller reported
   (`withDerivedFlags`), and the phone path is unchanged.
2. Agent transcripts were missing spaces between chunks. Fixed in the adapter.
3. Caller transcripts were in the wrong language (German, Turkish, Hindi). Fixed with the
   `['ta','en']` transcription hints. The model hears the audio itself; this affected only the
   stored text.
4. An English caller skipped the consent question, and a danger call ended as `completed`.
   Fixed with prompt rules.
5. The relay's English-switch signal was dropped for Gemini. It is now passed as context
   (`clientContent`, `turnComplete:false`).
6. Silence markers such as `<no speech>{pause}` appeared in transcripts. Now removed.

### Known limits

- English callers sometimes still get a Tamil sentence, because the prompt is mainly Tamil.
- Gemini occasionally does not answer a very short reply. The 8 s reply check covers this,
  with a delay.
- The caller's Tamil is transcribed in Tamil script even for English words ("கவர்மெண்ட்
  ஹாஸ்பிடல்"). The model understands it, but stored transcripts look this way.
- Tests used synthesised speech, not human voices in noisy rooms or on phone-quality microphones.

## Cost

Gemini 3.8 Live paid-tier list prices (Google, checked 2026-11-29): audio input $3 per 1M tokens
(about $0.005 per minute), audio output $12 per 1M (about $0.018 per minute), text input $0.75 per 1M.
The system prompt (about 4,000 tokens) is counted again on each turn. A two-minute call is
roughly **$0.05–0.08** on the paid tier; the free tier is free within its limits. Check actual
usage in Google AI Studio: this session's tests (about 50 short sessions) were billed to the
existing key.

## Other languages and Tamil records (2026-11-29)

- **Speaking:** Tamil (Tanglish) is the default. A caller may also speak English, Hindi, Telugu,
  Kannada or Malayalam. Gemini answers in the caller's language, and the whole rest of the call
  continues in it: consent, questions, advice, hospital details and closing. After two caller turns
  in another script, the relay also sends Gemini a language note (`followCallerLanguage` in
  `web-voice-core.ts`). Transcription hints cover all six languages.
- **Storing:** when the call ends, the part said after consent is translated into Tamil in **one
  request**, with the whole conversation as context (`transcript-translator.ts`), and then stored.
  - `content` holds the Tamil text; `original_content` keeps the words actually spoken;
    `source_language` and `translation_status` (`not_needed`, `translated` or `failed`) are
    recorded per line. See migration `202611290011_web_voice_turn_translation.sql`.
  - Tamil and Tanglish lines are not translated; an all-Tamil call costs nothing extra.
  - Models are tried in order: `gemini-3.5-flash`, `gemini-flash-latest`, then lighter models when
    a quota is reached. Garbled output (English letters inside a Tamil word, doubled vowel signs) is
    rejected and the line is retried with the next model. A line that cannot be translated is stored
    as spoken, marked `failed`; nothing is lost.
  - Nothing is translated during the call, so the voice never waits for it. The Tamil lines also
    appear under each line on the voice page before the session closes.
- **Consent:** if the model reports the caller agreed but skipped the separate consent step (seen
  in Hindi), the relay records the consent together with the report instead of rejecting it.
- **Live tests** (real Gemini; caller speech generated by a separate Gemini voice):
  - Hindi: whole call in Hindi, including the hospital search ("लगभग डेढ़ किलोमीटर").
  - Telugu: whole call in Telugu.
  - Malayalam: danger sign flagged, urgent advice given in Malayalam.
  - In all three, every line was stored in Tamil with the original kept.
  - Kannada: one agent sentence came out in Malayalam before the call settled into Kannada, because
    the caller's first word was too short to identify the language.
- **Limits:** a turn stored only at the end is lost if the server crashes mid-call. Translation
  quality depends on the model. Most lines read naturally, but check important records against
  `original_content`.
