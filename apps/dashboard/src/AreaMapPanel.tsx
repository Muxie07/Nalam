/**
 * Surveillance map: one circle per area callers named, coloured by the most serious call there
 * (green no fever, orange fever, red danger sign or possible dengue). Built from real call
 * records only.
 */
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { useEffect, useMemo, useRef, useState } from 'react';
import { type AreaPoint, areaPoints } from './area-points';
import type { MonitoringRow } from './monitoring';

const COLOURS: Record<AreaPoint['tone'], string> = {
  green: '#1d8a4a',
  orange: '#e07b00',
  red: '#c0262d',
};
const LABELS: Record<AreaPoint['tone'], string> = {
  green: 'No fever',
  orange: 'Fever',
  red: 'Danger sign / possible dengue',
};
const PERIODS: Array<[string, number | null]> = [
  ['Last 72 hours', 3],
  ['Last 7 days', 7],
  ['Last 30 days', 30],
  ['All calls', null],
];

/** Area names come from what callers said: never trust them as HTML. */
const escapeHtml = (value: string) =>
  value.replace(/[&<>"']/g, (char) => `&#${char.charCodeAt(0)};`);

function AreaMap({ points }: { points: AreaPoint[] }) {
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
          `<strong>${escapeHtml(point.area)}</strong><br>${point.calls} call${point.calls === 1 ? '' : 's'}: ` +
            `${point.noFever} no fever, ${point.fever} fever, ${point.serious} danger / possible dengue` +
            point.sources.map((source) => `<br><small>${escapeHtml(source)}</small>`).join(''),
        )
        .addTo(layer.current);
    }
  }, [points]);
  return (
    <div
      ref={element}
      className="directory-map"
      role="img"
      aria-label="Map of areas reported on calls, coloured by fever status"
    />
  );
}

export default function AreaMapPanel({ rows }: { rows: MonitoringRow[] }) {
  const [days, setDays] = useState<number | null>(30);
  const { points, unplaced } = useMemo(() => {
    const since = days === null ? 0 : Date.now() - days * 86_400_000;
    return areaPoints(rows.filter((row) => new Date(row.startedAt).getTime() >= since));
  }, [rows, days]);
  return (
    <div className="table-panel">
      <div className="table-toolbar">
        <div>
          <strong>Area map</strong>
          <small>One circle per area named on a call. Bigger circle, more calls.</small>
        </div>
        <div className="report-filters" role="group" aria-label="Period">
          {PERIODS.map(([label, value]) => (
            <button
              key={label}
              className={`filter-chip ${days === value ? 'active' : ''}`}
              aria-pressed={days === value}
              onClick={() => setDays(value)}
            >
              {label}
            </button>
          ))}
        </div>
      </div>
      <div className="sheet-legend">
        <span className="tone-chip tone-green">No fever</span>
        <span className="tone-chip tone-orange">Fever</span>
        <span className="tone-chip tone-red">Danger sign or possible dengue</span>
      </div>
      <AreaMap points={points} />
      {points.length ? (
        <div className="table-scroll">
          <table data-testid="area-table">
            <thead>
              <tr>
                <th>Area</th>
                <th>Calls</th>
                <th>No fever</th>
                <th>Fever</th>
                <th>Danger / possible dengue</th>
                <th>Map colour</th>
                <th>Calls behind it</th>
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
                  <td className={`sheet-cell tone-${point.tone}`}>{LABELS[point.tone]}</td>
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
          <strong>No areas in this period</strong>
          <p>When a caller agrees to the note and names their area, it appears here as a circle.</p>
        </div>
      )}
      {unplaced.length > 0 && (
        <p className="map-note">
          Named on calls but not in the Chennai place list, so not on the map: {unplaced.join(', ')}
          .
        </p>
      )}
    </div>
  );
}
