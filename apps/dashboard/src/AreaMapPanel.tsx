/**
 * Surveillance map: one circle per area callers named, coloured by the most serious call there
 * (green no fever, orange fever, red danger sign or possible dengue). Built from real call
 * records only.
 */
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { useEffect, useMemo, useRef, useState } from 'react';
import { type AreaPoint, areaPoints } from './area-points';
import type { MessageKey, Translate } from './i18n';
import { useLanguage } from './language';
import type { MonitoringRow } from './monitoring';

const COLOURS: Record<AreaPoint['tone'], string> = {
  green: '#1d8a4a',
  orange: '#e07b00',
  red: '#c0262d',
};
const LABELS: Record<AreaPoint['tone'], MessageKey> = {
  green: 'map.green',
  orange: 'map.orange',
  red: 'map.red',
};
const PERIODS: Array<[MessageKey, number | null]> = [
  ['map.last72h', 3],
  ['map.last7d', 7],
  ['map.last30d', 30],
  ['map.allCalls', null],
];

/** Area names come from what callers said: never trust them as HTML. */
const escapeHtml = (value: string) =>
  value.replace(/[&<>"']/g, (char) => `&#${char.charCodeAt(0)};`);

function AreaMap({ points, t }: { points: AreaPoint[]; t: Translate }) {
  const element = useRef<HTMLDivElement>(null);
  const map = useRef<L.Map | null>(null);
  const layer = useRef<L.LayerGroup | null>(null);
  useEffect(() => {
    if (!element.current || map.current) return;
    map.current = L.map(element.current, { scrollWheelZoom: false }).setView([13.06, 80.22], 11);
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
    for (const point of points) {
      L.circleMarker([point.lat, point.lng], {
        radius: Math.min(8 + point.calls * 2, 22),
        color: COLOURS[point.tone],
        fillColor: COLOURS[point.tone],
        weight: 2,
        fillOpacity: 0.55,
      })
        .bindTooltip(
          `<strong>${escapeHtml(point.area)}</strong><br>` +
            escapeHtml(
              t(point.calls === 1 ? 'map.tooltipOne' : 'map.tooltipOther', {
                count: point.calls,
                noFever: point.noFever,
                fever: point.fever,
                serious: point.serious,
              }),
            ) +
            point.sources.map((source) => `<br><small>${escapeHtml(source)}</small>`).join(''),
        )
        .addTo(layer.current);
    }
  }, [points, t]);
  return <div ref={element} className="directory-map" role="img" aria-label={t('map.aria')} />;
}

export default function AreaMapPanel({ rows }: { rows: MonitoringRow[] }) {
  const { t } = useLanguage();
  const [days, setDays] = useState<number | null>(30);
  const { points, unplaced } = useMemo(() => {
    const since = days === null ? 0 : Date.now() - days * 86_400_000;
    return areaPoints(rows.filter((row) => new Date(row.startedAt).getTime() >= since));
  }, [rows, days]);
  return (
    <div className="table-panel">
      <div className="table-toolbar">
        <div>
          <strong>{t('map.title')}</strong>
          <small>{t('map.hint')}</small>
        </div>
        <div className="report-filters" role="group" aria-label={t('map.period')}>
          {PERIODS.map(([label, value]) => (
            <button
              key={label}
              className={`filter-chip ${days === value ? 'active' : ''}`}
              aria-pressed={days === value}
              onClick={() => setDays(value)}
            >
              {t(label)}
            </button>
          ))}
        </div>
      </div>
      <div className="sheet-legend">
        <span className="tone-chip tone-green">{t('map.green')}</span>
        <span className="tone-chip tone-orange">{t('map.orange')}</span>
        <span className="tone-chip tone-red">{t('map.legendRed')}</span>
      </div>
      <AreaMap points={points} t={t} />
      {points.length ? (
        <div className="table-scroll">
          <table data-testid="area-table">
            <thead>
              <tr>
                <th>{t('col.area')}</th>
                <th>{t('col.calls')}</th>
                <th>{t('col.noFever')}</th>
                <th>{t('col.fever')}</th>
                <th>{t('col.serious')}</th>
                <th>{t('col.mapColour')}</th>
                <th>{t('col.sources')}</th>
              </tr>
            </thead>
            <tbody>
              {points.map((point) => (
                <tr key={point.area}>
                  <td>
                    <strong>{point.area}</strong>
                  </td>
                  <td>{point.calls}</td>
                  <td>{point.noFever}</td>
                  <td>{point.fever}</td>
                  <td>{point.serious}</td>
                  <td className={`sheet-cell tone-${point.tone}`}>{t(LABELS[point.tone])}</td>
                  <td>
                    {point.sources.map((source) => (
                      <div key={source}>
                        <small>{source}</small>
                      </div>
                    ))}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="empty-state">
          <div className="empty-mark">◉</div>
          <strong>{t('map.empty')}</strong>
          <p>{t('map.emptyHint')}</p>
        </div>
      )}
      {unplaced.length > 0 && (
        <p className="map-note">{t('map.unplaced', { areas: unplaced.join(', ') })}</p>
      )}
    </div>
  );
}
