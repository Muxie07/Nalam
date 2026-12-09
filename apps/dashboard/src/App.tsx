import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { lazy, Suspense, useCallback, useEffect, useMemo, useState } from 'react';
import {
  isWithinCallingHours,
  parseCallingWindow,
} from '../../../supabase/functions/_shared/telephony';
import { parseCsvRows, takeBatch, validateContactsCsv } from '../../../src/domain/data';
import { buildMonitoringRows, type MonitoringSymptom, sampleMonitoringRows } from './monitoring';
import ReportsPage from './ReportsPage';
import VoiceTestPage from './VoiceTestPage';
import WebVoicePage from './WebVoicePage';

// Loaded on demand: it brings the map library.
const HospitalDirectoryPage = lazy(() => import('./HospitalDirectoryPage'));

type Page =
  | 'overview'
  | 'contacts'
  | 'calls'
  | 'reports'
  | 'urgent'
  | 'advisories'
  | 'facilities'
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
type Facility = {
  id: string;
  name_en: string;
  name_ta: string;
  type: string;
  address_ta: string;
  district: string;
  ward: string | null;
  pincode: string | null;
  phone: string | null;
  is_24x7: boolean;
  user_id?: string | null;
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
  'facilities',
  'hospitals',
  'surveillance',
  'settings',
  'voice-test',
  'web-voice',
];
const labels: Record<Page, [string, string]> = {
  overview: ['Overview', 'கண்ணோட்டம்'],
  contacts: ['Contacts', 'தொடர்புகள்'],
  calls: ['Calls & campaigns', 'அழைப்புகள்'],
  reports: ['Reports', 'அறிக்கைகள்'],
  urgent: ['Urgent queue', 'அவசர வரிசை'],
  advisories: ['Advisories', 'ஆலோசனைகள்'],
  facilities: ['Facilities', 'மருத்துவ நிலையங்கள்'],
  hospitals: ['Hospital directory', 'மருத்துவமனை பட்டியல்'],
  surveillance: ['Surveillance', 'கண்காணிப்பு'],
  settings: ['Settings', 'அமைப்புகள்'],
  'voice-test': ['Voice test', 'குரல் சோதனை'],
  'web-voice': ['Voice demo', 'குரல் டெமோ'],
};
const symbols: Record<Page, string> = {
  overview: '⌂',
  contacts: '♧',
  calls: '◷',
  reports: '▦',
  urgent: '⚑',
  advisories: '＋',
  facilities: '⌖',
  hospitals: '✚',
  surveillance: '◉',
  settings: '⚙',
  'voice-test': '♫',
  'web-voice': '◎',
};
const text = (ta: boolean, en: string, tamil: string) => (ta ? tamil : en);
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
  const [userId, setUserId] = useState<string | null>(null);
  const [loggedIn, setLoggedIn] = useState(false);
  const [isAdmin, setIsAdmin] = useState(false);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [loginError, setLoginError] = useState('');
  const [page, setPage] = useState<Page>('overview');
  const [selectedCall, setSelectedCall] = useState<Call | null>(null);
  const [isTamil, setIsTamil] = useState(false);
  const [contacts, setContacts] = useState<Contact[]>([]);
  const [calls, setCalls] = useState<Call[]>([]);
  // Campaign simulations live only in this tab, apart from telephone records and statistics.
  const [simulations, setSimulations] = useState<Call[]>([]);
  const [symptoms, setSymptoms] = useState<Symptom[]>([]);
  const [reports, setReports] = useState<Report[]>([]);
  const [advisories, setAdvisories] = useState<Advisory[]>([]);
  const [facilities, setFacilities] = useState<Facility[]>([]);
  const [urgentFlags, setUrgentFlags] = useState<UrgentFlag[]>([]);
  const [clusters, setClusters] = useState<Cluster[]>([]);
  const [selectedContacts, setSelectedContacts] = useState<string[]>([]);
  const [notice, setNotice] = useState('');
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
      supabase
        .from('facilities')
        .select('*')
        .or(`user_id.is.null,user_id.eq.${userId}`)
        .eq('is_sample', false)
        .order('district')
        .limit(500),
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
    setFacilities((results[5].data ?? []) as Facility[]);
    setUrgentFlags((results[6].data ?? []) as UrgentFlag[]);
    setClusters((results[7].data ?? []) as Cluster[]);
    const failed = results.find((result) => result.error);
    if (failed?.error)
      setNotice(
        'Some dashboard data could not be loaded. Check the Supabase connection and row policies.',
      );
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
    // Demo mode has no database: it shows clearly marked SAMPLE rows instead.
    () =>
      mockMode
        ? sampleMonitoringRows()
        : buildMonitoringRows(calls, symptoms, urgentFlags, reports),
    [calls, symptoms, urgentFlags, reports],
  );
  const reportForCall = selectedCall
    ? reports.find((report) => report.call_id === selectedCall.id)
    : undefined;
  const symptomsForCall = selectedCall
    ? symptoms.find((item) => item.call_id === selectedCall.id)
    : undefined;

  async function signIn(event: React.FormEvent) {
    event.preventDefault();
    setLoginError('');
    if (mockMode) {
      setLoggedIn(true);
      setIsAdmin(true);
      setUserId('demo-operator');
      setNotice('Demo mode is active. No real calls or citizen records are used.');
      return;
    }
    if (!supabase) {
      setLoginError('Set VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY to enable sign in.');
      return;
    }
    const { data, error } = await supabase.auth.signInWithPassword({ email, password });
    if (error) {
      setLoginError(error.message);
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
        parsed.errors.map((item) => `Line ${item.line}: ${item.reason}`).join(' · ') ||
          'No valid rows.',
      );
      return;
    }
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
      setNotice(
        `${rows.length} contact${rows.length === 1 ? '' : 's'} imported into this local demo.${parsed.errors.length ? ` ${parsed.errors.length} row(s) skipped.` : ''}`,
      );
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
        setNotice(`Import failed: ${error.message}`);
        return;
      }
      await refresh();
      setNotice(
        `${rows.length} contacts imported.${parsed.errors.length ? ` ${parsed.errors.length} row(s) skipped.` : ''}`,
      );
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
      setNotice(parsed.errors[0]?.reason ?? 'Contact could not be added.');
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
        setNotice(`Could not add contact: ${error.message}`);
        return;
      }
      await refresh();
    }
    setNewContact({ name: '', phone: '', district: '', consent: false });
    setNotice('Contact added. Call permission is separate from recording and health-data consent.');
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
        setNotice(`Could not update contact: ${error.message}`);
        return;
      }
      await refresh();
    }
    setNotice('Contact updated.');
  }

  async function deleteContact(contact: Contact) {
    if (!window.confirm(`Delete contact ${contact.name}? Existing call records will remain.`))
      return;
    if (mockMode) setContacts((rows) => rows.filter((row) => row.id !== contact.id));
    else if (supabase && userId) {
      const { error } = await supabase
        .from('contacts')
        .delete()
        .eq('id', contact.id)
        .eq('user_id', userId);
      if (error) {
        setNotice(`Could not delete contact: ${error.message}`);
        return;
      }
      await refresh();
    }
    setSelectedContacts((ids) => ids.filter((id) => id !== contact.id));
    setNotice('Contact deleted. Call history is retained.');
  }

  async function startCalls() {
    if (busy) return;
    const targets = contacts.filter(
      (contact) =>
        contact.consent_to_call &&
        (!selectedContacts.length || selectedContacts.includes(contact.id)),
    );
    if (!targets.length) {
      setNotice('Select at least one contact with explicit call consent.');
      return;
    }
    const { batch, remaining } = takeBatch(targets);
    const remainingNote = remaining.length
      ? ` ${remaining.length} more contact(s) stay selected; start again after these finish.`
      : '';
    if (telephonyEnabled && !withinCallWindow()) {
      setNotice(
        `Live calls are allowed only between ${clock(callingWindow.startMinutes)} and ${clock(callingWindow.endMinutes)} India time.`,
      );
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
      setNotice(
        `${newCalls.length} campaign simulation${newCalls.length === 1 ? '' : 's'} created. No phone calls were placed.${remainingNote}`,
      );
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
        results?: Array<{
          status: string;
          failure_code?: string;
          failure_stage?: string;
          failure_message?: string;
        }>;
      };
      const pending = result.pending_contact_ids ?? [];
      const failed = result.results?.filter((item) => item.status === 'failed').length ?? 0;
      const failureDetails = [
        ...new Set(
          result.results
            ?.filter((item) => item.status === 'failed')
            .map((item) => {
              if (item.failure_code === 'twilio_trial_parameters_restricted') {
                return 'The telephony provider does not allow the audio-stream connection for this account (twilio_trial_parameters_restricted). No call was placed.';
              }
              return item.failure_code
                ? `${item.failure_code}${item.failure_stage ? ` at ${item.failure_stage}` : ''}${item.failure_message ? `: ${item.failure_message}` : ''}`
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
          ? `${result.started ?? 0} call(s) started by this campaign.${onLine ? ` ${onLine} call(s) on the line now.` : ''}${remainingNote}${pending.length ? ` ${pending.length} contact(s) remain selected; retry after active calls finish.` : ''}${failed ? ` ${failed} call(s) failed.${failureDetails.length ? ` Diagnostic: ${failureDetails.join(', ')}.` : ' Review the call log before retrying.'}` : ''}`
          : `Campaign could not start: ${result.error ?? response.statusText}`,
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
      if (error) setNotice(`Could not acknowledge alert: ${error.message}`);
      else await refresh();
    }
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
      if (error) setNotice(`Could not acknowledge signal: ${error.message}`);
      else await refresh();
    }
  }
  async function saveSetting(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    if (mockMode) {
      setNotice('Demo settings are local to this session.');
      return;
    }
    if (supabase && userId) {
      const { error } = await supabase.from('settings').upsert({
        user_id: userId,
        cluster_rate_threshold: Number(form.get('rate')),
        cluster_min_reports: Number(form.get('minimum')),
        recording_retention_days: Number(form.get('retention')),
        call_time_limit_seconds: Number(form.get('limit')),
        voice: String(form.get('voice')),
      });
      setNotice(error ? `Settings were not saved: ${error.message}` : 'Settings saved.');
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
      setNotice(error ? `Could not add advisory: ${error.message}` : 'Advisory added.');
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
        setNotice(`Could not update advisory: ${error.message}`);
        return;
      }
      await refresh();
    }
    setNotice('Advisory updated.');
  }
  async function deleteAdvisory(item: Advisory) {
    if (!window.confirm(`Delete advisory ${item.disease_name_en}?`)) return;
    if (mockMode) setAdvisories((rows) => rows.filter((row) => row.id !== item.id));
    else if (supabase && userId) {
      const { error } = await supabase
        .from('advisories')
        .delete()
        .eq('id', item.id)
        .eq('user_id', userId);
      if (error) {
        setNotice(`Could not delete advisory: ${error.message}`);
        return;
      }
      await refresh();
    }
    setNotice('Advisory deleted.');
  }
  async function addFacility(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const row = {
      name_en: String(form.get('name_en')),
      name_ta: String(form.get('name_ta')),
      type: String(form.get('type')),
      address_ta: String(form.get('address_ta')),
      district: String(form.get('district')),
      ward: String(form.get('ward')) || null,
      pincode: String(form.get('pincode')) || null,
      phone: String(form.get('phone')) || null,
      is_24x7: form.get('is_24x7') === 'on',
      user_id: userId,
      created_by: userId,
      is_sample: false,
    };
    if (mockMode) setFacilities((items) => [{ ...row, id: localId(), user_id: userId }, ...items]);
    else if (supabase) {
      const { error } = await supabase.from('facilities').insert(row);
      setNotice(error ? `Could not add facility: ${error.message}` : 'Facility added.');
      if (!error) await refresh();
    }
  }
  async function updateFacility(id: string, values: Record<string, string | boolean>) {
    const patch = {
      name_en: String(values.name_en),
      name_ta: String(values.name_ta),
      type: String(values.type),
      address_ta: String(values.address_ta),
      district: String(values.district),
      ward: String(values.ward) || null,
      pincode: String(values.pincode) || null,
      phone: String(values.phone) || null,
      is_24x7: values.is_24x7 === true,
    };
    if (mockMode)
      setFacilities((items) =>
        items.map((item) => (item.id === id ? { ...item, ...patch } : item)),
      );
    else if (supabase && userId) {
      const { error } = await supabase
        .from('facilities')
        .update(patch)
        .eq('id', id)
        .eq('user_id', userId);
      if (error) {
        setNotice(`Could not update facility: ${error.message}`);
        return;
      }
      await refresh();
    }
    setNotice('Facility updated.');
  }
  async function deleteFacility(item: Facility) {
    if (!window.confirm(`Delete facility ${item.name_en}?`)) return;
    if (mockMode) setFacilities((rows) => rows.filter((row) => row.id !== item.id));
    else if (supabase && userId) {
      const { error } = await supabase
        .from('facilities')
        .delete()
        .eq('id', item.id)
        .eq('user_id', userId);
      if (error) {
        setNotice(`Could not delete facility: ${error.message}`);
        return;
      }
      await refresh();
    }
    setNotice('Facility deleted.');
  }
  async function importFacilities(csv: string) {
    let parsed: string[][];
    try {
      parsed = parseCsvRows(csv);
    } catch (error) {
      setNotice(String(error));
      return;
    }
    if (parsed.length < 2) {
      setNotice('No facility rows found.');
      return;
    }
    const headers = parsed[0].map((item) => item.toLowerCase());
    const required = ['name_en', 'name_ta', 'type', 'address_ta', 'district'];
    if (required.some((key) => !headers.includes(key))) {
      setNotice(`Facility CSV requires: ${required.join(', ')}`);
      return;
    }
    const index = (key: string) => headers.indexOf(key);
    const rows = parsed
      .slice(1)
      .map((cells) => ({
        name_en: cells[index('name_en')] ?? '',
        name_ta: cells[index('name_ta')] ?? '',
        type: cells[index('type')] ?? '',
        address_ta: cells[index('address_ta')] ?? '',
        district: cells[index('district')] ?? '',
        ward: cells[index('ward')] || null,
        pincode: cells[index('pincode')] || null,
        phone: cells[index('phone')] || null,
        is_24x7: ['true', 'yes', '1'].includes((cells[index('is_24x7')] ?? '').toLowerCase()),
      }))
      .filter(
        (row) =>
          row.name_en &&
          row.name_ta &&
          row.district &&
          ['PHC', 'CHC', 'GH', 'private'].includes(row.type),
      );
    if (!rows.length) {
      setNotice('No valid facility rows found. Check names, district and type values.');
      return;
    }
    if (mockMode)
      setFacilities((items) => [
        ...rows.map((row) => ({ ...row, id: localId(), user_id: userId })),
        ...items,
      ]);
    else if (supabase && userId) {
      const { error } = await supabase
        .from('facilities')
        .insert(
          rows.map((row) => ({ ...row, user_id: userId, created_by: userId, is_sample: false })),
        );
      if (error) {
        setNotice(`Facility import failed: ${error.message}`);
        return;
      }
      await refresh();
    }
    setNotice(`${rows.length} facilities imported.`);
  }
  async function openCall(call: Call) {
    setSelectedCall(call);
    setRecordingUrl('');
    // Recordings are held by the telephony provider, so they are not fetched while it is inactive.
    if (call.isMock || !telephonyEnabled || !supabase) return;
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
        body: JSON.stringify({ callId: call.id }),
      },
    );
    if (response.ok) setRecordingUrl(URL.createObjectURL(await response.blob()));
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
        error={loginError}
      />
    );
  const localHost = ['localhost', '127.0.0.1'].includes(window.location.hostname);
  const webVoiceAvailable = localHost || Boolean(import.meta.env.VITE_WEB_VOICE_URL);
  const nav = pages
    .filter((item) => item !== 'voice-test' || (localHost && geminiVoiceTestEnabled))
    .filter((item) => item !== 'web-voice' || webVoiceAvailable)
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
        <span>{labels[item][Number(isTamil)]}</span>
      </button>
    ));
  return (
    <div className="app-shell">
      <aside className="sidebar">
        <div className="brand">
          <div className="brand-mark">ந</div>
          <div>
            <strong>NALAM</strong>
            <small>நலம் · wellbeing</small>
          </div>
        </div>
        <div className="workspace-label">OPERATOR WORKSPACE</div>
        <nav>{nav}</nav>
        <div className="sidebar-bottom">
          <span className="status-dot" />
          {mockMode ? 'Demo mode · offline' : 'Connected workspace'}
          <small>Data is private to this workspace</small>
        </div>
      </aside>
      <main className="main-area">
        <header className="topbar">
          <div className="breadcrumb">
            <span>Workspace</span>
            <b>/</b>
            <strong>{selectedCall ? 'Call detail' : labels[page][Number(isTamil)]}</strong>
          </div>
          <div className="top-actions">
            <span className="clock-chip">IST&nbsp; {indiaTime()}</span>
            <button className="language-toggle" onClick={() => setIsTamil((value) => !value)}>
              {isTamil ? 'EN' : 'தமிழ்'}
            </button>
            <div className="avatar">{mockMode ? 'D' : (email[0]?.toUpperCase() ?? 'O')}</div>
            <button className="text-button" onClick={() => void signOut()}>
              {text(isTamil, 'Sign out', 'வெளியேறு')}
            </button>
          </div>
        </header>
        <div className="content-wrap">
          {mockMode && (
            <div className="demo-banner">
              <span className="demo-icon">◈</span>
              <div>
                <strong>DEMO MODE</strong>
                <span>
                  Dashboard demo data stays in this browser session and no phone calls are placed. A
                  real Voice demo conversation needs a signed-in workspace.
                </span>
              </div>
              <button onClick={() => setNotice('Demo mode uses synthetic local data only.')}>
                About demo
              </button>
            </div>
          )}
          {/* Notices come from phone and data actions; the browser demo reports its own status. */}
          {notice && page !== 'web-voice' && (
            <div className="notice" role="status">
              <span>{notice}</span>
              <button aria-label="Dismiss notice" onClick={() => setNotice('')}>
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
                  ta={isTamil}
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
                  ta={isTamil}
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
                <ReportsPage rows={monitoring} ta={isTamil} sample={mockMode} />
              )}
              {page === 'urgent' && (
                <UrgentPage flags={urgentFlags} acknowledge={acknowledgeUrgent} />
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
              {page === 'facilities' && (
                <FacilitiesPage
                  admin={isAdmin}
                  facilities={facilities}
                  addFacility={addFacility}
                  updateFacility={updateFacility}
                  deleteFacility={deleteFacility}
                  importFacilities={importFacilities}
                />
              )}
              {page === 'hospitals' && (
                <Suspense fallback={<section className="panel">Loading…</section>}>
                  <HospitalDirectoryPage
                    supabase={supabase}
                    mockMode={mockMode}
                    admin={isAdmin}
                    ta={isTamil}
                  />
                </Suspense>
              )}
              {page === 'surveillance' && (
                <SurveillancePage clusters={clusters} acknowledge={acknowledgeCluster} />
              )}
              {page === 'settings' && <SettingsPage save={saveSetting} />}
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
  error: string;
}) {
  return (
    <main className="login-shell">
      <section className="login-card">
        <div className="brand login-brand">
          <div className="brand-mark">ந</div>
          <div>
            <strong>NALAM</strong>
            <small>நலம் · community health</small>
          </div>
        </div>
        <div className="login-heading">
          <span className="eyebrow">HEALTH OPERATIONS</span>
          <h1>Good care starts with clear information.</h1>
          <p>Sign in to manage consented outreach, health advisories and urgent follow-up.</p>
        </div>
        {props.mockMode ? (
          <div className="demo-login">
            <span className="demo-badge">LOCAL DEMO</span>
            <p>
              No account or external service is used. Demo data remains in this browser session.
            </p>
            <button
              className="primary-button wide"
              onClick={() => props.signIn({ preventDefault: () => undefined } as React.FormEvent)}
            >
              Enter demo dashboard <span>→</span>
            </button>
          </div>
        ) : (
          <form className="login-form" onSubmit={props.signIn}>
            <label>
              Email address
              <input
                type="email"
                autoComplete="username"
                required
                value={props.email}
                onChange={(event) => props.setEmail(event.target.value)}
              />
            </label>
            <label>
              Password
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
              Sign in <span>→</span>
            </button>
            <small>Authentication is handled by Supabase Auth.</small>
          </form>
        )}
        <div className="login-footer">
          <span>◉ &nbsp;Consent-led outreach</span>
          <span>Secure operator access</span>
        </div>
      </section>
      <aside className="login-art">
        <div className="orbit orbit-one" />
        <div className="orbit orbit-two" />
        <div className="art-center">
          <div className="heart-mark">✳</div>
          <span>நலம்</span>
          <small>Care. Clarity. Community.</small>
        </div>
        <div className="art-note note-one">
          <span>01</span> Listen with care
        </div>
        <div className="art-note note-two">
          <span>02</span> Share verified guidance
        </div>
        <div className="art-footer">PUBLIC HEALTH · TAMIL NADU</div>
      </aside>
    </main>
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
  ta: boolean;
  onNavigate: (page: Page) => void;
}) {
  const answered = props.calls.filter((call) => !call.isMock && call.status === 'completed').length;
  return (
    <>
      <PageHeading
        eyebrow="FIELD PICTURE"
        title={text(props.ta, 'Community health overview', 'சுகாதாரக் கண்ணோட்டம்')}
        description={text(
          props.ta,
          'A clear view of consented outreach and follow-up across your service area.',
          'உங்கள் சேவைப் பகுதியில் ஒப்புதல் பெற்ற அழைப்புகள் மற்றும் தொடர்ச்சியான உதவியின் நிலை.',
        )}
        action={
          <span className="updated-label">
            <span className="status-dot" />{' '}
            {text(props.ta, 'Updated just now', 'இப்போது புதுப்பிக்கப்பட்டது')}
          </span>
        }
      />
      <section className="stat-grid">
        <StatCard
          label="Calls placed"
          value={props.calls.length}
          note={`${answered} answered · phone records only`}
          tone="mint"
          icon="◷"
        />
        <StatCard
          label="Call consent rate"
          value={`${props.consentRate}%`}
          note="Calls with explicit recording consent"
          tone="blue"
          icon="✓"
        />
        <StatCard
          label="Households reporting fever"
          value={props.fever}
          note="From consented symptom reports"
          tone="gold"
          icon="⌁"
        />
        <StatCard
          label="Urgent follow-ups"
          value={props.urgent}
          note="Awaiting operator acknowledgement"
          tone="rose"
          icon="⚑"
        />
      </section>
      <section className="overview-grid">
        <article className="panel">
          <div className="panel-heading">
            <div>
              <span className="eyebrow">RECENT ACTIVITY</span>
              <h2>Latest calls</h2>
            </div>
            <span className="panel-count">{props.calls.length} total</span>
          </div>
          {props.calls.length ? (
            <div className="mini-list">
              {props.calls.slice(0, 5).map((call) => (
                <div className="mini-row" key={call.id}>
                  <div className="person-avatar">{(call.contact_name ?? 'C')[0]}</div>
                  <div className="mini-person">
                    <strong>{call.contact_name ?? 'Unknown contact'}</strong>
                    <small>
                      {new Date(call.started_at).toLocaleString('en-IN', {
                        dateStyle: 'medium',
                        timeStyle: 'short',
                      })}
                    </small>
                  </div>
                  <StatusPill status={call.isMock ? 'simulated' : call.status} />
                </div>
              ))}
            </div>
          ) : (
            <Empty
              title="No calls yet"
              message="Import consented contacts and start a campaign when you are ready."
            />
          )}
        </article>
        <article className="panel signal-panel">
          <div className="panel-heading">
            <div>
              <span className="eyebrow">SURVEILLANCE</span>
              <h2>Signals for review</h2>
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
                    {cluster.fever_reports} fever reports · {Math.round(Number(cluster.rate) * 100)}
                    % signal rate
                  </small>
                </div>
                <span className="review-label">Human review</span>
              </div>
            ))
          ) : (
            <Empty
              title="No signals to review"
              message="Signals are prompts for review only, not confirmed outbreaks."
            />
          )}
          <div className="signal-footnote">
            Signals support human review; they are not confirmed outbreaks.
          </div>
        </article>
      </section>
      <section className="bottom-grid">
        <article className="panel start-panel">
          <div className="start-symbol">＋</div>
          <div>
            <span className="eyebrow">GET STARTED</span>
            <h2>Build a consent-first campaign</h2>
            <p>
              Import your contact list, confirm call consent, then review each call and follow-up.
            </p>
          </div>
          <button className="subtle-link" onClick={() => props.onNavigate('contacts')}>
            Add contacts <span>→</span>
          </button>
        </article>
        <article className="panel guidance-panel">
          <span className="eyebrow">DATA NOTE</span>
          <p>
            Sample advisories and facilities are marked as sample data. Replace them with current
            official records before live use.
          </p>
          <small>Health guidance is informational and does not replace clinical care.</small>
        </article>
      </section>
    </>
  );
}

function StatusPill({ status }: { status: string }) {
  const name =
    status === 'no_answer'
      ? 'No answer'
      : status === 'simulated'
        ? 'Mock simulation'
        : status.replaceAll('_', ' ');
  return (
    <span
      className={`status-pill ${status === 'completed' ? 'success' : status === 'failed' ? 'danger' : status === 'simulated' ? 'demo' : ''}`}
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
  ta: boolean;
}) {
  const [showAdd, setShowAdd] = useState(false);
  const [showImport, setShowImport] = useState(false);
  const [editing, setEditing] = useState<Contact | null>(null);
  return (
    <>
      <PageHeading
        eyebrow="PEOPLE & PERMISSION"
        title={text(props.ta, 'Contacts', 'தொடர்புகள்')}
        description="Maintain the minimum contact details needed for outreach. Call consent is off by default."
        action={
          <div className="button-row">
            <button className="outline-button" onClick={() => setShowImport((value) => !value)}>
              ⇧ &nbsp;Import CSV
            </button>
            <button className="primary-button" onClick={() => setShowAdd((value) => !value)}>
              ＋ &nbsp;Add contact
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
            Name
            <input
              required
              value={props.newContact.name}
              onChange={(event) =>
                props.setNewContact({ ...props.newContact, name: event.target.value })
              }
            />
          </label>
          <label>
            Phone (E.164)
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
            District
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
            Caller has consented to be called
          </label>
          <button className="primary-button">Save contact</button>
        </form>
      )}
      {showImport && (
        <div className="panel import-panel">
          <div>
            <span className="eyebrow">CSV IMPORT</span>
            <h2>Bring in a contact list</h2>
            <p>
              Required columns: <code>name,phone</code>. Optional: district, ward, pincode,
              preferred_language, consent_to_call.
            </p>
          </div>
          <textarea
            aria-label="Contact CSV"
            placeholder={
              'name,phone,district,consent_to_call\nLakshmi,+919999999991,Thanjavur,true'
            }
            value={props.importText}
            onChange={(event) => props.setImportText(event.target.value)}
          />
          <div className="import-actions">
            <span>Phones must use E.164 format. Duplicate numbers are skipped.</span>
            <button className="primary-button" onClick={props.importContacts}>
              Import contacts
            </button>
          </div>
        </div>
      )}
      {editing && (
        <RecordEditor
          title={`Edit ${editing.name}`}
          fields={[
            { name: 'name', label: 'Name', value: editing.name },
            { name: 'phone', label: 'Phone (E.164)', value: editing.phone, type: 'tel' },
            { name: 'district', label: 'District', value: editing.district ?? '' },
            {
              name: 'consent_to_call',
              label: 'Caller has consented to be called',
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
            <strong>Contact directory</strong>
            <small>
              {props.contacts.length} records ·{' '}
              {props.contacts.filter((item) => item.consent_to_call).length} with call consent
            </small>
          </div>
          <span className="muted-tag">Private to this workspace</span>
        </div>
        {props.contacts.length ? (
          <div className="table-scroll">
            <table>
              <thead>
                <tr>
                  <th>Select</th>
                  <th>Name</th>
                  <th>Phone</th>
                  <th>Area</th>
                  <th>Language</th>
                  <th>Call consent</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {props.contacts.map((contact) => (
                  <tr key={contact.id}>
                    <td>
                      <input
                        aria-label={`Select ${contact.name}`}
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
                    <td>{contact.preferred_language === 'ta' ? 'தமிழ்' : 'English'}</td>
                    <td>
                      <span
                        className={`consent-chip ${contact.consent_to_call ? 'consented' : ''}`}
                      >
                        {contact.consent_to_call ? '✓ Consented' : 'Not consented'}
                      </span>
                    </td>
                    <td>
                      <div className="row-actions">
                        <button className="table-link" onClick={() => setEditing(contact)}>
                          Edit
                        </button>
                        <button
                          className="table-danger"
                          onClick={() => void props.deleteContact(contact)}
                        >
                          Delete
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <Empty
            title="Your contact list is empty"
            message="Add one contact or import a CSV. Call permission remains off unless it was explicitly provided."
          />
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
  const eligible = props.contacts.filter((contact) => contact.consent_to_call);
  const rows = [...props.simulations, ...props.calls];
  return (
    <>
      <PageHeading
        eyebrow="OUTREACH"
        title="Campaigns & calls"
        description={
          telephonyEnabled
            ? 'Each campaign uses the same single-call path. Only contacts with recorded permission are eligible.'
            : 'Campaigns are simulated. Only contacts with recorded permission are eligible.'
        }
        action={
          <button
            data-testid="start-batch"
            className="primary-button"
            onClick={props.startCalls}
            disabled={props.busy || !eligible.length}
          >
            {props.busy
              ? 'Preparing…'
              : telephonyEnabled
                ? '▶  Start campaign'
                : '▶  Start mock batch'}
          </button>
        }
      />
      {telephonyEnabled ? (
        <div className="campaign-notice">
          <span>◷</span>
          <div>
            <strong>
              Calling hours: {clock(callingWindow.startMinutes)}–{clock(callingWindow.endMinutes)}{' '}
              India time
            </strong>
            <p>
              Live campaigns are blocked outside the calling window. Live campaigns send calls
              through the configured telephony provider to the selected consented contacts.
            </p>
          </div>
          <span className="time-window">
            {withinCallWindow() ? 'WINDOW OPEN' : 'WINDOW CLOSED'}
          </span>
        </div>
      ) : (
        <div className="campaign-notice">
          <span>◎</span>
          <div>
            <strong>Simulation only — no phone calls are placed</strong>
            <p>
              Real telephone calling is a future feature that requires a separately configured
              telephony provider. To talk with NALAM now, use the browser Voice demo.
            </p>
          </div>
          {props.openVoiceDemo && (
            <button className="outline-button small" onClick={props.openVoiceDemo}>
              Open Voice demo
            </button>
          )}
        </div>
      )}
      <div className="campaign-grid">
        <section className="panel target-panel">
          <div className="panel-heading">
            <div>
              <span className="eyebrow">ELIGIBLE AUDIENCE</span>
              <h2>Choose contacts</h2>
            </div>
            <span className="panel-count">{eligible.length} eligible</span>
          </div>
          {eligible.length ? (
            <>
              <p className="supporting">Only records with explicit call consent can be selected.</p>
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
                    <span className="person-avatar">{contact.name[0]}</span>
                    <span>
                      <strong>{contact.name}</strong>
                      <small>
                        {contact.district || 'Area not provided'} · {contact.phone}
                      </small>
                    </span>
                    <span className="consent-chip consented">Consented</span>
                  </label>
                ))}
              </div>
            </>
          ) : (
            <Empty
              title="No contacts ready for outreach"
              message="Add contacts and record call permission first. Permission to be called is separate from consent to recording and health-data collection."
            />
          )}
        </section>
        <section className="panel campaign-settings">
          <span className="eyebrow">CAMPAIGN SAFEGUARDS</span>
          <h2>{telephonyEnabled ? 'Before a call starts' : 'What a simulation does'}</h2>
          <ul>
            {(telephonyEnabled
              ? [
                  'Contact opted in to receiving a call',
                  'One fresh voice session per call',
                  'Recording only after spoken consent',
                  'Maximum batch size: 25 contacts',
                  'Maximum concurrent calls: 3',
                ]
              : [
                  'Uses only contacts with recorded call permission',
                  'Places no call and contacts no telephony provider',
                  'Stays in this browser tab and is left out of statistics',
                  'Maximum batch size: 25 contacts',
                ]
            ).map((item) => (
              <li key={item}>
                <span>✓</span> {item}
              </li>
            ))}
          </ul>
          <div className="campaign-boundary">No live listening is available in this dashboard.</div>
        </section>
      </div>
      <div className="table-panel">
        <div className="table-toolbar">
          <div>
            <strong>Call history</strong>
            <small>
              Open a call to review its report. Voice demo sessions are not listed here.
            </small>
          </div>
          <span className="muted-tag">
            {props.calls.length} phone records · {props.simulations.length} simulations
          </span>
        </div>
        {rows.length ? (
          <div className="table-scroll">
            <table>
              <thead>
                <tr>
                  <th>Contact</th>
                  <th>Started</th>
                  <th>Status</th>
                  <th>Outcome</th>
                  <th>Consent</th>
                  <th>Review</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((call) => (
                  <tr key={call.id}>
                    <td>
                      <strong>{call.contact_name ?? 'Unknown contact'}</strong>
                    </td>
                    <td>
                      {new Date(call.started_at).toLocaleString('en-IN', {
                        dateStyle: 'medium',
                        timeStyle: 'short',
                      })}
                    </td>
                    <td>
                      <StatusPill status={call.isMock ? 'simulated' : call.status} />
                    </td>
                    <td>{call.outcome?.replaceAll('_', ' ') ?? '—'}</td>
                    <td>{call.consent_status}</td>
                    <td>
                      <button
                        data-testid={`open-report-${call.id}`}
                        className="table-link"
                        onClick={() => props.openCall(call)}
                      >
                        Open report →
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <Empty
            title="No calls to show"
            message="After your first campaign, call status and review links will appear here."
          />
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
  return (
    <>
      <button className="back-button" onClick={props.back}>
        ← &nbsp;Back to calls
      </button>
      <PageHeading
        eyebrow="CALL RECORD"
        title={props.call.contact_name ?? 'Call detail'}
        description={`Call ID · ${props.call.id}`}
        action={<StatusPill status={props.call.isMock ? 'simulated' : props.call.status} />}
      />
      <div className="detail-grid">
        <section className="panel">
          <div className="panel-heading">
            <div>
              <span className="eyebrow">POST-CALL SUMMARY</span>
              <h2>What was captured</h2>
            </div>
            <span className="confidence-chip">
              Confidence {Math.round((props.report?.raw_analysis.confidence_score ?? 0) * 100)}%
            </span>
          </div>
          {props.call.isMock ? (
            <div className="analysis-note">
              <strong>Recording unavailable</strong>
              <p>
                This local simulation contains no call audio or health report. No transcript or
                symptom details were generated.
              </p>
            </div>
          ) : (
            <>
              <p className="detail-summary">
                {props.report?.summary ?? 'No post-call report is available yet.'}
              </p>
              {props.report?.health_concerns?.map((item) => (
                <span className="concern-chip" key={item}>
                  {item}
                </span>
              ))}
              {props.report?.transcript && (
                <details>
                  <summary>View transcript</summary>
                  <p className="transcript">{props.report.transcript}</p>
                </details>
              )}
            </>
          )}
          {props.symptom && (
            <div className="symptom-card">
              <strong>Household symptom record</strong>
              <p>{props.symptom.anyone_with_fever ? 'Fever reported' : 'No fever reported'}</p>
              <small>Captured only after explicit consent.</small>
            </div>
          )}
        </section>
        <section className="panel recording-panel">
          <span className="eyebrow">CALL AUDIO</span>
          <h2>Recording</h2>
          {props.recordingUrl ? (
            <audio controls src={props.recordingUrl} />
          ) : (
            <div className="recording-empty">
              <div>♫</div>
              <strong>
                {props.call.isMock ? 'No audio in a mock call' : 'No recording available'}
              </strong>
              <p>
                {telephonyEnabled
                  ? 'Audio is available only when the caller agreed to recording and the telephony provider finished processing it.'
                  : 'Phone recordings are not retrieved while phone calling is inactive.'}
              </p>
            </div>
          )}
          <div className="privacy-note">
            🔒 &nbsp;Recording access follows workspace permissions and configured retention.
          </div>
        </section>
      </div>
    </>
  );
}

function UrgentPage(props: { flags: UrgentFlag[]; acknowledge: (flag: UrgentFlag) => void }) {
  const pending = props.flags.filter((flag) => !flag.acknowledged_at);
  return (
    <>
      <PageHeading
        eyebrow="HUMAN FOLLOW-UP"
        title="Urgent queue"
        description="Caller-reported danger signs are routed here for operator follow-up."
      />
      <div className="table-panel">
        <div className="table-toolbar">
          <div>
            <strong>Needs acknowledgement</strong>
            <small>
              {pending.length} open alert{pending.length === 1 ? '' : 's'}
            </small>
          </div>
          <span className="urgent-count">⚑ {pending.length} open</span>
        </div>
        {props.flags.length ? (
          <div className="table-scroll">
            <table>
              <thead>
                <tr>
                  <th>Reason reported</th>
                  <th>Call</th>
                  <th>Received</th>
                  <th>Status</th>
                  <th>Action</th>
                </tr>
              </thead>
              <tbody>
                {props.flags.map((flag) => (
                  <tr key={flag.id}>
                    <td>
                      <strong>{flag.reason}</strong>
                    </td>
                    <td className="mono">{flag.call_id.slice(0, 10)}…</td>
                    <td>
                      {new Date(flag.created_at).toLocaleString('en-IN', {
                        dateStyle: 'medium',
                        timeStyle: 'short',
                      })}
                    </td>
                    <td>
                      <StatusPill status={flag.acknowledged_at ? 'acknowledged' : 'urgent'} />
                    </td>
                    <td>
                      {flag.acknowledged_at ? (
                        <span className="muted-tag">Acknowledged</span>
                      ) : (
                        <button
                          className="outline-button small"
                          onClick={() => props.acknowledge(flag)}
                        >
                          Acknowledge
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <Empty
            title="No urgent alerts"
            message="Urgent flags from calls appear here and need human follow-up."
          />
        )}
      </div>
    </>
  );
}

type EditorField = {
  name: string;
  label: string;
  value: string | boolean;
  type?: string;
  options?: string[];
};

function RecordEditor(props: {
  title: string;
  fields: EditorField[];
  close: () => void;
  save: (values: Record<string, string | boolean>) => Promise<void>;
}) {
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
          <button className="text-button" aria-label="Close editor" onClick={props.close}>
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
                        <option key={option}>{option}</option>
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
              Cancel
            </button>
            <button className="primary-button" disabled={saving}>
              {saving ? 'Saving…' : 'Save changes'}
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
  const [editing, setEditing] = useState<Advisory | null>(null);
  return (
    <>
      <PageHeading
        eyebrow="VERIFIED GUIDANCE"
        title="Health advisories"
        description={
          props.admin
            ? 'Only active records from this table are spoken during calls. Replace sample entries with current official information.'
            : 'Only an administrator can manage advisory records. Current guidance remains read-only for operators.'
        }
      />
      {props.admin && (
        <details className="panel editor">
          <summary>＋ Add an advisory</summary>
          <form className="form-grid" onSubmit={props.addAdvisory}>
            <label>
              Scope
              <select name="scope">
                <option value="district">District</option>
                <option value="ward">Ward</option>
                <option value="pincode">Pincode</option>
                <option value="state">State</option>
              </select>
            </label>
            <label>
              Exact area key
              <input name="scope_value" required />
            </label>
            <label>
              Disease (English)
              <input name="disease_name_en" required />
            </label>
            <label>
              Disease (Tamil)
              <input name="disease_name_ta" required />
            </label>
            <label>
              Severity
              <select name="severity">
                <option>info</option>
                <option>watch</option>
                <option>alert</option>
              </select>
            </label>
            <label>
              Key symptoms (Tamil)
              <input name="key_symptoms_ta" required />
            </label>
            <label>
              Prevention tips (separate with |)
              <input name="prevention_ta" required />
            </label>
            <label>
              Issued on
              <input type="date" name="issued_on" required />
            </label>
            <label>
              Valid until
              <input type="date" name="valid_until" required />
            </label>
            <label>
              Source URL
              <input type="url" name="source_url" required />
            </label>
            <button className="primary-button">Save advisory</button>
          </form>
        </details>
      )}
      {editing && (
        <RecordEditor
          title={`Edit ${editing.disease_name_en}`}
          fields={[
            {
              name: 'scope',
              label: 'Scope',
              value: editing.scope,
              type: 'select',
              options: ['state', 'district', 'ward', 'pincode'],
            },
            { name: 'scope_value', label: 'Exact area key', value: editing.scope_value },
            { name: 'disease_name_en', label: 'Disease (English)', value: editing.disease_name_en },
            { name: 'disease_name_ta', label: 'Disease (Tamil)', value: editing.disease_name_ta },
            {
              name: 'severity',
              label: 'Severity',
              value: editing.severity,
              type: 'select',
              options: ['info', 'watch', 'alert'],
            },
            {
              name: 'key_symptoms_ta',
              label: 'Key symptoms (Tamil)',
              value: editing.key_symptoms_ta ?? '',
            },
            {
              name: 'prevention_ta',
              label: 'Prevention tips (separate with |)',
              value: (editing.prevention_ta ?? []).join(' | '),
              type: 'textarea',
            },
            { name: 'issued_on', label: 'Issued on', value: editing.issued_on, type: 'date' },
            { name: 'valid_until', label: 'Valid until', value: editing.valid_until, type: 'date' },
            { name: 'source_url', label: 'Source URL', value: editing.source_url, type: 'url' },
          ]}
          close={() => setEditing(null)}
          save={(values) => props.updateAdvisory(editing.id, values)}
        />
      )}
      <div className="table-panel">
        <div className="table-toolbar">
          <div>
            <strong>Active & recent advisories</strong>
            <small>{props.advisories.length} records</small>
          </div>
          <span className="muted-tag">Exact area matching</span>
        </div>
        {props.advisories.length ? (
          <div className="table-scroll">
            <table>
              <thead>
                <tr>
                  <th>Health topic</th>
                  <th>Area</th>
                  <th>Severity</th>
                  <th>Validity</th>
                  <th>Source</th>
                  <th>Actions</th>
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
                      {row.scope}: {row.scope_value}
                    </td>
                    <td>
                      <span className={`severity ${row.severity}`}>{row.severity}</span>
                      {row.is_sample && <span className="sample-label">Sample</span>}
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
                        Open source ↗
                      </a>
                    </td>
                    <td>
                      {props.admin && row.user_id && !row.is_sample ? (
                        <div className="row-actions">
                          <button className="table-link" onClick={() => setEditing(row)}>
                            Edit
                          </button>
                          <button
                            className="table-danger"
                            onClick={() => void props.deleteAdvisory(row)}
                          >
                            Delete
                          </button>
                        </div>
                      ) : (
                        <span className="muted-tag">Read only</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <Empty
            title="No advisories found"
            message="Add current official guidance with a source, scope and validity dates."
          />
        )}
      </div>
    </>
  );
}

function FacilitiesPage(props: {
  admin: boolean;
  facilities: Facility[];
  addFacility: (event: React.FormEvent<HTMLFormElement>) => void;
  updateFacility: (id: string, values: Record<string, string | boolean>) => Promise<void>;
  deleteFacility: (item: Facility) => Promise<void>;
  importFacilities: (csv: string) => Promise<void>;
}) {
  const [importOpen, setImportOpen] = useState(false);
  const [csv, setCsv] = useState('');
  const [editing, setEditing] = useState<Facility | null>(null);
  return (
    <>
      <PageHeading
        eyebrow="CARE DIRECTORY"
        title="Health facilities"
        description={
          props.admin
            ? 'Facility lookup uses exact pincode, ward or district keys. Keep source data current.'
            : 'Only an administrator can manage facility records. Current facilities remain read-only for operators.'
        }
        action={
          props.admin ? (
            <button className="outline-button" onClick={() => setImportOpen((value) => !value)}>
              ⇧ Import CSV
            </button>
          ) : undefined
        }
      />
      {props.admin && importOpen && (
        <section className="panel import-panel">
          <div>
            <span className="eyebrow">FACILITY IMPORT</span>
            <p>
              Required columns: <code>name_en,name_ta,type,address_ta,district</code>. Optional:
              ward,pincode,phone,is_24x7.
            </p>
          </div>
          <textarea
            aria-label="Facility CSV"
            value={csv}
            onChange={(event) => setCsv(event.target.value)}
            placeholder={
              'name_en,name_ta,type,address_ta,district\nTown PHC,ஊர் ஆரம்ப சுகாதார நிலையம்,PHC,Main Road,Thanjavur'
            }
          />
          <div className="import-actions">
            <span>Only valid facility types are imported.</span>
            <button
              className="primary-button"
              onClick={() => {
                void props.importFacilities(csv);
                setCsv('');
              }}
            >
              Import facilities
            </button>
          </div>
        </section>
      )}
      {editing && (
        <RecordEditor
          title={`Edit ${editing.name_en}`}
          fields={[
            { name: 'name_en', label: 'Name (English)', value: editing.name_en },
            { name: 'name_ta', label: 'Name (Tamil)', value: editing.name_ta },
            {
              name: 'type',
              label: 'Type',
              value: editing.type,
              type: 'select',
              options: ['PHC', 'CHC', 'GH', 'private'],
            },
            { name: 'district', label: 'District', value: editing.district },
            { name: 'ward', label: 'Ward', value: editing.ward ?? '' },
            { name: 'pincode', label: 'Pincode', value: editing.pincode ?? '' },
            { name: 'phone', label: 'Phone', value: editing.phone ?? '', type: 'tel' },
            { name: 'address_ta', label: 'Address (Tamil)', value: editing.address_ta },
            { name: 'is_24x7', label: 'Open 24×7', value: editing.is_24x7, type: 'checkbox' },
          ]}
          close={() => setEditing(null)}
          save={(values) => props.updateFacility(editing.id, values)}
        />
      )}
      {props.admin && (
        <details className="panel editor">
          <summary>＋ Add a facility</summary>
          <form className="form-grid" onSubmit={props.addFacility}>
            <label>
              Name (English)
              <input name="name_en" required />
            </label>
            <label>
              Name (Tamil)
              <input name="name_ta" required />
            </label>
            <label>
              Type
              <select name="type">
                <option>PHC</option>
                <option>CHC</option>
                <option>GH</option>
                <option>private</option>
              </select>
            </label>
            <label>
              District
              <input name="district" required />
            </label>
            <label>
              Ward
              <input name="ward" />
            </label>
            <label>
              Pincode
              <input name="pincode" />
            </label>
            <label>
              Phone
              <input name="phone" />
            </label>
            <label>
              Address (Tamil)
              <input name="address_ta" required />
            </label>
            <label className="check-label">
              <input type="checkbox" name="is_24x7" /> Open 24×7
            </label>
            <button className="primary-button">Save facility</button>
          </form>
        </details>
      )}
      <div className="table-panel">
        <div className="table-toolbar">
          <div>
            <strong>Facility directory</strong>
            <small>{props.facilities.length} facilities</small>
          </div>
          <span className="muted-tag">PHC first · exact area</span>
        </div>
        {props.facilities.length ? (
          <div className="table-scroll">
            <table>
              <thead>
                <tr>
                  <th>Facility</th>
                  <th>Type</th>
                  <th>District / ward</th>
                  <th>Pincode</th>
                  <th>Hours</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {props.facilities.map((row) => (
                  <tr key={row.id}>
                    <td>
                      <strong>{row.name_ta}</strong>
                      <small className="table-sub">
                        {row.name_en} · {row.address_ta}
                      </small>
                    </td>
                    <td>{row.type}</td>
                    <td>
                      {row.district}
                      {row.ward ? ` · ${row.ward}` : ''}
                    </td>
                    <td>{row.pincode ?? '—'}</td>
                    <td>{row.is_24x7 ? '24×7' : (row.phone ?? 'Hours not listed')}</td>
                    <td>
                      {props.admin && row.user_id ? (
                        <div className="row-actions">
                          <button className="table-link" onClick={() => setEditing(row)}>
                            Edit
                          </button>
                          <button
                            className="table-danger"
                            onClick={() => void props.deleteFacility(row)}
                          >
                            Delete
                          </button>
                        </div>
                      ) : (
                        <span className="muted-tag">Read only</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <Empty
            title="No facilities in this workspace"
            message="Add verified facility details before offering a location to callers."
          />
        )}
      </div>
    </>
  );
}

function SurveillancePage(props: { clusters: Cluster[]; acknowledge: (cluster: Cluster) => void }) {
  return (
    <>
      <PageHeading
        eyebrow="72-HOUR SIGNALS"
        title="Surveillance review"
        description="Fever-report signals are a prompt for human review only. They are not confirmed outbreaks."
        action={<span className="review-label large">Human review only</span>}
      />
      <div className="surveillance-summary">
        <div>
          <span className="eyebrow">ACTIVE SIGNALS</span>
          <strong>{props.clusters.filter((row) => row.status === 'open').length}</strong>
        </div>
        <div>
          <span className="eyebrow">AREAS COVERED</span>
          <strong>{new Set(props.clusters.map((row) => row.district)).size}</strong>
        </div>
        <p>
          Computed from reached calls with persisted symptom reports in the rolling 72-hour window.
          Thresholds are configurable.
        </p>
      </div>
      <div className="table-panel">
        <div className="table-toolbar">
          <div>
            <strong>Area signals</strong>
            <small>Most recent computation first</small>
          </div>
          <span className="muted-tag">No case counts inferred</span>
        </div>
        {props.clusters.length ? (
          <div className="table-scroll">
            <table>
              <thead>
                <tr>
                  <th>District / ward</th>
                  <th>Fever reports</th>
                  <th>Reached reports</th>
                  <th>Rate</th>
                  <th>Window end</th>
                  <th>Status</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {props.clusters.map((cluster) => (
                  <tr key={cluster.id}>
                    <td>
                      <strong>{cluster.district}</strong>
                      <small className="table-sub">{cluster.ward ?? 'District view'}</small>
                    </td>
                    <td>{cluster.fever_reports}</td>
                    <td>{cluster.total_reached}</td>
                    <td>{Math.round(Number(cluster.rate) * 100)}%</td>
                    <td>{new Date(cluster.window_end).toLocaleString('en-IN')}</td>
                    <td>
                      <StatusPill status={cluster.status} />
                    </td>
                    <td>
                      {cluster.status === 'open' && (
                        <button
                          className="outline-button small"
                          onClick={() => props.acknowledge(cluster)}
                        >
                          Acknowledge
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <Empty
            title="No review signals"
            message="Signals appear after both the configured minimum report count and rate threshold are reached."
          />
        )}
      </div>
    </>
  );
}

function SettingsPage(props: { save: (event: React.FormEvent<HTMLFormElement>) => void }) {
  return (
    <>
      <PageHeading
        eyebrow="WORKSPACE CONTROLS"
        title="Settings"
        description="Set thresholds, retention and voice preferences for this workspace."
      />
      <form className="panel settings-form" onSubmit={props.save}>
        <div className="panel-heading">
          <div>
            <span className="eyebrow">SURVEILLANCE & PRIVACY</span>
            <h2>Operating thresholds</h2>
          </div>
          <span className="lock-mark">⌑</span>
        </div>
        <div className="settings-grid">
          <label>
            Fever rate threshold
            <input name="rate" type="number" step="0.01" min="0.01" max="1" defaultValue="0.10" />
            <small>Example: 0.10 means 10%.</small>
          </label>
          <label>
            Minimum fever reports
            <input name="minimum" type="number" min="1" defaultValue="5" />
            <small>Must be reached alongside rate.</small>
          </label>
          <label>
            Recording retention (days)
            <input name="retention" type="number" min="1" max="3650" defaultValue="30" />
            <small>Recordings are deleted after this period.</small>
          </label>
          <label>
            Call time limit (seconds)
            <input name="limit" type="number" min="30" max="3600" defaultValue="240" />
            <small>Phone calls only. The Voice demo has its own limit.</small>
          </label>
          <label>
            Phone-call voice
            <select name="voice" defaultValue="Charon">
              <option>Charon</option>
              <option>Aoede</option>
              <option>Leda</option>
              <option>Fenrir</option>
              <option>Kore</option>
              <option>Puck</option>
            </select>
            <small>Phone calls only. The Voice demo does not use this setting.</small>
          </label>
        </div>
        <div className="settings-footer">
          <span>Changes require an authenticated workspace in live mode.</span>
          <button className="primary-button">Save settings</button>
        </div>
      </form>
      <section className="panel data-policy">
        <span className="eyebrow">DATA PRACTICE</span>
        <h2>Keep health data purposeful</h2>
        <p>
          Do not upload contacts without permission. Recording starts only after explicit spoken
          consent, and urgent signals require human follow-up. Use the deletion procedure in the
          privacy guide when a citizen requests data removal.
        </p>
      </section>
    </>
  );
}
