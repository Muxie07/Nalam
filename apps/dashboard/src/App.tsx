import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { Fragment, lazy, Suspense, useCallback, useEffect, useMemo, useState } from 'react';
import {
  isWithinCallingHours,
  parseCallingWindow,
} from '../../../supabase/functions/_shared/telephony';
import { takeBatch, validateContactsCsv } from '../../../src/domain/data';
import {
  formatDateTime,
  type Lang,
  type MessageKey,
  msg,
  raw,
  render,
  type Text,
  type Translate,
  valueLabel,
} from './i18n';
import { LanguageProvider, useLanguage } from './language';
import {
  buildMonitoringRows,
  type MonitoringRow,
  type MonitoringSymptom,
  sampleMonitoringRows,
} from './monitoring';
import ReportsPage from './ReportsPage';
import VoiceTestPage from './VoiceTestPage';
import WebVoicePage from './WebVoicePage';

// Loaded on demand: it brings the map library.
const HospitalDirectoryPage = lazy(() => import('./HospitalDirectoryPage'));
const AreaMapPanel = lazy(() => import('./AreaMapPanel'));

type Page =
  | 'overview'
  | 'contacts'
  | 'calls'
  | 'reports'
  | 'urgent'
  | 'advisories'
  | 'hospitals'
  | 'surveillance'
  | 'settings'
  | 'voice-test'
  | 'web-voice';
type Contact = {
  id: string;
  name: string;
  phone: string;
  pincode: string | null;
  ward: string | null;
  district: string | null;
  preferred_language: 'ta' | 'en';
  consent_to_call: boolean;
  is_sample?: boolean;
};
type Call = {
  id: string;
  contact_id: string | null;
  contact_name: string | null;
  status: string;
  outcome: string | null;
  consent_status: string;
  urgent: boolean;
  recording_sid?: string | null;
  started_at: string;
  isMock?: boolean;
};
type Advisory = {
  id: string;
  scope: string;
  scope_value: string;
  disease_name_en: string;
  disease_name_ta: string;
  severity: string;
  issued_on: string;
  valid_until: string;
  source_url: string;
  is_sample: boolean;
  user_id?: string | null;
  key_symptoms_ta?: string;
  prevention_ta?: string[];
};
type SavedSettings = {
  cluster_rate_threshold: number;
  cluster_min_reports: number;
  recording_retention_days: number;
  call_time_limit_seconds: number;
  voice: string;
};
type UrgentFlag = {
  id: string;
  call_id: string;
  reason: string;
  created_at: string;
  acknowledged_at: string | null;
};
type Cluster = {
  id: string;
  district: string;
  ward: string | null;
  fever_reports: number;
  total_reached: number;
  rate: number;
  status: 'open' | 'ack' | 'closed';
  window_start: string;
  window_end: string;
};
type Symptom = MonitoringSymptom;
type Report = {
  call_id: string;
  transcript: string | null;
  summary: string;
  sentiment: string | null;
  health_concerns: string[];
  raw_analysis: { confidence_score?: number; status?: string };
};

const mockMode = import.meta.env.VITE_MOCK_MODE !== 'false';
// Phone calling is inactive by default: campaigns are simulated and no provider is contacted.
const telephonyEnabled = !mockMode && import.meta.env.VITE_TELEPHONY_ENABLED === 'true';
// The older Gemini voice test page is kept but hidden; the browser voice demo (Voice demo page)
// uses Gemini Live by default, with Deepgram as the fallback.
const geminiVoiceTestEnabled = import.meta.env.VITE_GEMINI_VOICE_TEST === 'true';
const supabaseUrl = import.meta.env.VITE_SUPABASE_URL ?? '';
const supabaseKey = import.meta.env.VITE_SUPABASE_ANON_KEY ?? '';
const supabase: SupabaseClient | null =
  !mockMode && supabaseUrl && supabaseKey ? createClient(supabaseUrl, supabaseKey) : null;
const pages: Page[] = [
  'overview',
  'contacts',
  'calls',
  'reports',
  'urgent',
  'advisories',
  'hospitals',
  'surveillance',
  'settings',
  'voice-test',
  'web-voice',
];
const symbols: Record<Page, string> = {
  overview: '⌂',
  contacts: '♧',
  calls: '◷',
  reports: '▦',
  urgent: '⚑',
  advisories: '＋',
  hospitals: '✚',
  surveillance: '◉',
  settings: '⚙',
  'voice-test': '♫',
  'web-voice': '◎',
};
const pageLabel = (t: Translate, page: Page) => t(`nav.${page}` as const);
/** Known reasons from validateContactsCsv, shown in the selected language. */
function csvReason(reason: string): Text {
  if (reason.startsWith('Missing columns: '))
    return msg('csv.missingColumns', { columns: reason.slice('Missing columns: '.length) });
  const known: Record<string, MessageKey> = {
    'No contact rows found.': 'csv.noRows',
    'Name is required.': 'csv.nameRequired',
    'Phone must be in E.164 format.': 'csv.phoneFormat',
    'Duplicate phone number; row skipped.': 'csv.duplicate',
  };
  return known[reason] ? msg(known[reason]) : raw(reason);
}
const rowsFor = (
  lang: Lang,
  calls: Call[],
  symptoms: Symptom[],
  flags: UrgentFlag[],
  reports: Report[],
) =>
  // Demo mode has no database: it shows clearly marked SAMPLE rows instead.
  mockMode
    ? sampleMonitoringRows(lang)
    : buildMonitoringRows(calls, symptoms, flags, reports, lang);
const indiaTime = () =>
  new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Kolkata',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).format(new Date());
const callingWindow = parseCallingWindow(
  import.meta.env.VITE_CALL_WINDOW_START,
  import.meta.env.VITE_CALL_WINDOW_END,
);
const clock = (minutes: number) =>
  `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;
const withinCallWindow = () => isWithinCallingHours(new Date(), callingWindow);
const localId = () =>
  globalThis.crypto?.randomUUID?.() ?? `demo-${Date.now()}-${Math.random().toString(16).slice(2)}`;

/** Access token for the browser voice relay. Demo mode has no real session. */
async function webVoiceAccessToken(): Promise<string | null> {
  if (mockMode) return 'mock-session';
  const session = await supabase?.auth.getSession();
  return session?.data.session?.access_token ?? null;
}

export default function App() {
  return (
    <LanguageProvider>
      <Dashboard />
    </LanguageProvider>
  );
}

function Dashboard() {
  const { lang, t } = useLanguage();
  const [userId, setUserId] = useState<string | null>(null);
  const [loggedIn, setLoggedIn] = useState(false);
  const [isAdmin, setIsAdmin] = useState(false);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [loginError, setLoginError] = useState<Text | null>(null);
  const [page, setPage] = useState<Page>('overview');
  const [selectedCall, setSelectedCall] = useState<Call | null>(null);
  const [contacts, setContacts] = useState<Contact[]>([]);
  const [calls, setCalls] = useState<Call[]>([]);
  // Campaign simulations live only in this tab, apart from telephone records and statistics.
  const [simulations, setSimulations] = useState<Call[]>([]);
  const [symptoms, setSymptoms] = useState<Symptom[]>([]);
  const [reports, setReports] = useState<Report[]>([]);
  const [advisories, setAdvisories] = useState<Advisory[]>([]);
  const [savedSettings, setSavedSettings] = useState<SavedSettings | null>(null);
  const [urgentFlags, setUrgentFlags] = useState<UrgentFlag[]>([]);
  const [clusters, setClusters] = useState<Cluster[]>([]);
  const [selectedContacts, setSelectedContacts] = useState<string[]>([]);
  // Kept as message keys so a notice follows a language switch.
  const [notice, setNotice] = useState<Text[] | null>(null);
  const [importText, setImportText] = useState('');
  const [busy, setBusy] = useState(false);
  const [recordingUrl, setRecordingUrl] = useState('');
  const [newContact, setNewContact] = useState({
    name: '',
    phone: '',
    district: '',
    consent: false,
  });

  const refresh = useCallback(async () => {
    if (!supabase || !userId) return;
    const results = await Promise.all([
      supabase
        .from('contacts')
        .select('*')
        .eq('user_id', userId)
        .eq('is_sample', false)
        .order('created_at', { ascending: false })
        .limit(500),
      supabase
        .from('calls')
        .select('*')
        .eq('user_id', userId)
        .order('started_at', { ascending: false })
        .limit(300),
      supabase
        .from('symptom_reports')
        .select('*')
        .eq('user_id', userId)
        .order('captured_at', { ascending: false })
        .limit(300),
      supabase
        .from('call_reports')
        .select('*')
        .eq('user_id', userId)
        .order('processed_at', { ascending: false })
        .limit(300),
      supabase
        .from('advisories')
        .select('*')
        .or(`user_id.is.null,user_id.eq.${userId}`)
        .eq('is_sample', false)
        .order('issued_on', { ascending: false })
        .limit(200),
      supabase.from('settings').select('*').eq('user_id', userId).limit(1),
      supabase
        .from('urgent_flags')
        .select('*')
        .eq('user_id', userId)
        .order('created_at', { ascending: false })
        .limit(200),
      supabase
        .from('outbreak_clusters')
        .select('*')
        .eq('user_id', userId)
        .order('window_end', { ascending: false })
        .limit(200),
    ]);
    setContacts((results[0].data ?? []) as Contact[]);
    setCalls((results[1].data ?? []) as Call[]);
    setSymptoms((results[2].data ?? []) as Symptom[]);
    setReports((results[3].data ?? []) as Report[]);
    setAdvisories((results[4].data ?? []) as Advisory[]);
    setSavedSettings(((results[5].data ?? [])[0] as SavedSettings | undefined) ?? null);
    setUrgentFlags((results[6].data ?? []) as UrgentFlag[]);
    setClusters((results[7].data ?? []) as Cluster[]);
    const failed = results.find((result) => result.error);
    if (failed?.error) setNotice([msg('notice.loadFailed')]);
  }, [userId]);

  useEffect(() => {
    if (mockMode || !supabase) return;
    void supabase.auth.getSession().then(({ data }) => {
      const user = data.session?.user;
      if (user) {
        setUserId(user.id);
        setLoggedIn(true);
        setIsAdmin(user.app_metadata?.role === 'admin');
      }
    });
    const { data } = supabase.auth.onAuthStateChange((_event, session) => {
      setUserId(session?.user.id ?? null);
      setLoggedIn(Boolean(session?.user));
      setIsAdmin(session?.user.app_metadata?.role === 'admin');
    });
    return () => data.subscription.unsubscribe();
  }, []);
  useEffect(() => {
    if (loggedIn && !mockMode) void refresh();
  }, [loggedIn, refresh]);
  // Calls end and save their records after the page was loaded: keep the call pages current.
  const watching = page === 'calls' || page === 'reports' || Boolean(selectedCall);
  useEffect(() => {
    if (!loggedIn || mockMode || !watching) return;
    void refresh();
    const timer = setInterval(() => void refresh(), 10_000);
    return () => clearInterval(timer);
  }, [loggedIn, refresh, watching]);
  useEffect(() => {
    if (!loggedIn || mockMode || !supabase || !userId) return;
    const channel = supabase
      .channel(`urgent-${userId}`)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'urgent_flags', filter: `user_id=eq.${userId}` },
        () => void refresh(),
      )
      .subscribe();
    return () => {
      void supabase.removeChannel(channel);
    };
  }, [loggedIn, refresh, userId]);

  const feverHouseholds = useMemo(
    () => symptoms.filter((item) => item.anyone_with_fever).length,
    [symptoms],
  );
  const consentRate = calls.length
    ? Math.round(
        (calls.filter((call) => call.consent_status === 'given').length / calls.length) * 100,
      )
    : 0;
  const openUrgent = urgentFlags.filter((flag) => !flag.acknowledged_at).length;
  const monitoring = useMemo(
    () => rowsFor(lang, calls, symptoms, urgentFlags, reports),
    [lang, calls, symptoms, urgentFlags, reports],
  );
  const reportForCall = selectedCall
    ? reports.find((report) => report.call_id === selectedCall.id)
    : undefined;
  const symptomsForCall = selectedCall
    ? symptoms.find((item) => item.call_id === selectedCall.id)
    : undefined;

  async function signIn(event: React.FormEvent) {
    event.preventDefault();
    setLoginError(null);
    if (mockMode) {
      setLoggedIn(true);
      setIsAdmin(true);
      setUserId('demo-operator');
      setNotice([msg('notice.demoActive')]);
      return;
    }
    if (!supabase) {
      setLoginError(msg('login.configMissing'));
      return;
    }
    const { data, error } = await supabase.auth.signInWithPassword({ email, password });
    if (error) {
      setLoginError(raw(error.message));
      return;
    }
    setUserId(data.user.id);
    setIsAdmin(data.user.app_metadata?.role === 'admin');
    setLoggedIn(true);
  }
  async function signOut() {
    if (supabase) await supabase.auth.signOut();
    setLoggedIn(false);
    setIsAdmin(false);
    setUserId(null);
    setSelectedCall(null);
    setSimulations([]);
    setPage('overview');
  }

  async function importContacts() {
    const parsed = validateContactsCsv(
      importText,
      contacts.map((contact) => contact.phone),
    );
    if (!parsed.rows.length) {
      setNotice(
        parsed.errors.length
          ? parsed.errors.flatMap((item) => [
              msg('notice.csvLine', { line: item.line }),
              csvReason(item.reason),
            ])
          : [msg('notice.noValidRows')],
      );
      return;
    }
    const skipped = parsed.errors.length
      ? [msg('notice.rowsSkipped', { count: parsed.errors.length })]
      : [];
    if (mockMode) {
      const rows = parsed.rows.map((row) => ({
        id: `demo-contact-${Date.now()}-${Math.random().toString(16).slice(2)}`,
        name: row.name,
        phone: row.phone,
        pincode: row.pincode ?? null,
        ward: row.ward ?? null,
        district: row.district ?? null,
        preferred_language: row.preferredLanguage,
        consent_to_call: row.consentToCall,
      }));
      setContacts((current) => [...rows, ...current]);
      setNotice([
        msg(rows.length === 1 ? 'notice.importedDemoOne' : 'notice.importedDemoOther', {
          count: rows.length,
        }),
        ...skipped,
      ]);
    } else if (supabase && userId) {
      const rows = parsed.rows.map((row) => ({
        name: row.name,
        phone: row.phone,
        pincode: row.pincode ?? null,
        ward: row.ward ?? null,
        district: row.district ?? null,
        preferred_language: row.preferredLanguage,
        consent_to_call: row.consentToCall,
        user_id: userId,
        is_sample: false,
      }));
      const { error } = await supabase.from('contacts').insert(rows);
      if (error) {
        setNotice([msg('notice.importFailed', { error: error.message })]);
        return;
      }
      await refresh();
      setNotice([msg('notice.imported', { count: rows.length }), ...skipped]);
    }
    setImportText('');
  }

  async function addContact(event: React.FormEvent) {
    event.preventDefault();
    const parsed = validateContactsCsv(
      `name,phone,district,consent_to_call\n${JSON.stringify(newContact.name)},${newContact.phone},${newContact.district},${newContact.consent}`,
      contacts.map((contact) => contact.phone),
    );
    if (parsed.rows.length !== 1) {
      setNotice([
        parsed.errors[0] ? csvReason(parsed.errors[0].reason) : msg('notice.contactNotAdded'),
      ]);
      return;
    }
    const row = parsed.rows[0];
    if (mockMode)
      setContacts((current) => [
        {
          id: localId(),
          name: row.name,
          phone: row.phone,
          pincode: null,
          ward: null,
          district: row.district ?? null,
          preferred_language: 'ta',
          consent_to_call: row.consentToCall,
        },
        ...current,
      ]);
    else if (supabase && userId) {
      const { error } = await supabase.from('contacts').insert({
        name: row.name,
        phone: row.phone,
        district: row.district ?? null,
        consent_to_call: row.consentToCall,
        user_id: userId,
        is_sample: false,
      });
      if (error) {
        setNotice([msg('notice.addContactFailed', { error: error.message })]);
        return;
      }
      await refresh();
    }
    setNewContact({ name: '', phone: '', district: '', consent: false });
    setNotice([msg('notice.contactAdded')]);
  }

  async function updateContact(id: string, values: Record<string, string | boolean>) {
    const patch = {
      name: String(values.name ?? ''),
      phone: String(values.phone ?? ''),
      district: String(values.district ?? '') || null,
      consent_to_call: values.consent_to_call === true,
    };
    if (mockMode)
      setContacts((rows) => rows.map((row) => (row.id === id ? { ...row, ...patch } : row)));
    else if (supabase && userId) {
      const { error } = await supabase
        .from('contacts')
        .update(patch)
        .eq('id', id)
        .eq('user_id', userId);
      if (error) {
        setNotice([msg('notice.updateContactFailed', { error: error.message })]);
        return;
      }
      await refresh();
    }
    setNotice([msg('notice.contactUpdated')]);
  }

  async function deleteContact(contact: Contact) {
    if (!window.confirm(t('confirm.deleteContact', { name: contact.name }))) return;
    if (mockMode) setContacts((rows) => rows.filter((row) => row.id !== contact.id));
    else if (supabase && userId) {
      const { error } = await supabase
        .from('contacts')
        .delete()
        .eq('id', contact.id)
        .eq('user_id', userId);
      if (error) {
        setNotice([msg('notice.deleteContactFailed', { error: error.message })]);
        return;
      }
      await refresh();
    }
    setSelectedContacts((ids) => ids.filter((id) => id !== contact.id));
    setNotice([msg('notice.contactDeleted')]);
  }

  async function startCalls() {
    if (busy) return;
    const targets = contacts.filter(
      (contact) =>
        contact.consent_to_call &&
        (!selectedContacts.length || selectedContacts.includes(contact.id)),
    );
    if (!targets.length) {
      setNotice([msg('notice.selectConsented')]);
      return;
    }
    const { batch, remaining } = takeBatch(targets);
    const remainingNote = remaining.length
      ? [msg('notice.remaining', { count: remaining.length })]
      : [];
    if (telephonyEnabled && !withinCallWindow()) {
      setNotice([
        msg('notice.callWindow', {
          start: clock(callingWindow.startMinutes),
          end: clock(callingWindow.endMinutes),
        }),
      ]);
      return;
    }
    setBusy(true);
    if (!telephonyEnabled) {
      await new Promise((resolve) => window.setTimeout(resolve, 300));
      const newCalls = batch.map((contact) => ({
        id: localId(),
        contact_id: contact.id,
        contact_name: contact.name,
        status: 'simulated',
        outcome: null,
        consent_status: 'unknown',
        urgent: false,
        started_at: new Date().toISOString(),
        isMock: true,
      }));
      setSimulations((current) => [...newCalls, ...current]);
      setSelectedCall(null);
      setPage('calls');
      setNotice([
        msg(newCalls.length === 1 ? 'notice.simulationsOne' : 'notice.simulationsOther', {
          count: newCalls.length,
        }),
        ...remainingNote,
      ]);
    } else if (supabase) {
      const { data } = await supabase.auth.getSession();
      const response = await fetch(`${supabaseUrl.replace(/\/$/, '')}/functions/v1/outbound-call`, {
        method: 'POST',
        headers: {
          apikey: supabaseKey,
          Authorization: `Bearer ${data.session?.access_token ?? ''}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ contact_ids: batch.map((contact) => contact.id) }),
      });
      const result = (await response.json()) as {
        error?: string;
        started?: number;
        pending_contact_ids?: string[];
        queued_contact_ids?: string[];
        results?: Array<{
          status: string;
          failure_code?: string;
          failure_stage?: string;
          failure_message?: string;
        }>;
      };
      const pending = result.pending_contact_ids ?? [];
      const queued = result.queued_contact_ids ?? [];
      const failed = result.results?.filter((item) => item.status === 'failed').length ?? 0;
      const failureDetails = [
        ...new Set(
          result.results
            ?.filter((item) => item.status === 'failed')
            .map((item) => {
              if (item.failure_code === 'twilio_trial_parameters_restricted') {
                return t('notice.trialRestricted');
              }
              // Codes, stages and provider messages are diagnostics: shown as received.
              const code = item.failure_stage
                ? t('notice.failureStage', {
                    code: item.failure_code ?? '',
                    stage: item.failure_stage,
                  })
                : item.failure_code;
              return item.failure_code
                ? `${code}${item.failure_message ? `: ${item.failure_message}` : ''}`
                : undefined;
            })
            .filter((item): item is string => Boolean(item)),
        ),
      ];
      setSelectedContacts(
        response.ok
          ? [...pending, ...remaining.map((contact) => contact.id)]
          : targets.map((contact) => contact.id),
      );
      // The banner counts calls started by this click; also show everything on the line now,
      // so a second campaign during a call does not read as "only one call is live".
      const { count: onLine } = await supabase
        .from('calls')
        .select('id', { count: 'exact', head: true })
        .eq('status', 'active');
      setNotice(
        response.ok
          ? [
              msg('notice.callsStarted', { count: result.started ?? 0 }),
              ...(onLine ? [msg('notice.onLine', { count: onLine })] : []),
              ...remainingNote,
              ...(pending.length ? [msg('notice.pendingRetry', { count: pending.length })] : []),
              ...(queued.length ? [msg('notice.queued', { count: queued.length })] : []),
              ...(failed
                ? [
                    msg('notice.callsFailed', { count: failed }),
                    failureDetails.length
                      ? msg('notice.diagnostic', { details: failureDetails.join(', ') })
                      : msg('notice.reviewLog'),
                  ]
                : []),
            ]
          : [msg('notice.campaignFailed', { error: result.error ?? response.statusText })],
      );
      await refresh();
    }
    setBusy(false);
    if (!telephonyEnabled) setSelectedContacts(remaining.map((contact) => contact.id));
  }

  async function acknowledgeUrgent(flag: UrgentFlag) {
    if (mockMode)
      setUrgentFlags((items) =>
        items.map((item) =>
          item.id === flag.id ? { ...item, acknowledged_at: new Date().toISOString() } : item,
        ),
      );
    else if (supabase && userId) {
      const { error } = await supabase
        .from('urgent_flags')
        .update({ acknowledged_at: new Date().toISOString(), acknowledged_by: userId })
        .eq('id', flag.id)
        .eq('user_id', userId);
      if (error) setNotice([msg('notice.ackFailed', { error: error.message })]);
      else await refresh();
    }
  }
  /** A danger call saved before alerts were written: record its alert as already handled. */
  async function handleDangerCall(row: MonitoringRow) {
    const now = new Date().toISOString();
    // The stored reason stays in English, whatever language the dashboard shows.
    const stored = rowsFor('en', calls, symptoms, urgentFlags, reports).find(
      (item) => item.callId === row.callId,
    );
    const reason = (stored?.symptoms || 'Danger sign reported').slice(0, 500);
    if (mockMode) {
      setUrgentFlags((items) => [
        ...items,
        { id: localId(), call_id: row.callId, reason, created_at: now, acknowledged_at: now },
      ]);
      return;
    }
    if (!supabase || !userId) return;
    const { error } = await supabase.from('urgent_flags').insert({
      call_id: row.callId,
      reason,
      user_id: userId,
      acknowledged_at: now,
      acknowledged_by: userId,
    });
    if (error) setNotice([msg('notice.markHandledFailed', { error: error.message })]);
    else await refresh();
  }
  async function acknowledgeCluster(cluster: Cluster) {
    if (mockMode)
      setClusters((items) =>
        items.map((item) => (item.id === cluster.id ? { ...item, status: 'ack' } : item)),
      );
    else if (supabase && userId) {
      const { error } = await supabase
        .from('outbreak_clusters')
        .update({ status: 'ack' })
        .eq('id', cluster.id)
        .eq('user_id', userId);
      if (error) setNotice([msg('notice.ackSignalFailed', { error: error.message })]);
      else await refresh();
    }
  }
  async function saveSetting(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    if (mockMode) {
      setNotice([msg('notice.demoSettings')]);
      return;
    }
    if (supabase && userId) {
      const { error } = await supabase.from('settings').upsert({
        user_id: userId,
        cluster_rate_threshold: Number(form.get('rate')),
        cluster_min_reports: Number(form.get('minimum')),
        call_time_limit_seconds: Number(form.get('limit')),
        voice: String(form.get('voice')),
      });
      setNotice([
        error
          ? msg('notice.settingsFailed', { error: error.message })
          : msg('notice.settingsSaved'),
      ]);
      if (!error) await refresh();
    }
  }
  async function addAdvisory(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const row = {
      scope: String(form.get('scope')),
      scope_value: String(form.get('scope_value')),
      disease_name_en: String(form.get('disease_name_en')),
      disease_name_ta: String(form.get('disease_name_ta')),
      severity: String(form.get('severity')),
      key_symptoms_ta: String(form.get('key_symptoms_ta')),
      prevention_ta: String(form.get('prevention_ta'))
        .split('|')
        .map((item) => item.trim())
        .filter(Boolean),
      issued_on: String(form.get('issued_on')),
      valid_until: String(form.get('valid_until')),
      source_url: String(form.get('source_url')),
      user_id: userId,
      created_by: userId,
      is_sample: false,
    };
    if (mockMode)
      setAdvisories((items) => [
        { ...row, id: localId(), user_id: userId, is_sample: false },
        ...items,
      ]);
    else if (supabase) {
      const { error } = await supabase.from('advisories').insert(row);
      setNotice([
        error
          ? msg('notice.addAdvisoryFailed', { error: error.message })
          : msg('notice.advisoryAdded'),
      ]);
      if (!error) await refresh();
    }
  }
  async function updateAdvisory(id: string, values: Record<string, string | boolean>) {
    const patch = {
      scope: String(values.scope),
      scope_value: String(values.scope_value),
      disease_name_en: String(values.disease_name_en),
      disease_name_ta: String(values.disease_name_ta),
      severity: String(values.severity),
      key_symptoms_ta: String(values.key_symptoms_ta),
      prevention_ta: String(values.prevention_ta)
        .split('|')
        .map((item) => item.trim())
        .filter(Boolean),
      issued_on: String(values.issued_on),
      valid_until: String(values.valid_until),
      source_url: String(values.source_url),
    };
    if (mockMode)
      setAdvisories((items) =>
        items.map((item) => (item.id === id ? { ...item, ...patch } : item)),
      );
    else if (supabase && userId) {
      const { error } = await supabase
        .from('advisories')
        .update(patch)
        .eq('id', id)
        .eq('user_id', userId);
      if (error) {
        setNotice([msg('notice.updateAdvisoryFailed', { error: error.message })]);
        return;
      }
      await refresh();
    }
    setNotice([msg('notice.advisoryUpdated')]);
  }
  async function deleteAdvisory(item: Advisory) {
    const name = lang === 'ta' ? item.disease_name_ta : item.disease_name_en;
    if (!window.confirm(t('confirm.deleteAdvisory', { name }))) return;
    if (mockMode) setAdvisories((rows) => rows.filter((row) => row.id !== item.id));
    else if (supabase && userId) {
      const { error } = await supabase
        .from('advisories')
        .delete()
        .eq('id', item.id)
        .eq('user_id', userId);
      if (error) {
        setNotice([msg('notice.deleteAdvisoryFailed', { error: error.message })]);
        return;
      }
      await refresh();
    }
    setNotice([msg('notice.advisoryDeleted')]);
  }
  async function openCall(call: Call) {
    setSelectedCall(call);
    setRecordingUrl('');
    if (!call.isMock) setRecordingUrl(await loadRecording(call.id));
  }

  /** A playable URL for a call's recording, or '' when there is none. */
  async function loadRecording(callId: string): Promise<string> {
    // Recordings are held by the telephony provider, so they are not fetched while it is inactive.
    if (!telephonyEnabled || !supabase) return '';
    const { data } = await supabase.auth.getSession();
    const response = await fetch(
      `${supabaseUrl.replace(/\/$/, '')}/functions/v1/download-recording`,
      {
        method: 'POST',
        headers: {
          apikey: supabaseKey,
          Authorization: `Bearer ${data.session?.access_token ?? ''}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ callId }),
      },
    );
    return response.ok ? URL.createObjectURL(await response.blob()) : '';
  }

  if (!loggedIn)
    return (
      <Login
        mockMode={mockMode}
        email={email}
        password={password}
        setEmail={setEmail}
        setPassword={setPassword}
        signIn={signIn}
        error={loginError && render(t, loginError)}
        toggle={<LanguageToggle />}
      />
    );
  const localHost = ['localhost', '127.0.0.1'].includes(window.location.hostname);
  const webVoiceAvailable = localHost || Boolean(import.meta.env.VITE_WEB_VOICE_URL);
  const nav = pages
    .filter((item) => item !== 'voice-test' || (localHost && geminiVoiceTestEnabled))
    .filter((item) => item !== 'web-voice' || webVoiceAvailable)
    // The hospital list is the phone agent's data, kept in the project; it has no menu entry.
    .filter((item) => item !== 'hospitals')
    .map((item) => (
      <button
        key={item}
        className={`nav-item ${page === item ? 'active' : ''}`}
        onClick={() => {
          setPage(item);
          setSelectedCall(null);
        }}
      >
        <span className="nav-symbol">{symbols[item]}</span>
        <span>{pageLabel(t, item)}</span>
      </button>
    ));
  return (
    <div className="app-shell">
      <aside className="sidebar">
        <div className="brand">
          <div className="brand-mark">ந</div>
          <div>
            <strong>NALAM</strong>
            <small>நலம்</small>
          </div>
        </div>
        <div className="workspace-label">{t('shell.workspaceLabel')}</div>
        <nav aria-label={t('nav.label')}>{nav}</nav>
        <div className="sidebar-bottom">
          <span className="status-dot" />
          {mockMode ? t('shell.demoOffline') : t('shell.connected')}
          <small>{t('shell.private')}</small>
        </div>
      </aside>
      <main className="main-area">
        <header className="topbar">
          <div className="breadcrumb">
            <span>{t('shell.workspace')}</span>
            <b>/</b>
            <strong>{selectedCall ? t('shell.callDetail') : pageLabel(t, page)}</strong>
          </div>
          <div className="top-actions">
            <span className="clock-chip" title={t('shell.indiaTime')}>
              IST&nbsp; {indiaTime()}
            </span>
            <LanguageToggle />
            <div className="avatar" aria-hidden="true">
              {mockMode ? 'D' : (email[0]?.toUpperCase() ?? 'O')}
            </div>
            <button className="text-button" onClick={() => void signOut()}>
              {t('shell.signOut')}
            </button>
          </div>
        </header>
        <div className="content-wrap">
          {mockMode && (
            <div className="demo-banner">
              <span className="demo-icon">◈</span>
              <div>
                <strong>{t('shell.demoTitle')}</strong>
                <span>{t('shell.demoText')}</span>
              </div>
              <button onClick={() => setNotice([msg('notice.demoAbout')])}>
                {t('shell.aboutDemo')}
              </button>
            </div>
          )}
          {/* Notices come from phone and data actions; the browser demo reports its own status. */}
          {notice && page !== 'web-voice' && (
            <div className="notice" role="status">
              <span>{render(t, notice)}</span>
              <button aria-label={t('shell.dismissNotice')} onClick={() => setNotice(null)}>
                ×
              </button>
            </div>
          )}
          {selectedCall ? (
            <CallDetail
              call={calls.find((item) => item.id === selectedCall.id) ?? selectedCall}
              report={reportForCall}
              symptom={symptomsForCall}
              recordingUrl={recordingUrl}
              back={() => setSelectedCall(null)}
            />
          ) : (
            <>
              {page === 'overview' && (
                <Overview
                  calls={calls}
                  fever={feverHouseholds}
                  consentRate={consentRate}
                  urgent={openUrgent}
                  clusters={clusters}
                  onNavigate={setPage}
                />
              )}
              {page === 'contacts' && (
                <ContactsPage
                  contacts={contacts}
                  selected={selectedContacts}
                  setSelected={setSelectedContacts}
                  importText={importText}
                  setImportText={setImportText}
                  importContacts={importContacts}
                  newContact={newContact}
                  setNewContact={setNewContact}
                  addContact={addContact}
                  updateContact={updateContact}
                  deleteContact={deleteContact}
                />
              )}
              {page === 'calls' && (
                <CallsPage
                  calls={calls}
                  simulations={simulations}
                  contacts={contacts}
                  selected={selectedContacts}
                  setSelected={setSelectedContacts}
                  busy={busy}
                  startCalls={startCalls}
                  openCall={openCall}
                  openVoiceDemo={webVoiceAvailable ? () => setPage('web-voice') : undefined}
                />
              )}
              {page === 'reports' && (
                <ReportsPage rows={monitoring} sample={mockMode} loadRecording={loadRecording} />
              )}
              {page === 'urgent' && (
                <UrgentPage
                  flags={urgentFlags}
                  acknowledge={acknowledgeUrgent}
                  rows={monitoring}
                  openReports={() => setPage('reports')}
                  handleCall={handleDangerCall}
                />
              )}
              {page === 'advisories' && (
                <AdvisoriesPage
                  admin={isAdmin}
                  advisories={advisories}
                  addAdvisory={addAdvisory}
                  updateAdvisory={updateAdvisory}
                  deleteAdvisory={deleteAdvisory}
                />
              )}
              {page === 'hospitals' && (
                <Suspense fallback={<section className="panel">{t('common.loading')}</section>}>
                  <HospitalDirectoryPage supabase={supabase} mockMode={mockMode} admin={isAdmin} />
                </Suspense>
              )}
              {page === 'surveillance' && (
                <SurveillancePage
                  clusters={clusters}
                  acknowledge={acknowledgeCluster}
                  rows={monitoring}
                />
              )}
              {page === 'settings' && <SettingsPage save={saveSetting} saved={savedSettings} />}
              {page === 'voice-test' && localHost && geminiVoiceTestEnabled && <VoiceTestPage />}
              {page === 'web-voice' && webVoiceAvailable && (
                <WebVoicePage getAccessToken={webVoiceAccessToken} />
              )}
            </>
          )}
        </div>
      </main>
    </div>
  );
}

function Login(props: {
  mockMode: boolean;
  email: string;
  password: string;
  setEmail: (value: string) => void;
  setPassword: (value: string) => void;
  signIn: (event: React.FormEvent) => void;
  error: string | null;
  toggle: React.ReactNode;
}) {
  const { t } = useLanguage();
  return (
    <main className="login-shell">
      <section className="login-card">
        <div className="brand login-brand">
          <div className="brand-mark">ந</div>
          <div>
            <strong>NALAM</strong>
            <small>நலம் · {t('login.tagline')}</small>
          </div>
          <div className="login-toggle">{props.toggle}</div>
        </div>
        <div className="login-heading">
          <span className="eyebrow">{t('login.eyebrow')}</span>
          <h1>{t('login.title')}</h1>
          <p>{t('login.subtitle')}</p>
        </div>
        {props.mockMode ? (
          <div className="demo-login">
            <span className="demo-badge">{t('login.demoBadge')}</span>
            <p>{t('login.demoText')}</p>
            <button
              className="primary-button wide"
              onClick={() => props.signIn({ preventDefault: () => undefined } as React.FormEvent)}
            >
              {t('login.enterDemo')} <span>→</span>
            </button>
          </div>
        ) : (
          <form className="login-form" onSubmit={props.signIn}>
            <label>
              {t('login.email')}
              <input
                type="email"
                autoComplete="username"
                required
                value={props.email}
                onChange={(event) => props.setEmail(event.target.value)}
              />
            </label>
            <label>
              {t('login.password')}
              <input
                type="password"
                autoComplete="current-password"
                required
                value={props.password}
                onChange={(event) => props.setPassword(event.target.value)}
              />
            </label>
            {props.error && <p className="form-error">{props.error}</p>}
            <button className="primary-button wide">
              {t('login.signIn')} <span>→</span>
            </button>
            <small>{t('login.authNote')}</small>
          </form>
        )}
        <div className="login-footer">
          <span>◉ &nbsp;{t('login.footerConsent')}</span>
          <span>{t('login.footerSecure')}</span>
        </div>
      </section>
      <aside className="login-art">
        <div className="orbit orbit-one" />
        <div className="orbit orbit-two" />
        <div className="art-center">
          <div className="heart-mark">✳</div>
          <span>நலம்</span>
          <small>{t('login.artTagline')}</small>
        </div>
        <div className="art-note note-one">
          <span>01</span> {t('login.note1')}
        </div>
        <div className="art-note note-two">
          <span>02</span> {t('login.note2')}
        </div>
        <div className="art-footer">{t('login.artFooter')}</div>
      </aside>
    </main>
  );
}

function LanguageToggle() {
  const { lang, t, setLang } = useLanguage();
  return (
    <button
      className="language-toggle"
      lang={lang === 'ta' ? 'en' : 'ta'}
      title={t('lang.switchLabel')}
      onClick={() => setLang(lang === 'ta' ? 'en' : 'ta')}
    >
      {t('lang.switch')}
    </button>
  );
}

function PageHeading(props: {
  eyebrow: string;
  title: string;
  description: string;
  action?: React.ReactNode;
}) {
  return (
    <div className="page-heading">
      <div>
        <span className="eyebrow">{props.eyebrow}</span>
        <h1>{props.title}</h1>
        <p>{props.description}</p>
      </div>
      {props.action}
    </div>
  );
}
function Empty(props: { title: string; message: string }) {
  return (
    <div className="empty-state">
      <div className="empty-mark">⌁</div>
      <strong>{props.title}</strong>
      <p>{props.message}</p>
    </div>
  );
}
function StatCard(props: {
  label: string;
  value: string | number;
  note: string;
  tone: string;
  icon: string;
}) {
  return (
    <article className="stat-card">
      <div className="stat-top">
        <span>{props.label}</span>
        <div className={`stat-icon ${props.tone}`}>{props.icon}</div>
      </div>
      <strong className="stat-value">{props.value}</strong>
      <span className="stat-note">{props.note}</span>
    </article>
  );
}

function Overview(props: {
  calls: Call[];
  fever: number;
  consentRate: number;
  urgent: number;
  clusters: Cluster[];
  onNavigate: (page: Page) => void;
}) {
  const { lang, t } = useLanguage();
  const answered = props.calls.filter((call) => !call.isMock && call.status === 'completed').length;
  return (
    <>
      <PageHeading
        eyebrow={t('overview.eyebrow')}
        title={t('overview.title')}
        description={t('overview.description')}
        action={
          <span className="updated-label">
            <span className="status-dot" /> {t('overview.updated')}
          </span>
        }
      />
      <section className="stat-grid">
        <StatCard
          label={t('overview.callsPlaced')}
          value={props.calls.length}
          note={t('overview.callsPlacedNote', { answered })}
          tone="mint"
          icon="◷"
        />
        <StatCard
          label={t('overview.consentRate')}
          value={`${props.consentRate}%`}
          note={t('overview.consentRateNote')}
          tone="blue"
          icon="✓"
        />
        <StatCard
          label={t('overview.feverHouseholds')}
          value={props.fever}
          note={t('overview.feverNote')}
          tone="gold"
          icon="⌁"
        />
        <StatCard
          label={t('overview.urgent')}
          value={props.urgent}
          note={t('overview.urgentNote')}
          tone="rose"
          icon="⚑"
        />
      </section>
      <section className="overview-grid">
        <article className="panel">
          <div className="panel-heading">
            <div>
              <span className="eyebrow">{t('overview.recentEyebrow')}</span>
              <h2>{t('overview.latestCalls')}</h2>
            </div>
            <span className="panel-count">
              {t('overview.total', { count: props.calls.length })}
            </span>
          </div>
          {props.calls.length ? (
            <div className="mini-list">
              {props.calls.slice(0, 5).map((call) => (
                <div className="mini-row" key={call.id}>
                  <div className="person-avatar" aria-hidden="true">
                    {(call.contact_name ?? 'C')[0]}
                  </div>
                  <div className="mini-person">
                    <strong>{call.contact_name ?? t('common.unknownContact')}</strong>
                    <small>{formatDateTime(call.started_at, lang)}</small>
                  </div>
                  <StatusPill status={call.isMock ? 'simulated' : call.status} />
                </div>
              ))}
            </div>
          ) : (
            <Empty title={t('overview.noCalls')} message={t('overview.noCallsMessage')} />
          )}
        </article>
        <article className="panel signal-panel">
          <div className="panel-heading">
            <div>
              <span className="eyebrow">{t('overview.surveillanceEyebrow')}</span>
              <h2>{t('overview.signalsTitle')}</h2>
            </div>
            <span className="signal-icon">◉</span>
          </div>
          {props.clusters.length ? (
            props.clusters.slice(0, 4).map((cluster) => (
              <div className="signal-row" key={cluster.id}>
                <div className="signal-dot" />
                <div>
                  <strong>{cluster.ward ?? cluster.district}</strong>
                  <small>
                    {t('overview.signalLine', {
                      reports: cluster.fever_reports,
                      rate: Math.round(Number(cluster.rate) * 100),
                    })}
                  </small>
                </div>
                <span className="review-label">{t('overview.humanReview')}</span>
              </div>
            ))
          ) : (
            <Empty title={t('overview.noSignals')} message={t('overview.noSignalsMessage')} />
          )}
          <div className="signal-footnote">{t('overview.signalFootnote')}</div>
        </article>
      </section>
      <section className="bottom-grid">
        <article className="panel start-panel">
          <div className="start-symbol">＋</div>
          <div>
            <span className="eyebrow">{t('overview.getStarted')}</span>
            <h2>{t('overview.buildCampaign')}</h2>
            <p>{t('overview.buildCampaignText')}</p>
          </div>
          <button className="subtle-link" onClick={() => props.onNavigate('contacts')}>
            {t('overview.addContacts')} <span>→</span>
          </button>
        </article>
        <article className="panel guidance-panel">
          <span className="eyebrow">{t('overview.dataNote')}</span>
          <p>{t('overview.dataNoteText')}</p>
          <small>{t('overview.clinicalNote')}</small>
        </article>
      </section>
    </>
  );
}

function StatusPill({ status }: { status: string }) {
  const { t } = useLanguage();
  const name = valueLabel(t, 'status', status);
  return (
    <span
      className={`status-pill ${['completed', 'handled'].includes(status) ? 'success' : ['failed', 'urgent'].includes(status) ? 'danger' : status === 'simulated' ? 'demo' : ''}`}
    >
      <i /> {name}
    </span>
  );
}

function ContactsPage(props: {
  contacts: Contact[];
  selected: string[];
  setSelected: (ids: string[]) => void;
  importText: string;
  setImportText: (value: string) => void;
  importContacts: () => void;
  newContact: { name: string; phone: string; district: string; consent: boolean };
  setNewContact: (value: {
    name: string;
    phone: string;
    district: string;
    consent: boolean;
  }) => void;
  addContact: (event: React.FormEvent) => void;
  updateContact: (id: string, values: Record<string, string | boolean>) => Promise<void>;
  deleteContact: (contact: Contact) => Promise<void>;
}) {
  const { t } = useLanguage();
  const [showAdd, setShowAdd] = useState(false);
  const [showImport, setShowImport] = useState(false);
  const [editing, setEditing] = useState<Contact | null>(null);
  return (
    <>
      <PageHeading
        eyebrow={t('contacts.eyebrow')}
        title={t('contacts.title')}
        description={t('contacts.description')}
        action={
          <div className="button-row">
            <button
              className="outline-button"
              aria-expanded={showImport}
              onClick={() => setShowImport((value) => !value)}
            >
              ⇧ &nbsp;{t('contacts.importCsv')}
            </button>
            <button
              className="primary-button"
              aria-expanded={showAdd}
              onClick={() => setShowAdd((value) => !value)}
            >
              ＋ &nbsp;{t('contacts.add')}
            </button>
          </div>
        }
      />
      {showAdd && (
        <form
          className="panel form-grid"
          onSubmit={(event) => {
            props.addContact(event);
            setShowAdd(false);
          }}
        >
          <label>
            {t('contacts.name')}
            <input
              required
              value={props.newContact.name}
              onChange={(event) =>
                props.setNewContact({ ...props.newContact, name: event.target.value })
              }
            />
          </label>
          <label>
            {t('contacts.phone')}
            <input
              required
              placeholder="+919876543210"
              value={props.newContact.phone}
              onChange={(event) =>
                props.setNewContact({ ...props.newContact, phone: event.target.value })
              }
            />
          </label>
          <label>
            {t('contacts.district')}
            <input
              value={props.newContact.district}
              onChange={(event) =>
                props.setNewContact({ ...props.newContact, district: event.target.value })
              }
            />
          </label>
          <label className="check-label">
            <input
              type="checkbox"
              checked={props.newContact.consent}
              onChange={(event) =>
                props.setNewContact({ ...props.newContact, consent: event.target.checked })
              }
            />{' '}
            {t('contacts.consentLabel')}
          </label>
          <button className="primary-button">{t('contacts.save')}</button>
        </form>
      )}
      {showImport && (
        <div className="panel import-panel">
          <div>
            <span className="eyebrow">{t('contacts.csvEyebrow')}</span>
            <h2>{t('contacts.csvTitle')}</h2>
            <p>
              {t('contacts.csvRequired')} <code>name,phone</code>. {t('contacts.csvOptional')}
            </p>
          </div>
          <textarea
            aria-label={t('contacts.csvAria')}
            placeholder={
              'name,phone,district,consent_to_call\nLakshmi,+919999999991,Thanjavur,true'
            }
            value={props.importText}
            onChange={(event) => props.setImportText(event.target.value)}
          />
          <div className="import-actions">
            <span>{t('contacts.csvHint')}</span>
            <button className="primary-button" onClick={props.importContacts}>
              {t('contacts.importButton')}
            </button>
          </div>
        </div>
      )}
      {editing && (
        <RecordEditor
          title={t('common.editTitle', { name: editing.name })}
          fields={[
            { name: 'name', label: t('contacts.name'), value: editing.name },
            { name: 'phone', label: t('contacts.phone'), value: editing.phone, type: 'tel' },
            { name: 'district', label: t('contacts.district'), value: editing.district ?? '' },
            {
              name: 'consent_to_call',
              label: t('contacts.consentLabel'),
              value: editing.consent_to_call,
              type: 'checkbox',
            },
          ]}
          close={() => setEditing(null)}
          save={(values) => props.updateContact(editing.id, values)}
        />
      )}
      <div className="table-panel">
        <div className="table-toolbar">
          <div>
            <strong>{t('contacts.directory')}</strong>
            <small>
              {t('contacts.counts', {
                total: props.contacts.length,
                consented: props.contacts.filter((item) => item.consent_to_call).length,
              })}
            </small>
          </div>
          <span className="muted-tag">{t('common.privateTag')}</span>
        </div>
        {props.contacts.length ? (
          <div className="table-scroll">
            <table>
              <thead>
                <tr>
                  <th>{t('col.select')}</th>
                  <th>{t('col.name')}</th>
                  <th>{t('col.phone')}</th>
                  <th>{t('col.area')}</th>
                  <th>{t('col.language')}</th>
                  <th>{t('col.callConsent')}</th>
                  <th>{t('col.actions')}</th>
                </tr>
              </thead>
              <tbody>
                {props.contacts.map((contact) => (
                  <tr key={contact.id}>
                    <td>
                      <input
                        aria-label={t('contacts.selectAria', { name: contact.name })}
                        type="checkbox"
                        checked={props.selected.includes(contact.id)}
                        onChange={(event) =>
                          props.setSelected(
                            event.target.checked
                              ? [...props.selected, contact.id]
                              : props.selected.filter((id) => id !== contact.id),
                          )
                        }
                      />
                    </td>
                    <td>
                      <strong>{contact.name}</strong>
                    </td>
                    <td className="mono">{contact.phone}</td>
                    <td>{[contact.ward, contact.district].filter(Boolean).join(', ') || '—'}</td>
                    <td>
                      {contact.preferred_language === 'ta' ? t('lang.tamil') : t('lang.english')}
                    </td>
                    <td>
                      <span
                        className={`consent-chip ${contact.consent_to_call ? 'consented' : ''}`}
                      >
                        {contact.consent_to_call
                          ? t('contacts.consented')
                          : t('contacts.notConsented')}
                      </span>
                    </td>
                    <td>
                      <div className="row-actions">
                        <button className="table-link" onClick={() => setEditing(contact)}>
                          {t('common.edit')}
                        </button>
                        <button
                          className="table-danger"
                          onClick={() => void props.deleteContact(contact)}
                        >
                          {t('common.delete')}
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <Empty title={t('contacts.emptyTitle')} message={t('contacts.emptyMessage')} />
        )}
      </div>
    </>
  );
}

function CallsPage(props: {
  calls: Call[];
  simulations: Call[];
  contacts: Contact[];
  selected: string[];
  setSelected: (ids: string[]) => void;
  busy: boolean;
  startCalls: () => void;
  openCall: (call: Call) => void;
  openVoiceDemo?: () => void;
}) {
  const { lang, t } = useLanguage();
  const eligible = props.contacts.filter((contact) => contact.consent_to_call);
  const rows = [...props.simulations, ...props.calls];
  return (
    <>
      <PageHeading
        eyebrow={t('calls.eyebrow')}
        title={t('calls.title')}
        description={telephonyEnabled ? t('calls.descLive') : t('calls.descSim')}
        action={
          <button
            data-testid="start-batch"
            className="primary-button"
            onClick={props.startCalls}
            disabled={props.busy || !eligible.length}
          >
            {props.busy
              ? t('calls.preparing')
              : telephonyEnabled
                ? t('calls.startCampaign')
                : t('calls.startMock')}
          </button>
        }
      />
      {telephonyEnabled ? (
        <div className="campaign-notice">
          <span>◷</span>
          <div>
            <strong>
              {t('calls.callingHours', {
                start: clock(callingWindow.startMinutes),
                end: clock(callingWindow.endMinutes),
              })}
            </strong>
            <p>{t('calls.liveNotice')}</p>
          </div>
          <span className="time-window">
            {withinCallWindow() ? t('calls.windowOpen') : t('calls.windowClosed')}
          </span>
        </div>
      ) : (
        <div className="campaign-notice">
          <span>◎</span>
          <div>
            <strong>{t('calls.simOnly')}</strong>
            <p>{t('calls.simText')}</p>
          </div>
          {props.openVoiceDemo && (
            <button className="outline-button small" onClick={props.openVoiceDemo}>
              {t('calls.openVoiceDemo')}
            </button>
          )}
        </div>
      )}
      <div className="campaign-grid">
        <section className="panel target-panel">
          <div className="panel-heading">
            <div>
              <span className="eyebrow">{t('calls.eligibleEyebrow')}</span>
              <h2>{t('calls.chooseContacts')}</h2>
            </div>
            <span className="panel-count">
              {t('calls.eligibleCount', { count: eligible.length })}
            </span>
          </div>
          {eligible.length ? (
            <>
              <p className="supporting">{t('calls.onlyConsented')}</p>
              <div className="target-list">
                {eligible.map((contact) => (
                  <label key={contact.id}>
                    <input
                      type="checkbox"
                      checked={props.selected.includes(contact.id)}
                      onChange={(event) =>
                        props.setSelected(
                          event.target.checked
                            ? [...props.selected, contact.id]
                            : props.selected.filter((id) => id !== contact.id),
                        )
                      }
                    />
                    <span className="person-avatar" aria-hidden="true">
                      {contact.name[0]}
                    </span>
                    <span>
                      <strong>{contact.name}</strong>
                      <small>
                        {contact.district || t('calls.areaMissing')} · {contact.phone}
                      </small>
                    </span>
                    <span className="consent-chip consented">{t('calls.consented')}</span>
                  </label>
                ))}
              </div>
            </>
          ) : (
            <Empty title={t('calls.noEligible')} message={t('calls.noEligibleMessage')} />
          )}
        </section>
        <section className="panel campaign-settings">
          <span className="eyebrow">{t('calls.safeguards')}</span>
          <h2>{telephonyEnabled ? t('calls.beforeCall') : t('calls.whatSimDoes')}</h2>
          <ul>
            {(telephonyEnabled
              ? ([
                  'calls.guardOptIn',
                  'calls.guardFresh',
                  'calls.guardRecording',
                  'calls.guardBatch',
                  'calls.guardConcurrent',
                ] as const)
              : ([
                  'calls.guardSimConsent',
                  'calls.guardSimNoCall',
                  'calls.guardSimLocal',
                  'calls.guardBatch',
                ] as const)
            ).map((item) => (
              <li key={item}>
                <span>✓</span> {t(item)}
              </li>
            ))}
          </ul>
          <div className="campaign-boundary">{t('calls.noLiveListening')}</div>
        </section>
      </div>
      <div className="table-panel">
        <div className="table-toolbar">
          <div>
            <strong>{t('calls.history')}</strong>
            <small>{t('calls.historyHint')}</small>
          </div>
          <span className="muted-tag">
            {t('calls.recordCounts', {
              phone: props.calls.length,
              sims: props.simulations.length,
            })}
          </span>
        </div>
        {rows.length ? (
          <div className="table-scroll">
            <table>
              <thead>
                <tr>
                  <th>{t('col.contact')}</th>
                  <th>{t('col.started')}</th>
                  <th>{t('col.status')}</th>
                  <th>{t('col.outcome')}</th>
                  <th>{t('col.consent')}</th>
                  <th>{t('col.review')}</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((call) => (
                  <tr key={call.id}>
                    <td>
                      <strong>{call.contact_name ?? t('common.unknownContact')}</strong>
                    </td>
                    <td>{formatDateTime(call.started_at, lang)}</td>
                    <td>
                      <StatusPill status={call.isMock ? 'simulated' : call.status} />
                    </td>
                    <td>{call.outcome ? valueLabel(t, 'outcome', call.outcome) : '—'}</td>
                    <td>{valueLabel(t, 'consent', call.consent_status)}</td>
                    <td>
                      <button
                        data-testid={`open-report-${call.id}`}
                        className="table-link"
                        onClick={() => props.openCall(call)}
                      >
                        {t('calls.openReport')}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <Empty title={t('calls.empty')} message={t('calls.emptyMessage')} />
        )}
      </div>
    </>
  );
}

function CallDetail(props: {
  call: Call;
  report?: Report;
  symptom?: Symptom;
  recordingUrl: string;
  back: () => void;
}) {
  const { t } = useLanguage();
  return (
    <>
      <button className="back-button" onClick={props.back}>
        {t('detail.back')}
      </button>
      <PageHeading
        eyebrow={t('detail.eyebrow')}
        title={props.call.contact_name ?? t('shell.callDetail')}
        description={t('detail.callId', { id: props.call.id })}
        action={<StatusPill status={props.call.isMock ? 'simulated' : props.call.status} />}
      />
      <div className="detail-grid">
        <section className="panel">
          <div className="panel-heading">
            <div>
              <span className="eyebrow">{t('detail.summaryEyebrow')}</span>
              <h2>{t('detail.captured')}</h2>
            </div>
            <span className="confidence-chip">
              {t('detail.confidence', {
                value: Math.round((props.report?.raw_analysis.confidence_score ?? 0) * 100),
              })}
            </span>
          </div>
          {props.call.isMock ? (
            <div className="analysis-note">
              <strong>{t('detail.recordingUnavailable')}</strong>
              <p>{t('detail.mockNoAudio')}</p>
            </div>
          ) : (
            <>
              <p className="detail-summary">{props.report?.summary ?? t('detail.noReport')}</p>
              {props.report?.health_concerns?.map((item) => (
                <span className="concern-chip" key={item}>
                  {item}
                </span>
              ))}
              {props.report?.transcript && (
                <details>
                  <summary>{t('detail.viewTranscript')}</summary>
                  <p className="transcript">{props.report.transcript}</p>
                </details>
              )}
            </>
          )}
          {props.symptom && (
            <div className="symptom-card">
              <strong>{t('detail.symptomRecord')}</strong>
              <p>
                {props.symptom.anyone_with_fever
                  ? t('detail.feverReported')
                  : t('detail.noFeverReported')}
              </p>
              <small>{t('detail.consentOnly')}</small>
            </div>
          )}
        </section>
        <section className="panel recording-panel">
          <span className="eyebrow">{t('detail.audioEyebrow')}</span>
          <h2>{t('common.recording')}</h2>
          {props.recordingUrl ? (
            <audio controls src={props.recordingUrl} />
          ) : (
            <div className="recording-empty">
              <div aria-hidden="true">♫</div>
              <strong>
                {props.call.isMock ? t('detail.noAudioMock') : t('detail.noRecording')}
              </strong>
              <p>{telephonyEnabled ? t('detail.recordingLive') : t('detail.recordingInactive')}</p>
            </div>
          )}
          <div className="privacy-note">🔒 &nbsp;{t('detail.privacy')}</div>
        </section>
      </div>
    </>
  );
}

function UrgentPage(props: {
  flags: UrgentFlag[];
  acknowledge: (flag: UrgentFlag) => void;
  rows: MonitoringRow[];
  openReports: () => void;
  /** Marks a danger call handled that has no alert row (saved before alerts were written). */
  handleCall: (row: MonitoringRow) => void;
}) {
  const { lang, t } = useLanguage();
  const flagged = new Set(props.flags.map((flag) => flag.call_id));
  const items = [
    ...props.flags.map((flag) => ({
      key: flag.id,
      flag,
      row: props.rows.find((row) => row.callId === flag.call_id),
      reason: flag.reason,
      at: flag.created_at,
      handled: Boolean(flag.acknowledged_at),
    })),
    ...props.rows
      .filter((row) => row.emergencyKind === 'danger' && !flagged.has(row.callId))
      .map((row) => ({
        key: row.callId,
        flag: undefined,
        row,
        reason: row.symptoms || t('urgent.defaultReason'),
        at: row.startedAt,
        handled: false,
      })),
  ].sort((a, b) => Number(a.handled) - Number(b.handled) || b.at.localeCompare(a.at));
  const pending = items.filter((item) => !item.handled);
  const dengue = props.rows.filter((row) => row.emergencyKind === 'possible_dengue');
  return (
    <>
      <PageHeading
        eyebrow={t('urgent.eyebrow')}
        title={t('urgent.title')}
        description={t('urgent.description')}
      />
      <div className="table-panel">
        <div className="table-toolbar">
          <div>
            <strong>{t('urgent.dangerTitle')}</strong>
            <small>{t('urgent.dangerHint')}</small>
          </div>
          <span className="urgent-count">{t('urgent.openCount', { count: pending.length })}</span>
        </div>
        {items.length ? (
          <div className="table-scroll">
            <table data-testid="urgent-table">
              <thead>
                <tr>
                  <th>{t('col.contact')}</th>
                  <th>{t('col.area')}</th>
                  <th>{t('col.reported')}</th>
                  <th>{t('col.received')}</th>
                  <th>{t('col.status')}</th>
                  <th>{t('col.action')}</th>
                </tr>
              </thead>
              <tbody>
                {items.map((item) => (
                  <tr key={item.key}>
                    <td>
                      <strong>{item.row?.contact ?? t('common.unknownContact')}</strong>
                    </td>
                    <td>{item.row?.area || '—'}</td>
                    <td className="wide">{item.reason}</td>
                    <td className="nowrap">{formatDateTime(item.at, lang)}</td>
                    <td>
                      <StatusPill status={item.handled ? 'handled' : 'urgent'} />
                    </td>
                    <td>
                      {item.handled ? (
                        <span className="muted-tag">{t('urgent.handled')}</span>
                      ) : (
                        <button
                          className="primary-button small"
                          onClick={() =>
                            item.flag
                              ? props.acknowledge(item.flag)
                              : item.row && props.handleCall(item.row)
                          }
                        >
                          {t('urgent.markHandled')}
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <Empty title={t('urgent.empty')} message={t('urgent.emptyMessage')} />
        )}
      </div>
      <div className="table-panel">
        <div className="table-toolbar">
          <div>
            <strong>{t('urgent.dengueTitle')}</strong>
            <small>{t('urgent.dengueHint')}</small>
          </div>
          <span className="urgent-count">{t('urgent.dengueCount', { count: dengue.length })}</span>
        </div>
        {dengue.length ? (
          <div className="table-scroll">
            <table data-testid="dengue-followup">
              <thead>
                <tr>
                  <th>{t('col.contact')}</th>
                  <th>{t('col.area')}</th>
                  <th>{t('col.symptomsReported')}</th>
                  <th>{t('col.date')}</th>
                </tr>
              </thead>
              <tbody>
                {dengue.map((row) => (
                  <tr key={row.callId}>
                    <td>
                      <strong>{row.contact}</strong>
                    </td>
                    <td>{row.area || '—'}</td>
                    <td>{row.symptoms}</td>
                    <td className="nowrap">{row.date}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <Empty title={t('urgent.noDengue')} message={t('urgent.noDengueMessage')} />
        )}
        <div className="table-toolbar">
          <button className="outline-button small" onClick={props.openReports}>
            {t('urgent.openReports')}
          </button>
        </div>
      </div>
    </>
  );
}

type EditorField = {
  name: string;
  label: string;
  value: string | boolean;
  type?: string;
  options?: Array<{ value: string; label: string }>;
};

function RecordEditor(props: {
  title: string;
  fields: EditorField[];
  close: () => void;
  save: (values: Record<string, string | boolean>) => Promise<void>;
}) {
  const { t } = useLanguage();
  const [saving, setSaving] = useState(false);
  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSaving(true);
    const form = new FormData(event.currentTarget);
    const values: Record<string, string | boolean> = {};
    for (const field of props.fields)
      values[field.name] =
        field.type === 'checkbox' ? form.has(field.name) : String(form.get(field.name) ?? '');
    await props.save(values);
    setSaving(false);
    props.close();
  }
  return (
    <div className="editor-overlay">
      <section
        className="panel editor-dialog"
        role="dialog"
        aria-modal="true"
        aria-label={props.title}
      >
        <div className="panel-heading">
          <h2>{props.title}</h2>
          <button className="text-button" aria-label={t('editor.close')} onClick={props.close}>
            ×
          </button>
        </div>
        <form className="form-grid" onSubmit={(event) => void submit(event)}>
          {props.fields.map((field) => (
            <label className={field.type === 'checkbox' ? 'check-label' : ''} key={field.name}>
              {field.type === 'checkbox' ? (
                <>
                  <input type="checkbox" name={field.name} defaultChecked={Boolean(field.value)} />
                  {field.label}
                </>
              ) : (
                <>
                  {field.label}
                  {field.type === 'select' ? (
                    <select name={field.name} defaultValue={String(field.value)}>
                      {field.options?.map((option) => (
                        <option key={option.value} value={option.value}>
                          {option.label}
                        </option>
                      ))}
                    </select>
                  ) : field.type === 'textarea' ? (
                    <textarea name={field.name} defaultValue={String(field.value)} />
                  ) : (
                    <input
                      name={field.name}
                      type={field.type ?? 'text'}
                      defaultValue={String(field.value)}
                      required
                    />
                  )}
                </>
              )}
            </label>
          ))}
          <div className="editor-actions">
            <button type="button" className="outline-button" onClick={props.close}>
              {t('common.cancel')}
            </button>
            <button className="primary-button" disabled={saving}>
              {saving ? t('editor.saving') : t('editor.save')}
            </button>
          </div>
        </form>
      </section>
    </div>
  );
}

function AdvisoriesPage(props: {
  admin: boolean;
  advisories: Advisory[];
  addAdvisory: (event: React.FormEvent<HTMLFormElement>) => void;
  updateAdvisory: (id: string, values: Record<string, string | boolean>) => Promise<void>;
  deleteAdvisory: (item: Advisory) => Promise<void>;
}) {
  const { lang, t } = useLanguage();
  const [editing, setEditing] = useState<Advisory | null>(null);
  const scopes = ['state', 'district', 'ward', 'pincode'].map((value) => ({
    value,
    label: valueLabel(t, 'scope', value),
  }));
  const severities = ['info', 'watch', 'alert'].map((value) => ({
    value,
    label: valueLabel(t, 'severity', value),
  }));
  return (
    <>
      <PageHeading
        eyebrow={t('adv.eyebrow')}
        title={t('adv.title')}
        description={props.admin ? t('adv.descAdmin') : t('adv.descOperator')}
      />
      {props.admin && (
        <details className="panel editor">
          <summary>{t('adv.add')}</summary>
          <form className="form-grid" onSubmit={props.addAdvisory}>
            <label>
              {t('adv.scope')}
              <select name="scope" defaultValue="district">
                {scopes.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </select>
            </label>
            <label>
              {t('adv.scopeValue')}
              <input name="scope_value" required />
            </label>
            <label>
              {t('adv.diseaseEn')}
              <input name="disease_name_en" required />
            </label>
            <label>
              {t('adv.diseaseTa')}
              <input name="disease_name_ta" lang="ta" required />
            </label>
            <label>
              {t('adv.severity')}
              <select name="severity" defaultValue="info">
                {severities.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </select>
            </label>
            <label>
              {t('adv.keySymptoms')}
              <input name="key_symptoms_ta" lang="ta" required />
            </label>
            <label>
              {t('adv.prevention')}
              <input name="prevention_ta" lang="ta" required />
            </label>
            <label>
              {t('adv.issuedOn')}
              <input type="date" name="issued_on" required />
            </label>
            <label>
              {t('adv.validUntil')}
              <input type="date" name="valid_until" required />
            </label>
            <label>
              {t('adv.sourceUrl')}
              <input type="url" name="source_url" required />
            </label>
            <button className="primary-button">{t('adv.save')}</button>
          </form>
        </details>
      )}
      {editing && (
        <RecordEditor
          title={t('common.editTitle', {
            name: lang === 'ta' ? editing.disease_name_ta : editing.disease_name_en,
          })}
          fields={[
            {
              name: 'scope',
              label: t('adv.scope'),
              value: editing.scope,
              type: 'select',
              options: scopes,
            },
            { name: 'scope_value', label: t('adv.scopeValue'), value: editing.scope_value },
            { name: 'disease_name_en', label: t('adv.diseaseEn'), value: editing.disease_name_en },
            { name: 'disease_name_ta', label: t('adv.diseaseTa'), value: editing.disease_name_ta },
            {
              name: 'severity',
              label: t('adv.severity'),
              value: editing.severity,
              type: 'select',
              options: severities,
            },
            {
              name: 'key_symptoms_ta',
              label: t('adv.keySymptoms'),
              value: editing.key_symptoms_ta ?? '',
            },
            {
              name: 'prevention_ta',
              label: t('adv.prevention'),
              value: (editing.prevention_ta ?? []).join(' | '),
              type: 'textarea',
            },
            { name: 'issued_on', label: t('adv.issuedOn'), value: editing.issued_on, type: 'date' },
            {
              name: 'valid_until',
              label: t('adv.validUntil'),
              value: editing.valid_until,
              type: 'date',
            },
            {
              name: 'source_url',
              label: t('adv.sourceUrl'),
              value: editing.source_url,
              type: 'url',
            },
          ]}
          close={() => setEditing(null)}
          save={(values) => props.updateAdvisory(editing.id, values)}
        />
      )}
      <div className="table-panel">
        <div className="table-toolbar">
          <div>
            <strong>{t('adv.tableTitle')}</strong>
            <small>{t('common.records', { count: props.advisories.length })}</small>
          </div>
          <span className="muted-tag">{t('adv.exactMatching')}</span>
        </div>
        {props.advisories.length ? (
          <div className="table-scroll">
            <table>
              <thead>
                <tr>
                  <th>{t('col.healthTopic')}</th>
                  <th>{t('col.area')}</th>
                  <th>{t('col.severity')}</th>
                  <th>{t('col.validity')}</th>
                  <th>{t('col.source')}</th>
                  <th>{t('col.actions')}</th>
                </tr>
              </thead>
              <tbody>
                {props.advisories.map((row) => (
                  <tr key={row.id}>
                    <td>
                      <strong>{row.disease_name_ta}</strong>
                      <small className="table-sub">{row.disease_name_en}</small>
                    </td>
                    <td>
                      {valueLabel(t, 'scope', row.scope)}: {row.scope_value}
                    </td>
                    <td>
                      <span className={`severity ${row.severity}`}>
                        {valueLabel(t, 'severity', row.severity)}
                      </span>
                      {row.is_sample && <span className="sample-label">{t('adv.sample')}</span>}
                    </td>
                    <td>
                      {row.issued_on} – {row.valid_until}
                    </td>
                    <td>
                      <a
                        className="table-link"
                        href={row.source_url}
                        target="_blank"
                        rel="noreferrer"
                      >
                        {t('adv.openSource')}
                      </a>
                    </td>
                    <td>
                      {props.admin && row.user_id && !row.is_sample ? (
                        <div className="row-actions">
                          <button className="table-link" onClick={() => setEditing(row)}>
                            {t('common.edit')}
                          </button>
                          <button
                            className="table-danger"
                            onClick={() => void props.deleteAdvisory(row)}
                          >
                            {t('common.delete')}
                          </button>
                        </div>
                      ) : (
                        <span className="muted-tag">{t('adv.readOnly')}</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <Empty title={t('adv.empty')} message={t('adv.emptyMessage')} />
        )}
      </div>
    </>
  );
}

function SurveillancePage(props: {
  clusters: Cluster[];
  acknowledge: (cluster: Cluster) => void;
  rows: MonitoringRow[];
}) {
  const { lang, t } = useLanguage();
  return (
    <>
      <PageHeading
        eyebrow={t('surv.eyebrow')}
        title={t('surv.title')}
        description={t('surv.description')}
        action={<span className="review-label large">{t('surv.humanReviewOnly')}</span>}
      />
      <Suspense fallback={<section className="panel">{t('surv.loadingMap')}</section>}>
        <AreaMapPanel rows={props.rows} />
      </Suspense>
      <div className="surveillance-summary">
        <div>
          <span className="eyebrow">{t('surv.activeSignals')}</span>
          <strong>{props.clusters.filter((row) => row.status === 'open').length}</strong>
        </div>
        <div>
          <span className="eyebrow">{t('surv.areasCovered')}</span>
          <strong>{new Set(props.clusters.map((row) => row.district)).size}</strong>
        </div>
        <p>{t('surv.signalsExplain')}</p>
      </div>
      <div className="table-panel">
        <div className="table-toolbar">
          <div>
            <strong>{t('surv.areaSignals')}</strong>
            <small>{t('surv.recentFirst')}</small>
          </div>
          <span className="muted-tag">{t('surv.noCaseCounts')}</span>
        </div>
        {props.clusters.length ? (
          <div className="table-scroll">
            <table>
              <thead>
                <tr>
                  <th>{t('col.districtWard')}</th>
                  <th>{t('col.feverReports')}</th>
                  <th>{t('col.reached')}</th>
                  <th>{t('col.rate')}</th>
                  <th>{t('col.windowEnd')}</th>
                  <th>{t('col.status')}</th>
                  <th>
                    <span className="visually-hidden">{t('col.action')}</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {props.clusters.map((cluster) => (
                  <tr key={cluster.id}>
                    <td>
                      <strong>{cluster.district}</strong>
                      <small className="table-sub">{cluster.ward ?? t('surv.districtView')}</small>
                    </td>
                    <td>{cluster.fever_reports}</td>
                    <td>{cluster.total_reached}</td>
                    <td>{Math.round(Number(cluster.rate) * 100)}%</td>
                    <td>{formatDateTime(cluster.window_end, lang)}</td>
                    <td>
                      <StatusPill status={cluster.status} />
                    </td>
                    <td>
                      {cluster.status === 'open' && (
                        <button
                          className="outline-button small"
                          onClick={() => props.acknowledge(cluster)}
                        >
                          {t('surv.acknowledge')}
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <Empty title={t('surv.empty')} message={t('surv.emptyMessage')} />
        )}
      </div>
    </>
  );
}

function SettingsPage(props: {
  save: (event: React.FormEvent<HTMLFormElement>) => void;
  /** The saved row; the defaults below are what the server uses when nothing is saved. */
  saved: SavedSettings | null;
}) {
  const { t } = useLanguage();
  const saved = props.saved;
  return (
    // Remount when the saved row arrives, so the fields show it.
    <Fragment key={saved ? 'saved' : 'defaults'}>
      <PageHeading
        eyebrow={t('settings.eyebrow')}
        title={t('settings.title')}
        description={t('settings.description')}
      />
      <form className="panel settings-form" onSubmit={props.save}>
        <div className="panel-heading">
          <div>
            <span className="eyebrow">{t('settings.sectionEyebrow')}</span>
            <h2>{t('settings.sectionTitle')}</h2>
          </div>
          <span className="lock-mark">⌑</span>
        </div>
        <div className="settings-grid">
          <label>
            {t('settings.rate')}
            <input
              name="rate"
              type="number"
              step="0.01"
              min="0.01"
              max="1"
              defaultValue={saved?.cluster_rate_threshold ?? 0.1}
            />
            <small>{t('settings.rateHint')}</small>
          </label>
          <label>
            {t('settings.minimum')}
            <input
              name="minimum"
              type="number"
              min="1"
              defaultValue={saved?.cluster_min_reports ?? 5}
            />
            <small>{t('settings.minimumHint')}</small>
          </label>
          <label>
            {t('settings.limit')}
            <input
              name="limit"
              type="number"
              min="30"
              max="3600"
              defaultValue={saved?.call_time_limit_seconds ?? 240}
            />
            <small>{t('settings.limitHint')}</small>
          </label>
          <label>
            {t('settings.voice')}
            <select name="voice" defaultValue={saved?.voice ?? 'Charon'}>
              <option>Charon</option>
              <option>Aoede</option>
              <option>Leda</option>
              <option>Fenrir</option>
              <option>Kore</option>
              <option>Puck</option>
            </select>
            <small>{t('settings.voiceHint')}</small>
          </label>
        </div>
        <div className="settings-footer">
          <span>{t('settings.footer')}</span>
          <button className="primary-button">{t('settings.save')}</button>
        </div>
      </form>
      <section className="panel data-policy">
        <span className="eyebrow">{t('settings.policyEyebrow')}</span>
        <h2>{t('settings.policyTitle')}</h2>
        <p>{t('settings.policyText')}</p>
      </section>
    </Fragment>
  );
}
