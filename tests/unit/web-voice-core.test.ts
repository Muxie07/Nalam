import { describe, expect, it } from 'vitest';
import { parseFeverDays } from '../../supabase/functions/_shared/web-voice-core.ts';

describe('parseFeverDays', () => {
  it.each([
    ['ரெண்டு நாளா இருக்கு', 2],
    ['மூணு நாளா இருக்கு.', 3],
    ['எட்டு நாளா இருக்கு', 8],
    ['நான்கு நாட்களாக இருக்கிறது', 4],
    ['ஒரு வாரமா இருக்கு', 7],
    ['நேத்துலேந்து, ஒரு நாளா இருக்கு', 1],
    ['நேத்துல இருந்து', 1],
    ['It has been four days.', 4],
    ['5 days', 5],
    ['two weeks', 14],
  ])('reads "%s" as %i days', (text, days) => {
    expect(parseFeverDays(text)).toBe(days);
  });

  it.each(['இல்ல, வேற எதுவும் இல்ல', 'ஆமா, என் அம்மாவுக்கு fever இருக்கு', 'தெரியல'])(
    'finds no count in "%s"',
    (text) => {
      expect(parseFeverDays(text)).toBeUndefined();
    },
  );
});
