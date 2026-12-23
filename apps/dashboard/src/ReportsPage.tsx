/**
 * Reports: every phone call as one spreadsheet row (household, fever, symptoms, emergency),
 * with search, filters, an expandable transcript and an Excel download of what is shown.
 */
import { Fragment, useMemo, useState } from 'react';
import type { Lang, MessageKey } from './i18n';
import { useLanguage } from './language';
import {
  emergencyTone,
  feverLabel,
  feverTone,
  type MonitoringRow,
  monitoringWorkbook,
} from './monitoring';

type Filter = 'all' | 'fever' | 'no-fever' | 'emergency';

const FILTERS: Array<[Filter, MessageKey]> = [
  ['all', 'reports.filterAll'],
  ['fever', 'reports.filterFever'],
  ['no-fever', 'reports.filterNoFever'],
  ['emergency', 'reports.filterEmergency'],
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
function download(rows: MonitoringRow[], lang: Lang) {
  const bytes = monitoringWorkbook(rows, lang);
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
  sample?: boolean;
  loadRecording?: (callId: string) => Promise<string>;
}) {
  const { lang, t } = useLanguage();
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
          <span className="eyebrow">{t('reports.eyebrow')}</span>
          <h1>{t('reports.title')}</h1>
          <p>{t('reports.description')}</p>
        </div>
        <button
          data-testid="download-excel"
          className="primary-button"
          onClick={() => download(shown, lang)}
          disabled={!shown.length}
        >
          {t('reports.download', { count: shown.length })}
        </button>
      </div>

      {props.sample && (
        <div className="campaign-notice" role="note">
          <span>◎</span>
          <div>
            <strong>{t('reports.sampleTitle')}</strong>
            <p>{t('reports.sampleText')}</p>
          </div>
        </div>
      )}
      <div className="report-summary">
        <div>
          <strong>{counts.calls}</strong>
          <span>{t('reports.summaryCalls')}</span>
        </div>
        <div className="summary-orange">
          <strong>{counts.fever}</strong>
          <span>{t('reports.summaryFever')}</span>
        </div>
        <div className="summary-red">
          <strong>{counts.emergency}</strong>
          <span>{t('reports.summaryDanger')}</span>
        </div>
        <div className="summary-red">
          <strong>{counts.dengue}</strong>
          <span>{t('reports.summaryDengue')}</span>
        </div>
      </div>

      <div className="table-panel">
        <div className="table-toolbar report-toolbar">
          <div className="report-filters" role="group" aria-label={t('reports.filterAria')}>
            {FILTERS.map(([value, label]) => (
              <button
                key={value}
                className={`filter-chip ${filter === value ? 'active' : ''}`}
                onClick={() => setFilter(value)}
                aria-pressed={filter === value}
              >
                {t(label)}
              </button>
            ))}
          </div>
          <input
            className="report-search"
            type="search"
            placeholder={t('reports.searchPlaceholder')}
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            aria-label={t('reports.searchAria')}
          />
        </div>
        <div className="sheet-legend">
          <span className="tone-chip tone-orange">{t('reports.legendFever')}</span>
          <span className="tone-chip tone-green">{t('reports.legendNoFever')}</span>
          <span className="tone-chip tone-red">{t('reports.legendEmergency')}</span>
        </div>
        {shown.length ? (
          <div className="table-scroll sheet-scroll">
            <table className="sheet" data-testid="reports-sheet">
              <thead>
                <tr>
                  <th className="sheet-index">#</th>
                  <th>{t('col.date')}</th>
                  <th>{t('col.contact')}</th>
                  <th>{t('col.area')}</th>
                  <th>{t('col.fever')}</th>
                  <th>{t('col.symptoms')}</th>
                  <th>{t('col.emergency')}</th>
                  <th>{t('col.outcome')}</th>
                  <th>{t('col.transcript')}</th>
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
                      <td className={`sheet-cell tone-${feverTone(row)}`}>
                        {feverLabel(row, lang)}
                      </td>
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
                            {open === row.callId ? t('reports.hide') : t('reports.view')}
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
                            <strong>{t('common.recording')}</strong>
                            {!row.recorded ? (
                              <span>{t('reports.noRecording')}</span>
                            ) : audio[row.callId] === 'loading' ? (
                              <span>{t('reports.loadingRecording')}</span>
                            ) : audio[row.callId] === 'failed' || !audio[row.callId] ? (
                              <span>{t('reports.recordingFailed')}</span>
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
            <strong>{props.rows.length ? t('reports.noMatch') : t('reports.noCalls')}</strong>
            <p>{props.rows.length ? t('reports.noMatchHint') : t('reports.noCallsHint')}</p>
          </div>
        )}
      </div>
    </>
  );
}
