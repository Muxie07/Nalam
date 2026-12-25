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
import { type Translate, valueLabel } from './i18n';
import { useLanguage } from './language';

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

const CATEGORIES = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'I', 'X'] as const;
const STATUSES = [
  'verified_official',
  'verified_official_multiple',
  'ownership_secondary',
  'needs_review',
  'closed_or_moved',
] as const;
const HOSPITALS = new Set(['A', 'B', 'C', 'D', 'E', 'F']);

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
  t,
}: {
  rows: DirectoryRow[];
  selected?: string;
  onSelect: (id: string) => void;
  t: Translate;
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
          `${row.common_name ?? row.official_name}${approximate ? t('dir.approximate') : ''}`,
        )
        .on('click', () => onSelect(row.id))
        .addTo(layer.current);
    }
  }, [rows, selected, onSelect, t]);
  return <div ref={element} className="directory-map" role="img" aria-label={t('dir.mapAria')} />;
}

export default function HospitalDirectoryPage(props: {
  supabase: SupabaseClient | null;
  mockMode: boolean;
  admin: boolean;
}) {
  const { supabase, mockMode, admin } = props;
  const { t } = useLanguage();
  const categoryLabel = (code: string) => valueLabel(t, 'facility', code);
  const statusLabel = (value: string) => valueLabel(t, 'verification', value);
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
        if (current) setError(loadError instanceof Error ? loadError.message : t('dir.loadFailed'));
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
      setMessage(t('dir.demoSaved'));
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
      setMessage(t('dir.saved'));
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
        {t('dir.loading')}
      </section>
    );
  if (error)
    return (
      <section className="panel">
        <p className="voice-error" role="alert">
          {error}
        </p>
        <p>{t('dir.migration')}</p>
      </section>
    );

  return (
    <section className="directory-page">
      <div className="page-heading">
        <span className="eyebrow">{t('dir.eyebrow')}</span>
        <h1>{t('dir.title')}</h1>
        <p>
          {t('dir.description', { count: rows.length })}
          {mockMode && ` ${t('dir.demoNote')}`}
        </p>
      </div>

      <div className="directory-kpis">
        <div className="panel">
          <strong>{rows.length}</strong>
          <span>{t('dir.records')}</span>
        </div>
        <div className="panel">
          <strong>{recommendableCount}</strong>
          <span>{t('dir.recommendable')}</span>
        </div>
        <div className="panel">
          <strong>{rows.filter((r) => HOSPITALS.has(r.category)).length}</strong>
          <span>{t('dir.hospitals')}</span>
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
          <span>{t('dir.needReview')}</span>
        </div>
      </div>

      <div className="directory-grid">
        <section className="panel">
          <h2>{t('dir.byCategory')}</h2>
          <table className="data-table compact">
            <tbody>
              {CATEGORIES.map((code) => (
                <tr key={code}>
                  <td>{categoryLabel(code)}</td>
                  <td>{byCategory[code] ?? 0}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <h2>{t('dir.byZone')}</h2>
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
          <h2>{t('dir.map')}</h2>
          <FacilityMap rows={filtered} selected={selectedId} onSelect={select} t={t} />
          <small>{t('dir.mapLegend')}</small>
        </section>
      </div>

      {selected && draft && (
        <section className="panel directory-detail" aria-label={t('dir.selected')}>
          <h2>{selected.official_name}</h2>
          <p>
            {categoryLabel(selected.category)} · {selected.department}
          </p>
          <p>
            {selected.address ?? t('dir.addressUnknown')}
            {selected.pincode && !selected.address?.includes(selected.pincode)
              ? ` · ${selected.pincode}`
              : ''}
          </p>
          <p>
            {t('dir.location')}: {selected.coordinate_accuracy ?? t('dir.notPlaced')}
            {selected.coordinate_source ? ` (${selected.coordinate_source})` : ''}
          </p>
          <p>
            {t('dir.allDay')}: {selected.emergency_24x7} · {t('dir.access')}: {selected.access}
          </p>
          {selected.source_urls && (
            <p>
              {t('dir.sources')}:{' '}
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
                {t('dir.verification')}
                <select
                  value={draft.verification_status}
                  onChange={(event) =>
                    setDraft({ ...draft, verification_status: event.target.value })
                  }
                >
                  {STATUSES.map((value) => (
                    <option key={value} value={value}>
                      {statusLabel(value)}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                {t('dir.officialPhone')}
                <input
                  value={draft.phone}
                  onChange={(event) => setDraft({ ...draft, phone: event.target.value })}
                />
              </label>
              <label>
                {t('dir.evidence')}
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
                {t('dir.save')}
              </button>
              {message && <p role="status">{message}</p>}
            </div>
          ) : (
            <p>
              <small>{t('dir.adminOnly')}</small>
            </p>
          )}
        </section>
      )}

      <section className="panel">
        <div className="directory-filters">
          <input
            aria-label={t('dir.search')}
            placeholder={t('dir.searchPlaceholder')}
            value={query}
            onChange={(event) => setQuery(event.target.value)}
          />
          <select
            aria-label={t('dir.category')}
            value={category}
            onChange={(event) => setCategory(event.target.value)}
          >
            <option value="all">{t('dir.allCategories')}</option>
            {CATEGORIES.map((code) => (
              <option key={code} value={code}>
                {categoryLabel(code)}
              </option>
            ))}
          </select>
          <select
            aria-label={t('dir.status')}
            value={status}
            onChange={(event) => setStatus(event.target.value)}
          >
            <option value="all">{t('dir.allStatuses')}</option>
            {STATUSES.map((value) => (
              <option key={value} value={value}>
                {statusLabel(value)}
              </option>
            ))}
          </select>
          <label>
            <input
              type="checkbox"
              checked={onlyRecommendable}
              onChange={(event) => setOnlyRecommendable(event.target.checked)}
            />
            {t('dir.recommendableOnly')}
          </label>
        </div>
        {filtered.length ? (
          <div className="directory-table-wrap">
            <table className="data-table" data-testid="directory-table">
              <thead>
                <tr>
                  <th>{t('col.facility')}</th>
                  <th>{t('col.type')}</th>
                  <th>{t('col.address')}</th>
                  <th>{t('col.phone')}</th>
                  <th>{t('dir.status')}</th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((row) => (
                  <tr key={row.id} className={row.id === selectedId ? 'selected' : undefined}>
                    <td>
                      <button className="link-button" onClick={() => select(row.id)}>
                        {row.common_name ?? row.official_name}
                      </button>
                      {!row.in_gcc && <small> · {t('dir.outsideGcc')}</small>}
                    </td>
                    <td>{categoryLabel(row.category)}</td>
                    <td>{row.address ?? t('dir.unknown')}</td>
                    <td>{row.phone ?? '—'}</td>
                    <td>
                      <span
                        className={`directory-status directory-status-${row.verification_status}`}
                      >
                        {statusLabel(row.verification_status)}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p>{t('dir.noMatch')}</p>
        )}
      </section>

      {admin && !mockMode && (
        <section className="panel">
          <h2>{t('dir.candidates')}</h2>
          <p>
            <small>{t('dir.candidatesHint')}</small>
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
                    {t('dir.duplicate')}
                  </button>{' '}
                  <button
                    className="outline-button"
                    onClick={() => void review(candidate, 'rejected')}
                  >
                    {t('dir.notGovernment')}
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <p>{t('dir.noCandidates')}</p>
          )}
        </section>
      )}
    </section>
  );
}
