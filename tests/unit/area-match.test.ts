import { describe, expect, it } from 'vitest';
import { matchArea, soundKey, tamilToLatin } from '../../supabase/functions/_shared/area-match';
import type { AreaRow } from '../../supabase/functions/_shared/chennai-areas';

describe('Chennai area matching', () => {
  it('spells Tamil by sound and gives Tamil and English spellings one key', () => {
    expect(tamilToLatin('சூளைமேடு')).toBe('sulaimetu');
    expect(soundKey('சூளைமேடு')).toBe(soundKey('Choolaimedu'));
    expect(soundKey('வேளச்சேரி')).toBe(soundKey('Velachery'));
    expect(soundKey('மைலாப்பூர்')).toBe(soundKey('மயிலாப்பூர்'));
  });

  it('corrects a real mishearing (2026-12-09 call): துளைமேடு is Choolaimedu', () => {
    expect(matchArea('துளைமேடு')).toMatchObject({
      status: 'corrected',
      area: 'Choolaimedu',
      area_ta: 'சூளைமேடு',
      confirm: true,
    });
  });

  it('uses a nearby area the caller named to settle the guess without asking', () => {
    expect(matchArea('Tholai Medu', 'nearby Nungambakkam')).toMatchObject({
      status: 'corrected',
      area: 'Choolaimedu',
      near: 'Nungambakkam',
      confirm: false,
    });
  });

  it.each([
    ['Choolaimedu', 'Choolaimedu'],
    ['அண்ணா நகர்', 'Anna Nagar'],
    ['Velacheri', 'Velachery'],
    ['Kodambakam', 'Kodambakkam'],
    ['Saidapettai', 'Saidapet'],
    ['T Nagar', 'Thiyagaraya Nagar'],
    ['ராயப்பேட்டை', 'Royapettah'],
    ['Choolai', 'Choolai'],
  ])('finds %s as %s', (heard, area) => {
    expect(matchArea(heard)).toMatchObject({ status: 'found', area });
  });

  it('keeps the bigger place said with the area (2026-12-10 test: Avadi JB Estate)', () => {
    expect(matchArea('ஆவடி ஜேபி எஸ்டேட்')).toMatchObject({
      status: 'found',
      area: 'JB Estate, Avadi',
    });
    expect(matchArea('JB Estate, Avadi')).toMatchObject({ area: 'JB Estate, Avadi' });
    expect(matchArea('நான் ஆவடி ஜேபி எஸ்டேட்ல இருக்கேன்.')).toMatchObject({
      status: 'found',
      area: 'JB Estate, Avadi',
    });
  });

  it('never stretches a short or unrelated word into a place', () => {
    expect(matchArea('போல மேடம்').status).toBe('not_found');
    expect(matchArea('xyz').status).toBe('not_found');
  });

  it('asks which one when two places sound alike and nothing nearby decides', () => {
    const areas: AreaRow[] = [
      ['Manapakkam', null, 12.9, 80.1],
      ['Menapakkam', null, 13.09, 80.24],
      ['Kilpauk', null, 13.08, 80.24],
    ];
    expect(matchArea('Minapakam', '', areas)).toMatchObject({ status: 'choose' });
    expect(matchArea('Minapakam', 'near Kilpauk', areas)).toMatchObject({
      status: 'corrected',
      area: 'Menapakkam',
      near: 'Kilpauk',
    });
  });
});
