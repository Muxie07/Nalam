# Deepgram language support: English, Hindi, Tamil, Telugu

Sources: Deepgram's own documentation and pricing page, read 2026-11-23. Nothing below has been tested. **Do not
claim any language works until it has been tested on real calls.** The reference `config.json` is English-only and was
not changed.

## What Deepgram documents

| Language      | Listening (STT)                                                                                                  | Speaking (TTS)                                                                                           |
| ------------- | ---------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------- |
| English       | `nova-3` (`en`, `en-US`, `en-IN` and others); Flux STT (`flux-general-en`, `flux-general-multi`)                 | Aura-2 (the reference uses `aura-2-thalia-en`); Flux TTS (`flux-alexis-en`, `flux-kit-en`)               |
| Hindi (`hi`)  | `nova-3` (monolingual and multilingual lists); `nova-2`; Flux STT multilingual (`flux-general-multi`, hint `hi`) | Flux TTS: `flux-anjali-hi`, `flux-rahul-hi`, `flux-shreya-hi` (not labelled Early Access). Not in Aura-2 |
| Tamil (`ta`)  | `nova-3` (monolingual and multilingual lists). Not in `nova-2` or Flux STT                                       | Flux TTS only, **Early Access**: `flux-kavya-ta`, `flux-gokul-ta`. Not in Aura-2                         |
| Telugu (`te`) | `nova-3` (monolingual and multilingual lists). Not in `nova-2` or Flux STT                                       | Flux TTS only, **Early Access**: `flux-sravani-te`, `flux-pavan-te`. Not in Aura-2                       |

Aura-2 speaks English, Spanish, German, French, Dutch, Italian and Japanese. For the Voice Agent, Tamil, Telugu and
Hindi speech therefore requires Flux TTS (`speak.provider.version: "v2"`, model string `flux-<voice>-<lang>`).

## Settings that would be needed (not applied)

For Voice Agent configuration per Deepgram's docs; the language is chosen by the model string for Flux TTS:

- Listening: `agent.listen.provider` with `type: "deepgram"`, `model: "nova-3"` and `language` set to `ta`, `te`, `hi` or `en`.
  Whether `multi` covers Tamil and Telugu inside the Voice Agent is not stated; use an explicit tag.
- Speaking: `agent.speak.provider` with `type: "deepgram"`, `version: "v2"` and the Flux model, for example `flux-kavya-ta`.
- `agent.language` is deprecated; the per-provider fields replace it.
- Flux TTS accepts mulaw at 8000 Hz, which matches Twilio. Compressed formats are rejected.

## Caveats from the docs

- **Early Access (Tamil, Telugu).** The only meaning Deepgram's docs give is that text normalisation is missing: numbers, dates
  and abbreviations are read as written, so text must be written out in words. Hindi has normalisation. Nothing says whether
  access must be requested, or whether limits or pricing differ.
- **Malayalam, Kannada, Bengali, Marathi:** Nova-3 lists them for listening; I found no Flux TTS voices for Malayalam. These
  are outside this request and untested.
- **Language of the thinking model.** The docs list the LLM providers but make no statement about Hindi, Tamil or Telugu
  quality. The agent's reasoning and wording quality in these languages is unknown.
- **Code-switching.** `language=multi` is described as code-switching; nothing in the pages I read covers Hinglish or
  Tanglish.
- **Accuracy.** Deepgram publishes headline Nova-3 improvements but no per-language error rates for Hindi, Tamil or Telugu.
- **Pricing (from deepgram.com/pricing).** Voice Agent Standard is listed at $0.075 per minute, which the page describes as
  covering speech-to-text, a managed language model and text-to-speech. It does not say whether Flux TTS falls under that
  rate; Flux TTS is separately listed at $0.045 per 1,000 characters. Confirm with Deepgram before budgeting.

## Test status

| Language | Listening tested | Speaking tested | Language switching tested | Native-speaker review |
| -------- | ---------------- | --------------- | ------------------------- | --------------------- |
| English  | not tested       | not tested      | n/a                       | not done              |
| Hindi    | not tested       | not tested      | not tested                | not done              |
| Tamil    | not tested       | not tested      | not tested                | not done              |
| Telugu   | not tested       | not tested      | not tested                | not done              |

## Test plan before any language is claimed

1. Per language, build a separate Settings message (listen language, Flux TTS voice) and run it through the bridge on a real call.
2. Scripted scenarios with native speakers over a real phone line: names, numbers and durations, negations, elderly speakers,
   emergency phrases, interruptions.
3. Record whether the agent heard correctly (transcript vs what was said), spoke intelligibly and naturally, handled numbers
   and dates (Early Access languages), and kept the language throughout.
4. Native-speaker review of the agent's wording before any citizen-facing use.
5. Record cost per minute from the actual Deepgram invoice.

Until then, the honest statement is: Deepgram documents these languages; NALAM has tested none of them.
