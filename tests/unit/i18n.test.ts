import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  formatDateTime,
  messages,
  msg,
  raw,
  render,
  translate,
  translator,
  valueLabel,
} from '../../apps/dashboard/src/i18n';
import {
  buildMonitoringRows,
  feverLabel,
  monitoringWorkbook,
  sampleMonitoringRows,
} from '../../apps/dashboard/src/monitoring';

const placeholders = (text: string) => [...text.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();
const TAMIL = /[\u0B80-\u0BFF]/;

describe('dashboard translations', () => {
  const entries = Object.entries(messages) as Array<[string, { en: string; ta: string }]>;

  it('has English and Tamil text for every key', () => {
    expect(entries.length).toBeGreaterThan(300);
    for (const [key, entry] of entries) {
      expect(entry.en.trim(), `${key} (en)`).not.toBe('');
      expect(entry.ta.trim(), `${key} (ta)`).not.toBe('');
    }
  });

  it('uses the same placeholders in both languages', () => {
    for (const [key, entry] of entries)
      expect(placeholders(entry.ta), key).toEqual(placeholders(entry.en));
  });

  it('writes Tamil in Tamil script, apart from codes and product names', () => {
    // Kept in English on purpose: the switch shows the other language, and these are names.
    const sameInBoth = new Set(['dir.allDay', 'facility.G', 'facility.H']);
    const untranslated = entries
      .filter(([key, entry]) => !sameInBoth.has(key) && !TAMIL.test(entry.ta))
      .map(([key]) => key);
    expect(untranslated).toEqual(['lang.switch']);
  });

  it('keeps the safety meaning of the surveillance and emergency wording', () => {
    // A signal is for human review and never a confirmed outbreak.
    expect(messages['overview.signalFootnote'].ta).toContain('உறுதிசெய்யப்பட்ட நோய்ப் பரவல் அல்ல');
    expect(messages['surv.description'].ta).toContain(
      'உறுதிசெய்யப்பட்ட நோயறிதலோ நோய்ப் பரவலோ அல்ல',
    );
    // Emergency advice names 108 in both languages.
    for (const key of ['urgent.description', 'voice.call108', 'voice.costText'] as const)
      expect(messages[key].ta).toContain('108');
    // "Possible dengue" stays a staff-only flag.
    expect(messages['monitoring.dengue'].ta).toContain('பணியாளருக்கு மட்டும்');
  });

  it('fills placeholders and leaves unknown ones visible', () => {
    expect(translate('en', 'overview.total', { count: 4 })).toBe('4 total');
    expect(translate('ta', 'overview.total', { count: 4 })).toBe('மொத்தம் 4');
    expect(translate('en', 'overview.total')).toBe('{count} total');
  });

  it('renders stored notices in the language selected now', () => {
    const notice = [msg('notice.contactUpdated'), raw('row policy denied')];
    expect(render(translator('en'), notice)).toBe('Contact updated. row policy denied');
    expect(render(translator('ta'), notice)).toBe('தொடர்பு புதுப்பிக்கப்பட்டது. row policy denied');
  });

  it('labels stored values, and shows unknown ones readably', () => {
    const ta = translator('ta');
    expect(valueLabel(ta, 'outcome', 'time_limit')).toBe('நேர வரம்பு முடிந்தது');
    expect(valueLabel(ta, 'outcome', 'something_new')).toBe('something new');
  });

  it('formats dates for the selected language', () => {
    const iso = '2026-12-02T06:30:00Z';
    expect(formatDateTime(iso, 'en')).toMatch(/2026/);
    expect(formatDateTime(iso, 'ta')).toMatch(TAMIL);
  });

  it('has no hard-coded English left in the page components', () => {
    const files = ['App', 'ReportsPage', 'AreaMapPanel', 'WebVoicePage', 'VoiceTestPage'];
    for (const name of files) {
      const source = readFileSync(`apps/dashboard/src/${name}.tsx`, 'utf8');
      // JSX text such as <h2>Call history</h2>: two or more English words between tags.
      const jsxText = [...source.matchAll(/>\s*([A-Z][a-z]+(?: [a-z]+)+)\s*</g)].map((m) => m[1]);
      expect(jsxText, name).toEqual([]);
    }
  });
});

describe('reports and Excel export in Tamil', () => {
  it('builds rows and the workbook in the selected language', () => {
    const rows = sampleMonitoringRows('ta');
    expect(rows[0].contact).toBe('மாதிரி வீடு 1');
    expect(feverLabel(rows[0], 'ta')).toBe('இல்லை');
    expect(rows[1].fever).toBe('Yes'); // stored value stays English for filters and colours
    expect(rows[2].emergency).toBe('ஆம் - டெங்கு சந்தேகம் (பணியாளருக்கு மட்டும்)');
    expect(rows[1].symptoms).toBe('Meena (மனைவி): காய்ச்சல் - 2 நாட்கள்');

    const bytes = monitoringWorkbook(rows, 'ta');
    const text = new TextDecoder().decode(bytes);
    expect(text).toContain('<t xml:space="preserve">காய்ச்சல்</t>');
    expect(text).toContain('<t xml:space="preserve">அழைப்பு முடிவு</t>');
  });

  it('defaults to English, as before', () => {
    const rows = buildMonitoringRows(
      [
        {
          id: 'a',
          contact_name: null,
          started_at: '2026-12-02T06:30:00Z',
          status: 'completed',
          outcome: null,
        },
      ],
      [],
      [],
      [],
    );
    expect(rows[0]).toMatchObject({ contact: 'Unknown contact', fever: 'Not recorded' });
    const text = new TextDecoder().decode(monitoringWorkbook(rows));
    expect(text).toContain('<t xml:space="preserve">Call outcome</t>');
  });
});
