/**
 * Reports: every phone call as one spreadsheet row (household, fever, symptoms, emergency),
 * with search, filters, an expandable transcript and an Excel download of what is shown.
 */
import { Fragment, useMemo, useState } from 'react';
import { emergencyTone, feverTone, type MonitoringRow, monitoringWorkbook } from './monitoring';

type Filter = 'all' | 'fever' | 'no-fever' | 'emergency';

const FILTERS: Array<[Filter, string]> = [
  ['all', 'All calls'],
  ['fever', 'Fever'],
  ['no-fever', 'No fever'],
  ['emergency', 'Emergency'],
];

function matches(row: MonitoringRow, filter: Filter, search: string): boolean {
  if (filter === 'fever' && row.fever !== 'Yes') return false;
  if (filter === 'no-fever' && row.fever !== 'No') return false;
  if (filter === 'emergency' && row.emergencyKind === 'none') return false;
  if (!search) return true;
  const haystack = [row.contact, row.names, row.area, row.symptoms].join(' ').toLowerCase();
  return haystack.includes(search.toLowerCase());
}

/** Saves the given rows as an Excel file, coloured like the table. */
function download(rows: MonitoringRow[]) {
  const bytes = monitoringWorkbook(rows);
  const blob = new Blob([bytes.slice().buffer], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `nalam-call-reports-${new Date().toISOString().slice(0, 10)}.xlsx`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1_000);
}

export default function ReportsPage(props: {
  rows: MonitoringRow[];
  ta: boolean;
  sample?: boolean;
  loadRecording?: (callId: string) => Promise<string>;
}) {
  const [filter, setFilter] = useState<Filter>('all');
  const [search, setSearch] = useState('');
  const [open, setOpen] = useState<string | null>(null);
  // Playable recording per call: '' while loading or when it could not be fetched.
  const [audio, setAudio] = useState<Record<string, string | 'loading' | 'failed'>>({});
  async function toggle(row: MonitoringRow) {
    const next = open === row.callId ? null : row.callId;
    setOpen(next);
    if (!next || !row.recorded || !props.loadRecording || audio[row.callId]) return;
    setAudio((items) => ({ ...items, [row.callId]: 'loading' }));
    const url = await props.loadRecording(row.callId);
    setAudio((items) => ({ ...items, [row.callId]: url || 'failed' }));
  }
  const shown = useMemo(
    () => props.rows.filter((row) => matches(row, filter, search.trim())),
    [props.rows, filter, search],
  );
  const counts = {
    calls: props.rows.length,
    fever: props.rows.filter((row) => row.fever === 'Yes').length,
    emergency: props.rows.filter((row) => row.emergencyKind === 'danger').length,
    dengue: props.rows.filter((row) => row.emergencyKind === 'possible_dengue').length,
  };
  return (
    <>
      <div className="page-heading">
        <div>
          <span className="eyebrow">REPORTS</span>
          <h1>{props.ta ? 'அழைப்பு அறிக்கைகள்' : 'Call reports'}</h1>
          <p>
            Every phone call as one row: household, fever, symptoms and emergency. Only calls where
            the person agreed to the note have household details. &quot;Possible dengue&quot; is for
            staff only; callers are never told.
          </p>
        </div>
        <button
          data-testid="download-excel"
          className="primary-button"
          onClick={() => download(shown)}
          disabled={!shown.length}
        >
          ⬇ Download Excel ({shown.length})
        </button>
      </div>

      {props.sample && (
        <div className="campaign-notice" role="note">
          <span>◎</span>
          <div>
            <strong>SAMPLE data: demo mode</strong>
            <p>
              These four households are fictional, to show the layout and colours. Real calls appear
              here when the dashboard is connected to the database.
            </p>
          </div>
        </div>
      )}
      <div className="report-summary">
        <div>
          <strong>{counts.calls}</strong>
          <span>Phone calls</span>
        </div>
        <div className="summary-orange">
          <strong>{counts.fever}</strong>
          <span>Households with fever</span>
        </div>
        <div className="summary-red">
          <strong>{counts.emergency}</strong>
          <span>Danger signs</span>
        </div>
        <div className="summary-red">
          <strong>{counts.dengue}</strong>
          <span>Possible dengue (staff only)</span>
        </div>
      </div>

      <div className="table-panel">
        <div className="table-toolbar report-toolbar">
          <div className="report-filters" role="group" aria-label="Filter calls">
            {FILTERS.map(([value, label]) => (
              <button
                key={value}
                className={`filter-chip ${filter === value ? 'active' : ''}`}
                onClick={() => setFilter(value)}
                aria-pressed={filter === value}
              >
                {label}
              </button>
            ))}
          </div>
          <input
            className="report-search"
            type="search"
            placeholder="Search name, area, symptom"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            aria-label="Search reports"
          />
        </div>
        <div className="sheet-legend">
          <span className="tone-chip tone-orange">Fever: yes</span>
          <span className="tone-chip tone-green">Fever: no</span>
          <span className="tone-chip tone-red">Fever with emergency / emergency</span>
        </div>
        {shown.length ? (
          <div className="table-scroll sheet-scroll">
            <table className="sheet" data-testid="reports-sheet">
              <thead>
                <tr>
                  <th className="sheet-index">#</th>
                  <th>Date</th>
                  <th>Contact</th>
                  <th>Area</th>
                  <th>Fever</th>
                  <th>Symptoms</th>
                  <th>Emergency</th>
                  <th>Outcome</th>
                  <th>Transcript</th>
                </tr>
              </thead>
              <tbody>
                {shown.map((row, index) => (
                  <Fragment key={row.callId}>
                    <tr>
                      <td className="sheet-index">{index + 1}</td>
                      <td className="nowrap">{row.date}</td>
                      <td>{row.contact}</td>
                      <td>{row.area || '—'}</td>
                      <td className={`sheet-cell tone-${feverTone(row)}`}>{row.fever}</td>
                      <td className="wide">{row.symptoms || '—'}</td>
                      <td className={`sheet-cell tone-${emergencyTone(row)}`}>
                        {row.emergency || '—'}
                      </td>
                      <td>{row.outcome}</td>
                      <td>
                        {row.transcript || row.recorded ? (
                          <button
                            className="table-link"
                            onClick={() => void toggle(row)}
                            aria-expanded={open === row.callId}
                          >
                            {open === row.callId ? 'Hide' : 'View'}
                          </button>
                        ) : (
                          '—'
                        )}
                      </td>
                    </tr>
                    {open === row.callId && (
                      <tr className="sheet-transcript">
                        <td />
                        <td colSpan={8}>
                          <div className="report-audio">
                            <strong>Recording</strong>
                            {!row.recorded ? (
                              <span>
                                No recording for this call. Only calls to numbers on the recording
                                list are recorded.
                              </span>
                            ) : audio[row.callId] === 'loading' ? (
                              <span>Loading recording…</span>
                            ) : audio[row.callId] === 'failed' || !audio[row.callId] ? (
                              <span>The recording could not be loaded. Try again later.</span>
                            ) : (
                              <audio controls src={audio[row.callId]} />
                            )}
                          </div>
                          {row.transcript && <p className="transcript">{row.transcript}</p>}
                        </td>
                      </tr>
                    )}
                  </Fragment>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="empty-state">
            <div className="empty-mark">⌁</div>
            <strong>{props.rows.length ? 'No calls match' : 'No phone calls yet'}</strong>
            <p>
              {props.rows.length
                ? 'Change the filter or search to see more calls.'
                : 'After a phone call, its row appears here and in the Excel download.'}
            </p>
          </div>
        )}
      </div>
    </>
  );
}
