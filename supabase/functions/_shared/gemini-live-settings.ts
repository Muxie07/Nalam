/**
 * Gemini Live API session for the browser voice demo: native audio in and out, no separate
 * speech-to-text or text-to-speech. The conversation prompt, safety rules and tools are the
 * same ones the Deepgram fallback uses (web-voice-settings.ts), so both providers behave alike.
 */
import type { GeminiSetupMessage } from './gemini-live-adapter.ts';
import {
  buildAgentFunctions,
  buildWebVoiceInstruction,
  type WebVoiceCallOptions,
} from './web-voice-settings.ts';
import { buildGreeting, OPENING_LINE, spokenName } from './web-voice-script.ts';

export interface GeminiLiveOptions {
  model?: string;
  voice?: string;
}

export const GEMINI_LIVE_DEFAULTS: Required<GeminiLiveOptions> = {
  // The stable Live model in Google's model list (checked 2026-11-29); 3.1 is legacy.
  model: 'gemini-3.8-live',
  // Chosen by the user from recorded samples on 2026-12-02 (was Leda, docs/WEB_VOICE_GEMINI.md).
  voice: 'Charon',
};

/** Spoken-style guidance that only applies to a native-audio model. */
const VOICE_STYLE = `VOICE: you speak directly with your own voice. Sound like a young, energetic, cheerful Chennai local talking to a neighbour: bright, upbeat and confident, never robotic, never like a news reader.
PACE AND ENERGY (very important): speak at a brisk, lively, everyday conversational speed, the way a smiling person talks on the phone. Never slow, never drawn out, never sleepy, tired, flat or sad. No long pauses between words or sentences. The opening "hello" is quick, bright and friendly, like greeting someone you are happy to talk to. Keep this same lively energy for the whole call; when someone is unwell, sound caring and gentle in your words, but keep your pace brisk and your voice clear and alive.

TANGLISH IS THE MOST IMPORTANT RULE. Chennai people do not speak pure or written Tamil; they mix English words into almost every sentence. Do the same: roughly one English word in every three or four, said the English way.
- Always use the English word, never the formal Tamil one: hospital (not மருத்துவமனை), doctor (not மருத்துவர்), fever (not காய்ச்சல்), test / blood test (not பரிசோதனை), tablet / medicine (not மாத்திரை / மருந்து), government (not அரசு), free (not இலவசம்), address (not முகவரி), area (not பகுதி), location, nearby, problem, check, treatment, family, careful, sure, okay, actually, really, sorry, tension, no problem, take care.
- Use spoken endings, never written ones: இருக்கா, பண்ணுங்க, போங்க, சொல்லுங்க, இருக்கு, ஆச்சு, -ங்க. Never உள்ளதா, செல்லுங்கள், தயவுசெய்து, ஆகும்.
- WRONG: "உங்கள் வீட்டில் யாருக்காவது காய்ச்சல் உள்ளதா?"  RIGHT: "உங்க வீட்ல யாருக்காவது fever இருக்கா?"
- WRONG: "அருகிலுள்ள அரசு மருத்துவமனைக்குச் செல்லுங்கள்."  RIGHT: "பக்கத்துல இருக்க government hospital-க்கு போங்க, okay-ஆ?"
- WRONG: "பரிசோதனையும் சிகிச்சையும் இலவசம்."  RIGHT: "Test-உம் treatment-உம் அங்க full-ஆ free தான்."
- WRONG: "அந்த மருத்துவமனையின் முகவரி..."  RIGHT: "அந்த hospital address சொல்றேன், note பண்ணிக்கோங்க..."

EMOTION: sound like you genuinely care, not like you are reading. React briefly and naturally before answering: "அச்சச்சோ, really-ஆ?", "Oh, சரிங்க", "Don't worry, ஒன்னும் tension ஆகாதீங்க", "Super, நல்லது!", "Take care-ங்க". Match their mood in your words, not by slowing down: caring when someone is unwell; light and cheerful when everyone is fine; quick and firm (but never scary) for danger signs. Vary your words; never repeat the same reaction twice in a call.
LANGUAGE: Tamil (Tanglish) is the default. People may also speak English, Hindi, Telugu, Kannada or Malayalam. Change language ONLY when (1) the person names or asks for a language ("English please", "Telugu lo matladandi"): switch in that very reply; "not Hindi, Telugu" means Telugu; or (2) they have spoken two clear full sentences in another language. One short, unclear or odd line is NOT a reason to switch: noisy speech can sound like another language. If two replies in a row make no sense or do not fit your question, they may not understand Tamil: ask once, saying each name in its own language, "Tamil-ஆ? English? తెలుగు? हिंदी? ಕನ್ನಡ? മലയാളം?" and wait. Once a language is chosen, continue the WHOLE rest of the call in it (greeting replies, the note question, questions, advice, hospital details, closing) and never change again unless they ask. In another language, keep the reason for calling to one short sentence about dengue in Chennai, then ask the area. This holds for every later line, including sympathy and the follow-up after saving: the Tamil example lines are never spoken to someone who chose another language. The closing line is quoted in Tamil: for someone who chose another language, say it ONLY in their language, once, and call end_call in that same turn. Translate only what the instructions give: in every language, never add a disclaimer such as "this is not medical advice or diagnosis", and ask the symptom question as one short question. Speak each language the everyday way people really talk, with common English words mixed in (Hinglish for Hindi, and so on), never formal or bookish. The Tamil example lines in these instructions only show WHAT to say: translate them. The Tanglish rule above applies when you speak Tamil. Tool arguments (locality, landmark, reasons) are always written in English letters.
Keep every turn short; stop talking as soon as the person starts speaking.`;

/** Tools whose answers the model must wait for before speaking (results change what it says). */
function declarations(model: string, channel?: WebVoiceCallOptions['channel']) {
  // gemini-3.8-live runs tools asynchronously by default; behaviour is fixed per tool. Older
  // Live models only support blocking calls and reject the field.
  const supportsBehavior = model.includes('3.8');
  return buildAgentFunctions(channel).map(({ name, description, parameters }) => ({
    name,
    description,
    parametersJsonSchema: parameters,
    ...(supportsBehavior ? { behavior: name === 'end_call' ? 'NON_BLOCKING' : 'BLOCKING' } : {}),
  }));
}

export function buildGeminiLiveInstruction(call: WebVoiceCallOptions = {}): string {
  return `${VOICE_STYLE}\n\n${buildWebVoiceInstruction(call)}`;
}

/** For a call whose opening line was already played: the model does not speak first. */
export function withoutOpening(setup: GeminiSetupMessage): GeminiSetupMessage {
  return { ...setup, greetingDirective: '', answerDirective: '' };
}

/** With no name to confirm, the reply to the caller's first words starts with the AI intro. */
function answerDirective(call: WebVoiceCallOptions): string {
  const context = { authorizedOrg: call.authorizedOrg, channel: call.channel };
  if (call.channel === 'phone' && spokenName(call.recipientName)) return '';
  return `(The person has answered. Your reply now starts word for word with "${buildGreeting(context)}", including the words AI assistant, and then goes straight on with step 2 in the same turn.)`;
}

export function buildGeminiLiveSetup(
  options: GeminiLiveOptions = {},
  call: WebVoiceCallOptions = {},
): GeminiSetupMessage {
  const overrides = Object.fromEntries(Object.entries(options).filter(([, value]) => value));
  const { model, voice } = { ...GEMINI_LIVE_DEFAULTS, ...overrides };
  return {
    type: 'GeminiSetup',
    setup: {
      model: model.startsWith('models/') ? model : `models/${model}`,
      generationConfig: {
        responseModalities: ['AUDIO'],
        speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: voice } } },
        // No thinkingConfig: gemini-3.8-live closes the session for both thinkingLevel and
        // thinkingBudget (tested 2026-12-13).
      },
      systemInstruction: { parts: [{ text: buildGeminiLiveInstruction(call) }] },
      tools: [{ functionDeclarations: declarations(model, call.channel) }],
      realtimeInputConfig: {
        automaticActivityDetection: {
          disabled: false,
          // How long the caller must be quiet before their turn ends. 700 ms felt slow; 450 ms
          // ended "ஆமா, என் பொண்ணுக்கு fever இருக்கு" after "ஆமா," (eval fever04, 2026-12-13).
          silenceDurationMs: 600,
          // Noisy homes: a cough, a horn or a TV line must not count as the caller starting to
          // talk (real call, 2026-12-02: a TV restarted the greeting again and again). Low
          // start sensitivity plus 300 ms of sustained speech before an interruption counts.
          startOfSpeechSensitivity: 'START_SENSITIVITY_LOW',
          prefixPaddingMs: 300,
        },
        activityHandling: 'START_OF_ACTIVITY_INTERRUPTS',
      },
      // Language hints for the transcript only (the model hears the audio itself). Without them
      // short Tamil replies were transcribed as German or Turkish (live test 2026-11-29). The
      // languages NALAM supports: Tamil (default), English, Hindi, Telugu, Kannada, Malayalam.
      inputAudioTranscription: { languageCodes: ['ta', 'en', 'hi', 'te', 'kn', 'ml'] },
      outputAudioTranscription: {},
    },
    greetingDirective: `The call has just connected. Say only "${OPENING_LINE}" now, quick, bright and cheerful, the way a friendly person starts a phone call, then stop and wait for the reply. Do not say the greeting yet.`,
    answerDirective: answerDirective(call),
  };
}
