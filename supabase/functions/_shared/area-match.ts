/**
 * Finds the Chennai area a caller meant from what the voice model heard. Speech recognition often
 * gets one sound wrong (a real call: Choolaimedu, "சூளைமேடு", was heard as "துளைமேடு"), so names
 * are compared by sound: Tamil and English spellings both become a short sound key, and the
 * nearest real place wins. A neighbouring area the caller names ("near Nungambakkam") decides
 * between close guesses. Only public place names are used; nothing about the caller.
 */
import { type AreaRow, CHENNAI_AREAS } from './chennai-areas.ts';

const CONSONANTS: Record<string, string> = {
  க: 'k',
  ங: 'n',
  ச: 's',
  ஞ: 'n',
  ட: 't',
  ண: 'n',
  த: 't',
  ந: 'n',
  ப: 'p',
  ம: 'm',
  ய: 'y',
  ர: 'r',
  ல: 'l',
  வ: 'v',
  ழ: 'l',
  ள: 'l',
  ற: 'r',
  ன: 'n',
  ஜ: 'j',
  ஷ: 's',
  ஸ: 's',
  ஹ: 'h',
};
const VOWELS: Record<string, string> = {
  அ: 'a',
  ஆ: 'a',
  இ: 'i',
  ஈ: 'i',
  உ: 'u',
  ஊ: 'u',
  எ: 'e',
  ஏ: 'e',
  ஐ: 'ai',
  ஒ: 'o',
  ஓ: 'o',
  ஔ: 'au',
};
const SIGNS: Record<string, string> = {
  'ா': 'a',
  'ி': 'i',
  'ீ': 'i',
  'ு': 'u',
  'ூ': 'u',
  'ெ': 'e',
  'ே': 'e',
  'ை': 'ai',
  'ொ': 'o',
  'ோ': 'o',
  'ௌ': 'au',
};
const PULLI = '்';

/** Tamil script to plain Latin letters, by sound; other text is kept. */
export function tamilToLatin(text: string): string {
  const chars = [...text.normalize('NFC')];
  let out = '';
  for (let i = 0; i < chars.length; i += 1) {
    const c = chars[i];
    const consonant = CONSONANTS[c];
    if (consonant) {
      const next = chars[i + 1];
      if (next === PULLI) {
        out += consonant;
        i += 1;
      } else if (next && SIGNS[next]) {
        out += consonant + SIGNS[next];
        i += 1;
      } else out += `${consonant}a`;
    } else if (VOWELS[c]) out += VOWELS[c];
    else if (!SIGNS[c] && c !== PULLI) out += c;
  }
  return out;
}

const RULES: Array<[RegExp, string]> = [
  [/zh/g, 'l'],
  [/sh|ch/g, 's'],
  [/th|dh/g, 't'],
  [/ph|bh/g, 'p'],
  [/kh|gh/g, 'k'],
  [/aa/g, 'a'],
  [/ee/g, 'i'],
  [/oo|ou|au/g, 'u'],
  [/ayi|ai|ay|ei|ey/g, 'e'],
  [/y(?![aeiou])/g, 'i'],
  [/d/g, 't'],
  [/[cjz]/g, 's'],
  [/b/g, 'p'],
  [/[gq]/g, 'k'],
  [/x/g, 'ks'],
  [/w/g, 'v'],
  [/o/g, 'u'],
  [/h/g, ''],
];

/** A short key that is the same for common spellings of one sound ("Choolaimedu" = "சூளைமேடு"). */
export function soundKey(text: string): string {
  let key = tamilToLatin(text)
    .toLowerCase()
    .replace(/[^a-z]/g, '');
  for (const [pattern, value] of RULES) key = key.replace(pattern, value);
  return key.replace(/(.)\1+/g, '$1');
}

function editDistance(a: string, b: string): number {
  let previous = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i += 1) {
    const current = [i];
    for (let j = 1; j <= b.length; j += 1)
      current[j] = Math.min(
        previous[j] + 1,
        current[j - 1] + 1,
        previous[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1),
      );
    previous = current;
  }
  return previous[b.length];
}

function similarity(a: string, b: string): number {
  if (!a || !b) return 0;
  return 1 - editDistance(a, b) / Math.max(a.length, b.length);
}

function kilometres(a: AreaRow, b: AreaRow): number {
  const rad = Math.PI / 180;
  const dLat = (b[2] - a[2]) * rad;
  const dLng = (b[3] - a[3]) * rad * Math.cos(((a[2] + b[2]) / 2) * rad);
  return 6371 * Math.hypot(dLat, dLng);
}

/** Every run of one to three words, so "Choolaimedu pakkathula" still finds Choolaimedu. */
function phrases(text: string): string[] {
  const words = text.split(/[\s,.;:/-]+/).filter(Boolean);
  // Spoken Tamil adds "-ல" ("in") to a place: "எஸ்டேட்ல", "Estate-la". Both forms are tried.
  const bare = words.map((word) => word.replace(LOCATIVE, ''));
  const out = [words.join(' ')];
  for (const list of [words, bare])
    for (let size = 1; size <= 3; size += 1)
      for (let i = 0; i + size <= list.length; i += 1) out.push(list.slice(i, i + size).join(' '));
  return [...new Set(out)];
}
const LOCATIVE = /(ல்ல|லே|ல)$|(?<=[a-z])(lla|la|le)$/i;

type Keyed = { row: AreaRow; keys: string[] };
let keyed: Keyed[] | undefined;
function areaKeys(areas: readonly AreaRow[]): Keyed[] {
  if (areas !== CHENNAI_AREAS)
    return areas.map((row) => ({
      row,
      keys: [row[0], row[1] ?? '', ...(row[4] ?? [])].map(soundKey).filter(Boolean),
    }));
  keyed ??= areaKeys([...CHENNAI_AREAS]);
  return keyed;
}

/** Shorter names only count when they match exactly: "போல" must not become "Puzhal". */
const MIN_FUZZY_LENGTH = 5;

/** Best similarity of any phrase in the text to one of the area's names. */
function score(entry: Keyed, phraseKeys: string[]): number {
  let best = 0;
  for (const phrase of phraseKeys)
    for (const key of entry.keys) {
      if (phrase === key) return 1;
      if (phrase.length >= MIN_FUZZY_LENGTH && key.length >= MIN_FUZZY_LENGTH)
        best = Math.max(best, similarity(phrase, key));
    }
  return best;
}

/** A place the caller named exactly (by sound), used as a "nearby" hint. Short words are ignored. */
export function exactAreasIn(text: string, areas: readonly AreaRow[] = CHENNAI_AREAS): AreaRow[] {
  const phraseKeys = phrases(text)
    .map(soundKey)
    .filter((key) => key.length >= 5);
  return areaKeys(areas)
    .filter((entry) => entry.keys.some((key) => key && phraseKeys.includes(key)))
    .map((entry) => entry.row);
}

export type AreaMatch = {
  status: 'found' | 'corrected' | 'choose' | 'not_found';
  heard: string;
  area?: string;
  area_ta?: string;
  /** The neighbouring area that supported the guess. */
  near?: string;
  /** Ask the caller once before using a guess nobody confirmed. */
  confirm?: boolean;
  options?: string[];
};

const MIN_SIMILARITY = 0.75;
const NEAR_KM = 3;
/** How far a second place named with the area may be to count as its bigger area. */
const CONTEXT_KM = 6;

/**
 * The Chennai area that best matches what was heard. `nearby` is anything else the caller said
 * about where they are (a neighbouring area or landmark).
 */
export function matchArea(
  heard: string,
  nearby = '',
  areas: readonly AreaRow[] = CHENNAI_AREAS,
): AreaMatch {
  const phraseKeys = phrases(heard).map(soundKey);
  const hints = nearby ? exactAreasIn(nearby, areas) : [];
  const ranked = areaKeys(areas)
    .map((entry) => {
      const sound = score(entry, phraseKeys);
      const near = hints.find(
        (hint) => hint !== entry.row && kilometres(hint, entry.row) <= NEAR_KM,
      );
      return { row: entry.row, sound, near, total: sound + (near ? 0.15 : 0) };
    })
    .filter((item) => item.sound >= MIN_SIMILARITY)
    // On a tie the longer, more specific name wins ("JB Estate" over "Avadi").
    .sort((a, b) => b.total - a.total || b.row[0].length - a.row[0].length);
  const best = ranked[0];
  if (!best) return { status: 'not_found', heard };
  // A bigger place said in the same breath ("ஆவடி JB Estate") is kept: many names repeat across
  // the city, and it makes the hospital search land in the right place.
  const context = exactAreasIn(heard, areas).find(
    (row) => row !== best.row && kilometres(row, best.row) <= CONTEXT_KM,
  );
  const named = {
    heard,
    area: context ? `${best.row[0]}, ${context[0]}` : best.row[0],
    ...(best.row[1] ? { area_ta: best.row[1] } : {}),
  };
  if (best.sound === 1) return { status: 'found', ...named };
  const rivals = ranked.filter((item) => item !== best && best.total - item.total < 0.05);
  if (rivals.length && !best.near)
    return {
      status: 'choose',
      heard,
      options: [best, ...rivals].slice(0, 3).map((item) => item.row[0]),
    };
  return {
    status: 'corrected',
    ...named,
    ...(best.near ? { near: best.near[0] } : {}),
    confirm: !best.near,
  };
}
