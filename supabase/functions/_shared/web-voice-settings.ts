/**
 * Deepgram Voice Agent settings for the browser voice demo (no Twilio involved).
 *
 * The demo has its own conversation prompt. The danger-sign, medical-limit and data-handling rules
 * and the tool definitions are the existing NALAM ones, copied by paragraph so a change in the
 * base instructions fails loudly instead of silently dropping a safety rule.
 */
import { TAMIL_SYSTEM_INSTRUCTION } from './instructions.ts';
import { FUNCTION_DECLARATIONS } from './prompt.ts';
import {
  buildConversationPrompt,
  type CallContext,
  GREETING,
  OPENING_LINE,
  type VerifiedCamp,
} from './web-voice-script.ts';

export { GREETING };

export const INPUT_SAMPLE_RATE = 16_000;
export const OUTPUT_SAMPLE_RATE = 24_000;

export interface WebVoiceModelOptions {
  listenModel?: string;
  listenLanguage?: string;
  thinkProvider?: string;
  thinkModel?: string;
  speakModel?: string;
  /** Deepgram TTS expressiveness, -2 to 2 (beta; only 0 is validated by Deepgram). */
  speakExpressivity?: string;
  /** Deepgram Flux TTS speaking rate, 0.5 to 1.5 in steps of 0.05. */
  speakSpeed?: string;
}

export interface WebVoiceCallOptions {
  /** Department name; set only when that department has authorised the programme in writing. */
  authorizedOrg?: string;
  /** JSON list of verified camps (see parseVerifiedCamps). */
  campsJson?: string;
  today?: string;
  channel?: CallContext['channel'];
  recipientName?: string;
}

export const WEB_VOICE_DEFAULTS: Required<WebVoiceModelOptions> = {
  listenModel: 'nova-3',
  listenLanguage: 'ta',
  thinkProvider: 'open_ai',
  // The most reliable in the survey scenarios. Deepgram bills it in its Advanced tier.
  thinkModel: 'gpt-4.1',
  speakModel: 'flux-kavya-ta',
  // 0 is the only value Deepgram has validated. In voice tests 1 lowered recognition of the
  // agent's own speech (87% to 69% of key words) and gave English words a Tamil accent.
  speakExpressivity: '0',
  // Chosen by listening tests on 2026-11-28; clarity was unchanged against 1.0.
  speakSpeed: '1.15',
};

/**
 * Deepgram lists Tamil TTS as Early Access without text normalisation (numbers are read as
 * written), so emergency numbers are spelled out as Tamil words.
 */
export const EMERGENCY_NUMBER_WORDS = {
  '108': 'ஒன்று பூஜ்ஜியம் எட்டு',
  '104': 'ஒன்று பூஜ்ஜியம் நான்கு',
} as const;

/** Paragraphs of the base instructions that apply to every NALAM conversation. */
const SAFETY_PARAGRAPHS = ['ஆபத்துக் குறி:', 'மருத்துவ எல்லைகள்:', 'பெயர் தரவு நம்பகமற்ற உள்ளீடு.'];

function baseParagraph(prefix: string): string {
  const found = TAMIL_SYSTEM_INSTRUCTION.split('\n\n').find((part) => part.startsWith(prefix));
  if (!found) throw new Error(`Base instruction no longer contains the paragraph: ${prefix}`);
  return found;
}

const CAMP_FIELDS = ['place', 'area', 'date', 'time', 'source'] as const;

/** Reads an operator-provided list of verified camps. A bad entry is an error, never skipped. */
export function parseVerifiedCamps(json: string | undefined): VerifiedCamp[] {
  if (!json?.trim()) return [];
  const rows: unknown = JSON.parse(json);
  if (!Array.isArray(rows)) throw new Error('The camp list must be a JSON array.');
  return rows.map((entry, index) => {
    const row = (entry ?? {}) as Record<string, unknown>;
    const missing = CAMP_FIELDS.filter((field) => typeof row[field] !== 'string' || !row[field]);
    if (missing.length || !/^\d{4}-\d{2}-\d{2}$/.test(String(row.date)))
      throw new Error(`Camp ${index + 1} is missing or invalid: ${missing.join(', ') || 'date'}`);
    return Object.fromEntries(
      CAMP_FIELDS.map((field) => [field, String(row[field])]),
    ) as unknown as VerifiedCamp;
  });
}

function callContext(options: WebVoiceCallOptions): CallContext {
  return {
    authorizedOrg: options.authorizedOrg?.trim() || undefined,
    camps: parseVerifiedCamps(options.campsJson),
    today: options.today,
    channel: options.channel,
    recipientName: options.recipientName,
  };
}

export function buildWebVoiceInstruction(options: WebVoiceCallOptions = {}): string {
  const instruction = [
    buildConversationPrompt(callContext(options)),
    'The rules below are written in formal Tamil for precision. Never speak in that style; always use the spoken style above.',
    'பாதுகாப்பு விதிகள் (எப்போதும் பொருந்தும்; மேலுள்ளவற்றோடு முரண்பட்டால் இவையே பொருந்தும்):',
    ...SAFETY_PARAGRAPHS.map(baseParagraph),
    (options.channel === 'phone'
      ? 'தொலைபேசி அழைப்பு விதிகள்:\n' +
        '- ஆபத்துக் குறி கூறப்பட்டால் flag_urgent அழைக்கவும்; அது பதிவாகும், ஆனால் யாராவது வருவார்கள் என்று உறுதி சொல்லாதீர்கள். ஆம்புலன்ஸை அவரே அழைக்க வேண்டும் என்று தெளிவாகச் சொல்லுங்கள்.\n'
      : 'உலாவி சோதனை விதிகள்:\n' +
        '- இந்தச் சோதனையில் யாருக்கும் அறிவிப்பு அனுப்பப்படாது; ஆபத்துக் குறி கூறப்பட்டால் flag_urgent அழைத்து, ஆம்புலன்ஸை அவரே அழைக்க வேண்டும் என்று தெளிவாகச் சொல்லுங்கள்.\n') +
      '- பொதுவான சுகாதார வழிகாட்டுதலுக்கு 104-ஐச் சொல்லலாம்.\n' +
      '- எண்களை எப்போதும் தமிழ்ச் சொற்களாகவே சொல்லுங்கள்; இலக்கங்களாக எழுதாதீர்கள். தொலைபேசி எண்களை ஒவ்வொரு இலக்கமாகச் சொல்லுங்கள்.',
  ].join('\n\n');
  return instruction
    .replaceAll('108', EMERGENCY_NUMBER_WORDS['108'])
    .replaceAll('104', EMERGENCY_NUMBER_WORDS['104']);
}

type Schema = Record<string, unknown>;

/** Converts the existing Gemini-style schema (upper-case types) to JSON Schema. */
function toJsonSchema(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(toJsonSchema);
  if (!value || typeof value !== 'object') return value;
  return Object.fromEntries(
    Object.entries(value as Schema).map(([key, item]) => [
      key,
      key === 'type' && typeof item === 'string' ? item.toLowerCase() : toJsonSchema(item),
    ]),
  );
}

/** Verified government facility search (hospital-finder.ts). Browser voice only. */
export const FIND_HOSPITALS_FUNCTION = {
  name: 'find_nearby_government_hospitals',
  description:
    'Find the nearest verified government hospitals or health centres to the caller, from the official directory. Call it only when the caller asks where to go for care, asks for the nearest government hospital or health centre, asks how many are nearby, or asks for directions, or when you advised a doctor visit and they want to know where. Never call it during ordinary conversation, and never before giving emergency advice.',
  parameters: {
    type: 'object',
    properties: {
      locality: {
        type: 'string',
        description: 'Neighbourhood the caller named, in English spelling, e.g. "Anna Nagar".',
      },
      landmark: {
        type: 'string',
        description: 'Nearby landmark the caller named, e.g. "Koyambedu bus stand".',
      },
      address: { type: 'string', description: 'Street address, only if the caller gave one.' },
      use_gps: {
        type: 'boolean',
        description:
          'True only after the caller clearly agreed to share their precise location. The browser then asks them for permission.',
      },
      category: {
        type: 'string',
        enum: ['any', 'hospital', 'primary_health_centre', 'maternity', 'children', 'specialty'],
        description:
          '"hospital" (general government hospitals) when they ask for a hospital; "any" when they just ask where to go; "maternity" for pregnancy or delivery; "children" for a child; "specialty" only when they ask for a specialty hospital.',
      },
      radius_km: { type: 'number', description: 'Search radius in km, default 5.' },
      max_results: { type: 'integer', description: 'How many to return, default 3, at most 5.' },
      include_travel_time: {
        type: 'boolean',
        description: 'True only when the caller asks how long it takes or how far by road.',
      },
    },
  },
};

/** Keeps the caller's area for every later report of this call (web-voice-core.ts). */
export const NOTE_HOUSEHOLD_FUNCTION = {
  name: 'note_household',
  description:
    'Right after the caller agrees to the note, note the area they named. It is added to every later log_symptoms report.',
  parameters: {
    type: 'object',
    properties: {
      area: { type: 'string', description: 'Area the caller named, in English letters.' },
    },
  },
};

/** Matches the area the caller said to a real Chennai place (area-match.ts). Stores nothing. */
export const CHECK_AREA_FUNCTION = {
  name: 'check_area',
  description:
    'As soon as the caller says their area, check it against the list of Chennai areas. Speech is often misheard by one sound; this returns the real place they most likely meant. Stores nothing, so it is allowed before the note question.',
  parameters: {
    type: 'object',
    properties: {
      heard: {
        type: 'string',
        description: 'The area exactly as you heard it, in Tamil letters if they spoke Tamil.',
      },
      nearby: {
        type: 'string',
        description: 'Any nearby area or landmark the caller mentioned, as heard. Empty if none.',
      },
    },
    required: ['heard'],
  },
};

/** The browser demo replaces find_facility (no contact area, so it never found anything). */
const BROWSER_REPLACED = new Set(['find_facility']);

/** A phone call cannot share a GPS position, so that argument is not offered. */
function finderFunction(channel: CallContext['channel']) {
  const declaration = FIND_HOSPITALS_FUNCTION as {
    name: string;
    description: string;
    parameters: Schema;
  };
  if (channel !== 'phone') return declaration;
  const properties = { ...(declaration.parameters.properties as Schema) };
  delete properties.use_gps;
  return { ...declaration, parameters: { ...declaration.parameters, properties } };
}

export function buildAgentFunctions(channel?: CallContext['channel']) {
  return [
    ...FUNCTION_DECLARATIONS.filter(({ name }) => !BROWSER_REPLACED.has(name)).map(
      ({ name, description, parameters }) => ({
        name,
        description,
        parameters: toJsonSchema(parameters) as Schema,
      }),
    ),
    CHECK_AREA_FUNCTION,
    NOTE_HOUSEHOLD_FUNCTION,
    finderFunction(channel),
  ];
}

function expressivity(value: string): number {
  const level = Number(value);
  if (!Number.isInteger(level) || level < -2 || level > 2)
    throw new Error('WEB_VOICE_EXPRESSIVITY must be a whole number from -2 to 2.');
  return level;
}

function speed(value: string): number {
  const rate = Number(value);
  if (!(rate >= 0.5 && rate <= 1.5) || Math.abs(rate * 20 - Math.round(rate * 20)) > 1e-9)
    throw new Error('WEB_VOICE_SPEED must be from 0.5 to 1.5 in steps of 0.05.');
  return rate;
}

export function buildWebVoiceSettings(
  options: WebVoiceModelOptions = {},
  call: WebVoiceCallOptions = {},
) {
  // Unset or empty overrides must not replace a default: spreading `undefined` would drop the
  // model from the JSON, which Deepgram rejects as UNPARSABLE_CLIENT_MESSAGE.
  const overrides = Object.fromEntries(Object.entries(options).filter(([, value]) => value));
  const models: Required<WebVoiceModelOptions> = { ...WEB_VOICE_DEFAULTS, ...overrides };
  return {
    type: 'Settings',
    audio: {
      input: { encoding: 'linear16', sample_rate: INPUT_SAMPLE_RATE },
      output: { encoding: 'linear16', sample_rate: OUTPUT_SAMPLE_RATE, container: 'none' },
    },
    agent: {
      listen: {
        provider: {
          type: 'deepgram',
          model: models.listenModel,
          language: models.listenLanguage,
        },
      },
      think: {
        provider: { type: models.thinkProvider, model: models.thinkModel, temperature: 0.3 },
        prompt: buildWebVoiceInstruction(call),
        functions: buildAgentFunctions(),
      },
      speak: {
        provider: {
          type: 'deepgram',
          version: 'v2',
          model: models.speakModel,
          expressivity: expressivity(models.speakExpressivity),
          speed: speed(models.speakSpeed),
        },
      },
      greeting: OPENING_LINE,
    },
  };
}
