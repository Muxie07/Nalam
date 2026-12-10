/**
 * Hospital Directory: the verified government healthcare facilities NALAM may recommend,
 * with sources, verification status, a map and administrator review.
 * Reads gov_facilities (RLS: signed-in users read, administrators write). In demo mode it reads
 * the research dataset bundled with the app and changes are not saved.
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { useEffect, useMemo, useRef, useState } from 'react';

export interface DirectoryRow {
  id: string;
  official_name: string;
  common_name: string | null;
  category: string;
  department: string;
  address: string | null;
  locality: string | null;
  zone: string | null;
  pincode: string | null;
  lat: number | null;
  lng: number | null;
  coordinate_accuracy: string | null;
  coordinate_source: string | null;
  phone: string | null;
  verification_status: string;
  ownership_evidence: string;
  last_verified: string;
  emergency_24x7: string;
  in_gcc: boolean;
  access: string;
  flags: string[];
  conflicts: string[];
  source_ids?: string[];
  source_urls?: string[];
}

interface Candidate {
  id: number;
  name: string;
  address: string | null;
  discovered_via: string;
  status: string;
}

const CATEGORY: Record<string, [string, string]> = {
  A: ['Major government hospital', 'முக்கிய அரசு மருத்துவமனை'],
  B: ['Medical college hospital', 'மருத்துவக் கல்லூரி மருத்துவமனை'],
  C: ['Peripheral hospital', 'புறநகர் மருத்துவமனை'],
  D: ['Maternity hospital', 'மகப்பேறு மருத்துவமனை'],
  E: ["Children's hospital", 'குழந்தைகள் மருத்துவமனை'],
  F: ['Specialty hospital', 'சிறப்பு மருத்துவமனை'],
  G: ['UCHC', 'நகர்ப்புற சமுதாய சுகாதார நிலையம்'],
  H: ['UPHC', 'நகர்ப்புற ஆரம்ப சுகாதார நிலையம்'],
  I: ['Other primary (restricted)', 'பிற ஆரம்ப மையம்'],
  X: ['Central govt (restricted)', 'மத்திய அரசு'],
};
const STATUS: Record<string, [string, string]> = {
  verified_official: ['Verified (official source)', 'சரிபார்க்கப்பட்டது'],
  verified_official_multiple: [
    'Verified (several official sources)',
    'பல ஆதாரங்களில் சரிபார்க்கப்பட்டது',
  ],
  ownership_secondary: ['Ownership not officially confirmed', 'உரிமை உறுதிப்படுத்தப்படவில்லை'],
  needs_review: ['Needs review', 'சரிபார்க்க வேண்டும்'],
  closed_or_moved: ['Closed or moved', 'மூடப்பட்டது / இடம் மாறியது'],
};
const HOSPITALS = new Set(['A', 'B', 'C', 'D', 'E', 'F']);
const t = (ta: boolean, en: string, tamil: string) => (ta ? tamil : en);

/** Same rule as the gov_facilities_recommendable view. */
export function isRecommendable(row: DirectoryRow): boolean {
  return (
    row.access === 'public' &&
    row.lat !== null &&
    ['verified_official', 'verified_official_multiple'].includes(row.verification_status)
  );
}

async function loadDemoRows(): Promise<DirectoryRow[]> {
  // The research dataset uses facility_id; the database column is id.
  const data = (
    await import('../../../research/chennai-facilities/data/chennai_gov_facilities.json')
  ).default as unknown as {
    facilities: Array<
      Omit<DirectoryRow, 'id'> & { facility_id: string; location_suspect?: boolean }
    >;
  };
  return data.facilities.map(({ facility_id, location_suspect, ...row }) => ({
    ...row,
    id: facility_id,
    verification_status: location_suspect ? 'needs_review' : row.verification_status,
  }));
}

function FacilityMap({
  rows,
  selected,
  onSelect,
}: {
  rows: DirectoryRow[];
  selected?: string;
  onSelect: (id: string) => void;
}) {
  const element = useRef<HTMLDivElement>(null);
  const map = useRef<L.Map | null>(null);
  const layer = useRef<L.LayerGroup | null>(null);
  useEffect(() => {
    if (!element.current || map.current) return;
    map.current = L.map(element.current, { scrollWheelZoom: false }).setView([13.06, 80.24], 11);
    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 18,
      attribution: '&copy; OpenStreetMap contributors',
    }).addTo(map.current);
    layer.current = L.layerGroup().addTo(map.current);
    return () => {
      map.current?.remove();
      map.current = null;
    };
  }, []);
  useEffect(() => {
    if (!layer.current) return;
    layer.current.clearLayers();
    for (const row of rows) {
      if (row.lat === null || row.lng === null) continue;
      const approximate =
        row.coordinate_accuracy !== 'official' && row.coordinate_accuracy !== 'admin';
      L.circleMarker([row.lat, row.lng], {
        radius: HOSPITALS.has(row.category) ? 7 : 4,
        color: HOSPITALS.has(row.category) ? '#b42318' : '#1d6f42',
        weight: row.id === selected ? 4 : 1.5,
        dashArray: approximate ? '3 3' : undefined,
        fillOpacity: isRecommendable(row) ? 0.6 : 0.1,
      })
        .bindTooltip(
          `${row.common_name ?? row.official_name}${approximate ? ' (approximate location)' : ''}`,
        )
        .on('click', () => onSelect(row.id))
        .addTo(layer.current);
    }
  }, [rows, selected, onSelect]);
  return (
    <div
      ref={element}
      className="directory-map"
      role="img"
      aria-label="Map of government facilities in Chennai"
    />
  );
}

export default function HospitalDirectoryPage(props: {
  supabase: SupabaseClient | null;
  mockMode: boolean;
  admin: boolean;
  ta: boolean;
}) {
  const { supabase, mockMode, admin, ta } = props;
  const [rows, setRows] = useState<DirectoryRow[]>([]);
  const [candidates, setCandidates] = useState<Candidate[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState('all');
  const [status, setStatus] = useState('all');
  const [onlyRecommendable, setOnlyRecommendable] = useState(false);
  const [selectedId, setSelectedId] = useState<string>();
  const [draft, setDraft] = useState<{
    verification_status: string;
    phone: string;
    note: string;
  }>();
  const [message, setMessage] = useState('');

  useEffect(() => {
    let current = true;
    (async () => {
      try {
        if (mockMode || !supabase) {
          const demo = await loadDemoRows();
          if (current) setRows(demo);
          return;
        }
        const { data, error: readError } = await supabase
          .from('gov_facilities')
          .select('*')
          .order('category');
        if (readError) throw readError;
        if (current) setRows((data ?? []) as DirectoryRow[]);
        if (admin) {
          const pending = await supabase
            .from('gov_facility_candidates')
            .select('id,name,address,discovered_via,status')
            .eq('status', 'pending');
          if (current && !pending.error) setCandidates((pending.data ?? []) as Candidate[]);
        }
      } catch (loadError) {
        if (current)
          setError(
            loadError instanceof Error ? loadError.message : 'The directory could not be loaded.',
          );
      } finally {
        if (current) setLoading(false);
      }
    })();
    return () => {
      current = false;
    };
  }, [supabase, mockMode, admin]);

  const filtered = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return rows.filter(
      (row) =>
        (category === 'all' || row.category === category) &&
        (status === 'all' || row.verification_status === status) &&
        (!onlyRecommendable || isRecommendable(row)) &&
        (!needle ||
          [row.official_name, row.common_name, row.locality, row.address, row.zone]
            .filter(Boolean)
            .some((value) => String(value).toLowerCase().includes(needle))),
    );
  }, [rows, query, category, status, onlyRecommendable]);

  const byCategory = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const row of rows) counts[row.category] = (counts[row.category] ?? 0) + 1;
    return counts;
  }, [rows]);
  const byZone = useMemo(() => {
    const counts = new Map<string, number>();
    for (const row of rows) if (row.zone) counts.set(row.zone, (counts.get(row.zone) ?? 0) + 1);
    return [...counts.entries()].sort((a, b) => b[1] - a[1]);
  }, [rows]);
  const selected = rows.find((row) => row.id === selectedId);
  const recommendableCount = rows.filter(isRecommendable).length;

  const select = (id: string) => {
    setSelectedId(id);
    const row = rows.find((item) => item.id === id);
    if (row)
      setDraft({ verification_status: row.verification_status, phone: row.phone ?? '', note: '' });
    setMessage('');
  };

  const save = async () => {
    if (!selected || !draft) return;
    const change = {
      verification_status: draft.verification_status,
      phone: draft.phone.trim() || null,
      last_verified: new Date().toISOString().slice(0, 10),
      notes: draft.note.trim()
        ? [...((selected as { notes?: string[] }).notes ?? []), draft.note.trim()]
        : undefined,
    };
    if (mockMode || !supabase) {
      setRows((items) =>
        items.map((item) =>
          item.id === selected.id ? { ...item, ...change, phone: change.phone } : item,
        ),
      );
      setMessage(
        t(
          ta,
          'Updated in this demo only; nothing was saved.',
          'டெமோவில் மட்டும் மாற்றப்பட்டது; சேமிக்கப்படவில்லை.',
        ),
      );
      return;
    }
    const { error: saveError } = await supabase
      .from('gov_facilities')
      .update(change)
      .eq('id', selected.id);
    if (saveError) setMessage(saveError.message);
    else {
      setRows((items) =>
        items.map((item) =>
          item.id === selected.id ? { ...item, ...change, phone: change.phone } : item,
        ),
      );
      setMessage(t(ta, 'Saved. The change is in the audit log.', 'சேமிக்கப்பட்டது.'));
    }
  };

  const review = async (candidate: Candidate, next: 'rejected' | 'duplicate') => {
    if (!supabase) return;
    const { error: reviewError } = await supabase
      .from('gov_facility_candidates')
      .update({ status: next, reviewed_at: new Date().toISOString() })
      .eq('id', candidate.id);
    if (!reviewError) setCandidates((items) => items.filter((item) => item.id !== candidate.id));
  };

  if (loading)
    return (
      <section className="panel" aria-busy="true">
        {t(ta, 'Loading the directory…', 'பட்டியல் ஏற்றப்படுகிறது…')}
      </section>
    );
  if (error)
    return (
      <section className="panel">
        <p className="voice-error" role="alert">
          {error}
        </p>
        <p>
          {t(
            ta,
            'Has the facility directory migration been applied?',
            'மைக்ரேஷன் செயல்படுத்தப்பட்டதா?',
          )}
        </p>
      </section>
    );

  return (
    <section className="directory-page">
      <div className="page-heading">
        <span className="eyebrow">{t(ta, 'GOVERNMENT HEALTHCARE', 'அரசு சுகாதார நிலையங்கள்')}</span>
        <h1>{t(ta, 'Hospital directory', 'மருத்துவமனை பட்டியல்')}</h1>
        <p>
          {t(
            ta,
            `The ${rows.length} government health facilities in Chennai that Nalam can suggest, from official sources. When a caller asks where to go, Nalam finds the nearest suitable one from their area and tells them its name, location and distance. The numbers below count facilities of each kind across Chennai, not in one area. Only verified, public facilities with a location are recommended. This list is not exhaustive.`,
            'அதிகாரப்பூர்வ ஆதாரங்களிலிருந்து அரசு நிலையங்கள். இது முழுமையான பட்டியல் அல்ல.',
          )}
          {mockMode && ` ${t(ta, '(Demo data; edits are not saved.)', '(டெமோ தரவு)')}`}
        </p>
      </div>

      <div className="directory-kpis">
        <div className="panel">
          <strong>{rows.length}</strong>
          <span>{t(ta, 'records', 'பதிவுகள்')}</span>
        </div>
        <div className="panel">
          <strong>{recommendableCount}</strong>
          <span>{t(ta, 'recommendable to callers', 'பரிந்துரைக்கக்கூடியவை')}</span>
        </div>
        <div className="panel">
          <strong>{rows.filter((r) => HOSPITALS.has(r.category)).length}</strong>
          <span>{t(ta, 'hospitals', 'மருத்துவமனைகள்')}</span>
        </div>
        <div className="panel">
          <strong>
            {
              rows.filter(
                (r) =>
                  r.verification_status === 'needs_review' ||
                  r.verification_status === 'ownership_secondary',
              ).length
            }
          </strong>
          <span>{t(ta, 'need review', 'சரிபார்க்க வேண்டியவை')}</span>
        </div>
      </div>

      <div className="directory-grid">
        <section className="panel">
          <h2>{t(ta, 'By category', 'வகை வாரியாக')}</h2>
          <table className="data-table compact">
            <tbody>
              {Object.entries(CATEGORY).map(([code, label]) => (
                <tr key={code}>
                  <td>{label[Number(ta)]}</td>
                  <td>{byCategory[code] ?? 0}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <h2>{t(ta, 'By GCC zone (corporation centres)', 'மண்டல வாரியாக')}</h2>
          <table className="data-table compact">
            <tbody>
              {byZone.map(([zone, count]) => (
                <tr key={zone}>
                  <td>{zone}</td>
                  <td>{count}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
        <section className="panel">
          <h2>{t(ta, 'Map', 'வரைபடம்')}</h2>
          <FacilityMap rows={filtered} selected={selectedId} onSelect={select} />
          <small>
            {t(
              ta,
              'Red: hospitals. Green: health centres. Dashed: approximate location. Faint: not recommended.',
              'சிவப்பு: மருத்துவமனை. பச்சை: சுகாதார நிலையம். கோடு: தோராயமான இடம்.',
            )}
          </small>
        </section>
      </div>

      {selected && draft && (
        <section
          className="panel directory-detail"
          aria-label={t(ta, 'Selected facility', 'தேர்ந்தெடுத்த நிலையம்')}
        >
          <h2>{selected.official_name}</h2>
          <p>
            {CATEGORY[selected.category]?.[Number(ta)]} · {selected.department}
          </p>
          <p>
            {selected.address ?? t(ta, 'Address unknown', 'முகவரி தெரியவில்லை')}
            {selected.pincode && !selected.address?.includes(selected.pincode)
              ? ` · ${selected.pincode}`
              : ''}
          </p>
          <p>
            {t(ta, 'Location', 'இடம்')}:{' '}
            {selected.coordinate_accuracy ?? t(ta, 'not placed', 'இல்லை')}
            {selected.coordinate_source ? ` (${selected.coordinate_source})` : ''}
          </p>
          <p>
            {t(ta, '24x7', '24x7')}: {selected.emergency_24x7} · {t(ta, 'Access', 'அனுமதி')}:{' '}
            {selected.access}
          </p>
          {selected.source_urls && (
            <p>
              {t(ta, 'Sources', 'ஆதாரங்கள்')}:{' '}
              {selected.source_urls.map((url, index) => (
                <a key={url} href={url} target="_blank" rel="noreferrer">
                  {selected.source_ids?.[index] ?? url}{' '}
                </a>
              ))}
            </p>
          )}
          {[...selected.flags, ...selected.conflicts].map((item) => (
            <p key={item} className="directory-flag">
              {item}
            </p>
          ))}
          {admin ? (
            <div className="directory-edit">
              <label>
                {t(ta, 'Verification status', 'சரிபார்ப்பு நிலை')}
                <select
                  value={draft.verification_status}
                  onChange={(event) =>
                    setDraft({ ...draft, verification_status: event.target.value })
                  }
                >
                  {Object.entries(STATUS).map(([value, label]) => (
                    <option key={value} value={value}>
                      {label[Number(ta)]}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                {t(ta, 'Official phone', 'அதிகாரப்பூர்வ தொலைபேசி')}
                <input
                  value={draft.phone}
                  onChange={(event) => setDraft({ ...draft, phone: event.target.value })}
                />
              </label>
              <label>
                {t(ta, 'Evidence / note (required to verify)', 'ஆதாரம் / குறிப்பு')}
                <input
                  value={draft.note}
                  onChange={(event) => setDraft({ ...draft, note: event.target.value })}
                />
              </label>
              <button
                className="primary-button"
                onClick={() => void save()}
                disabled={
                  draft.verification_status.startsWith('verified') &&
                  draft.verification_status !== selected.verification_status &&
                  !draft.note.trim()
                }
              >
                {t(ta, 'Save', 'சேமி')}
              </button>
              {message && <p role="status">{message}</p>}
            </div>
          ) : (
            <p>
              <small>
                {t(
                  ta,
                  'Only administrators can change records.',
                  'நிர்வாகிகள் மட்டுமே மாற்ற முடியும்.',
                )}
              </small>
            </p>
          )}
        </section>
      )}

      <section className="panel">
        <div className="directory-filters">
          <input
            aria-label={t(ta, 'Search', 'தேடு')}
            placeholder={t(ta, 'Search name, area or address', 'பெயர், பகுதி அல்லது முகவரி')}
            value={query}
            onChange={(event) => setQuery(event.target.value)}
          />
          <select
            aria-label={t(ta, 'Category', 'வகை')}
            value={category}
            onChange={(event) => setCategory(event.target.value)}
          >
            <option value="all">{t(ta, 'All categories', 'அனைத்து வகைகள்')}</option>
            {Object.entries(CATEGORY).map(([code, label]) => (
              <option key={code} value={code}>
                {label[Number(ta)]}
              </option>
            ))}
          </select>
          <select
            aria-label={t(ta, 'Status', 'நிலை')}
            value={status}
            onChange={(event) => setStatus(event.target.value)}
          >
            <option value="all">{t(ta, 'All statuses', 'அனைத்து நிலைகள்')}</option>
            {Object.entries(STATUS).map(([value, label]) => (
              <option key={value} value={value}>
                {label[Number(ta)]}
              </option>
            ))}
          </select>
          <label>
            <input
              type="checkbox"
              checked={onlyRecommendable}
              onChange={(event) => setOnlyRecommendable(event.target.checked)}
            />
            {t(ta, 'Recommendable only', 'பரிந்துரைக்கக்கூடியவை மட்டும்')}
          </label>
        </div>
        {filtered.length ? (
          <div className="directory-table-wrap">
            <table className="data-table" data-testid="directory-table">
              <thead>
                <tr>
                  <th>{t(ta, 'Facility', 'நிலையம்')}</th>
                  <th>{t(ta, 'Type', 'வகை')}</th>
                  <th>{t(ta, 'Address', 'முகவரி')}</th>
                  <th>{t(ta, 'Phone', 'தொலைபேசி')}</th>
                  <th>{t(ta, 'Status', 'நிலை')}</th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((row) => (
                  <tr key={row.id} className={row.id === selectedId ? 'selected' : undefined}>
                    <td>
                      <button className="link-button" onClick={() => select(row.id)}>
                        {row.common_name ?? row.official_name}
                      </button>
                      {!row.in_gcc && (
                        <small> · {t(ta, 'outside GCC', 'மாநகராட்சிக்கு வெளியே')}</small>
                      )}
                    </td>
                    <td>{CATEGORY[row.category]?.[Number(ta)]}</td>
                    <td>{row.address ?? t(ta, 'unknown', 'தெரியவில்லை')}</td>
                    <td>{row.phone ?? '—'}</td>
                    <td>
                      <span
                        className={`directory-status directory-status-${row.verification_status}`}
                      >
                        {STATUS[row.verification_status]?.[Number(ta)] ?? row.verification_status}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p>{t(ta, 'No facility matches these filters.', 'பொருந்தும் நிலையம் இல்லை.')}</p>
        )}
      </section>

      {admin && !mockMode && (
        <section className="panel">
          <h2>
            {t(ta, 'Unverified additions from external search', 'சரிபார்க்கப்படாத புதிய இடங்கள்')}
          </h2>
          <p>
            <small>
              {t(
                ta,
                'Never shown to callers. Add a verified facility to the directory only with an official source.',
                'அழைப்பாளர்களுக்கு காட்டப்படாது.',
              )}
            </small>
          </p>
          {candidates.length ? (
            <ul>
              {candidates.map((candidate) => (
                <li key={candidate.id}>
                  {candidate.name} · {candidate.address ?? '—'} ({candidate.discovered_via}){' '}
                  <button
                    className="outline-button"
                    onClick={() => void review(candidate, 'duplicate')}
                  >
                    {t(ta, 'Duplicate', 'நகல்')}
                  </button>{' '}
                  <button
                    className="outline-button"
                    onClick={() => void review(candidate, 'rejected')}
                  >
                    {t(ta, 'Not government', 'அரசு அல்ல')}
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <p>{t(ta, 'No pending candidates.', 'நிலுவையில் இல்லை.')}</p>
          )}
        </section>
      )}
    </section>
  );
}
