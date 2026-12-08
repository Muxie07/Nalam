/**
 * Translates a finished conversation into Tamil for storage, so the Tamil-speaking health staff
 * who review records can read every call, whatever language the caller used. It runs once, when
 * the conversation has ended (off the live path), with the whole conversation as context: one
 * request per call, and lines such as Hindi written in English letters are understood properly.
 *
 * Lines already in Tamil (including Tanglish: Tamil with English words) are kept as they are; a
 * conversation entirely in Tamil costs nothing. A failed translation never loses a line: the
 * original is stored, marked "failed".
 */

export interface TamilTranslation {
  /** Text to store and show to staff. */
  tamil: string;
  /** ISO 639-1 code of what was said ("ta", "en", "hi", "te", "kn", "ml", ...) or "unknown". */
  language: string;
  /** not_needed: already Tamil; translated: keep the original as evidence; failed: stored untranslated. */
  status: 'not_needed' | 'translated' | 'failed';
}

export interface ConversationLine {
  role: 'user' | 'assistant';
  text: string;
}

export interface TranscriptTranslator {
  /** One translation per line, in the same order. */
  translateConversation(lines: ConversationLine[]): Promise<TamilTranslation[]>;
}

const SCRIPTS: Array<[string, RegExp]> = [
  ['ta', /[஀-௿]/g],
  ['hi', /[ऀ-ॿ]/g],
  ['te', /[ఀ-౿]/g],
  ['kn', /[ಀ-೿]/g],
  ['ml', /[ഀ-ൿ]/g],
  ['en', /[A-Za-z]/g],
];

/** The language a line is written in, judged by its script (Hindi written in English letters reads as "en"). */
export function scriptLanguage(text: string): string {
  const counts = SCRIPTS.map(
    ([code, pattern]) => [code, text.match(pattern)?.length ?? 0] as const,
  );
  const indic = counts.filter(([code, count]) => code !== 'en' && count > 0);
  // Any Indian script wins over English letters: "Test-உம் free தான்" is Tamil.
  if (indic.length) return indic.sort((a, b) => b[1] - a[1])[0][0];
  return counts.find(([code]) => code === 'en')![1] > 0 ? 'en' : 'unknown';
}

/** Tamil and Tanglish need no translation. */
export function isTamil(text: string): boolean {
  return scriptLanguage(text) === 'ta';
}

/** English letters glued inside a Tamil word ("வosிக்கிறீர்கள்", seen live) mean a garbled translation. */
export function isCleanTamil(text: string): boolean {
  return (
    isTamil(text) &&
    !/[\u0B80-\u0BFF][A-Za-z]+[\u0B80-\u0BFF]/.test(text) &&
    // The same vowel sign twice in a row ("\u0B85\u0B9F\u0BC8\u0BAF\u0BBE\u0BBE\u0BB0\u0BBF\u0BB2\u0BCD", seen live) is never correct Tamil.
    !/([\u0BBE-\u0BCD])\1/.test(text)
  );
}

const INSTRUCTION = `You translate a finished public-health awareness call from Chennai into Tamil for Tamil-speaking health staff who must read it as a record.
The input is JSON: {"conversation": [{"i": number, "role": "caller" | "assistant", "text": string}], "translate": [line numbers]}. Translate only the lines listed in "translate"; the rest of the conversation is context. Lines may be English, Hindi, Telugu, Kannada, Malayalam or another language, and may be written in English letters (for example Hindi "aapke ghar mein kisi ko bukhar hai?"): understand the meaning and TRANSLATE it; never just rewrite the sounds in Tamil letters.
Translate each line faithfully into clear, natural Tamil, using the rest of the conversation as context. Keep common English medical and everyday words that Tamil speakers use as English words (fever, cases, doctor, hospital, test, treatment, malaria, area); "malaria cases" means patients, never court cases. Do not add, remove, soften or explain anything; keep names, places, numbers and durations exactly.
Reply only with a JSON array with one object per line listed in "translate", in that order: {"i": number, "language": "<ISO 639-1 code of the original line>", "tamil": "<Tamil translation>"}.`;

/** Tried in order; a quota (429), overload (503) or missing model (404) moves to the next. */
export const TRANSLATION_MODELS = [
  'gemini-3.5-flash',
  'gemini-flash-latest',
  'gemini-3.5-flash-lite',
  'gemini-flash-lite-latest',
];

export class GeminiTranscriptTranslator implements TranscriptTranslator {
  private readonly models: string[];
  constructor(
    private readonly apiKey: string,
    /** Preferred model; the defaults remain as fallbacks. */
    model?: string,
    private readonly fetcher: typeof fetch = fetch,
    private readonly retryDelayMs = 2_000,
  ) {
    const preferred = model?.trim();
    this.models = preferred
      ? [preferred, ...TRANSLATION_MODELS.filter((m) => m !== preferred)]
      : TRANSLATION_MODELS;
  }

  async translateConversation(lines: ConversationLine[]): Promise<TamilTranslation[]> {
    const results: TamilTranslation[] = lines.map((line) => {
      const text = line.text.trim();
      if (!text) return { tamil: text, language: 'unknown', status: 'not_needed' };
      if (isTamil(text)) return { tamil: text, language: 'ta', status: 'not_needed' };
      return { tamil: text, language: scriptLanguage(text), status: 'failed' };
    });
    // The whole conversation goes as context; the model translates the lines still missing.
    const remaining = () =>
      results
        .map((result, i) => ({ result, i }))
        .filter(({ result }) => result.status === 'failed');
    const conversation = lines.map((line, i) => ({
      i,
      role: line.role === 'user' ? 'caller' : 'assistant',
      text: line.text.trim().slice(0, 2_000),
    }));
    // Every model once, then once more after a short pause (free-tier limits are per minute).
    // A model whose answer leaves lines unusable passes just those lines to the next one.
    for (const attempt of [0, 1]) {
      if (attempt) await new Promise((resolve) => setTimeout(resolve, this.retryDelayMs));
      for (const model of this.models) {
        const missing = remaining();
        if (!missing.length) return results;
        const answer = await this.request(
          model,
          JSON.stringify({ conversation, translate: missing.map(({ i }) => i) }),
        );
        if (answer === 'retry') continue;
        for (const item of answer) {
          const target = results[item.i];
          // A "translation" with no clean Tamil in it is not usable for Tamil staff.
          if (!target || target.status !== 'failed' || !isCleanTamil(item.tamil)) continue;
          results[item.i] = {
            tamil: item.tamil,
            language: /^[a-z]{2,3}$/.test(item.language) ? item.language : target.language,
            status: 'translated',
          };
        }
      }
    }
    return results;
  }

  /** The model's translations, or 'retry' to try the next model. */
  private async request(
    model: string,
    input: string,
  ): Promise<Array<{ i: number; language: string; tamil: string }> | 'retry'> {
    try {
      const response = await this.fetcher(
        `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'x-goog-api-key': this.apiKey },
          body: JSON.stringify({
            systemInstruction: { parts: [{ text: INSTRUCTION }] },
            contents: [{ role: 'user', parts: [{ text: input }] }],
            generationConfig: { temperature: 0, responseMimeType: 'application/json' },
          }),
          signal: AbortSignal.timeout(30_000),
        },
      );
      if (!response.ok) return 'retry';
      const body = (await response.json()) as {
        candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
      };
      const raw =
        body.candidates?.[0]?.content?.parts?.map((part) => part.text ?? '').join('') ?? '';
      const parsed = JSON.parse(raw) as unknown;
      if (!Array.isArray(parsed)) return 'retry';
      return parsed
        .filter(
          (item): item is { i: number; language?: unknown; tamil?: unknown } =>
            Boolean(item) && typeof (item as { i?: unknown }).i === 'number',
        )
        .map((item) => ({
          i: item.i,
          language: typeof item.language === 'string' ? item.language : '',
          tamil: typeof item.tamil === 'string' ? item.tamil.trim() : '',
        }));
    } catch {
      return 'retry';
    }
  }
}
