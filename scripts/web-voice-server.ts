/**
 * Local browser voice demo server: `npm run web-voice:server`.
 * Reads server values from the environment, then from the existing local env files.
 * Storage is in memory unless WEB_VOICE_STORAGE=supabase is set explicitly.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import process from 'node:process';
import { SupabaseRest } from '../supabase/functions/_shared/database.ts';
import {
  createSupabaseAuthenticator,
  DEFAULT_LIMITS,
  OPENING_CHECK_LIMITS,
} from '../supabase/functions/_shared/web-voice-core.ts';
import { buildWebVoiceSettings } from '../supabase/functions/_shared/web-voice-settings.ts';
import {
  MemoryWebVoiceStore,
  parseAdvisories,
  SupabaseWebVoiceStore,
} from '../supabase/functions/_shared/web-voice-store.ts';
import { positiveInteger } from '../supabase/functions/_shared/env.ts';
import { buildGeminiLiveSetup } from '../supabase/functions/_shared/gemini-live-settings.ts';
import {
  StaticFacilityDirectory,
  SupabaseFacilityDirectory,
} from '../supabase/functions/_shared/hospital-finder.ts';
import { createHospitalFinder } from '../supabase/functions/_shared/hospital-finder-setup.ts';
import { GeminiTranscriptTranslator } from '../supabase/functions/_shared/transcript-translator.ts';
import { connectDeepgramAgent, connectGeminiAgent, startWebVoiceHost } from './web-voice-host.ts';

const ENV_FILES = [
  '.env',
  '.env.local',
  'services/deepgram-voice-agent/.env',
  // The existing Gemini key for the phone relay; only named variables are read from it.
  'supabase/functions/.env',
];

function value(name: string): string | undefined {
  const fromProcess = process.env[name]?.trim();
  if (fromProcess) return fromProcess;
  for (const file of ENV_FILES) {
    try {
      const line = readFileSync(resolve(process.cwd(), file), 'utf8')
        .split(/\r?\n/)
        .find((entry) => entry.startsWith(`${name}=`));
      const found = line
        ?.slice(name.length + 1)
        .trim()
        .replace(/^(["'])(.*)\1$/, '$2');
      if (found) return found;
    } catch {
      // Missing env files are fine.
    }
  }
  return undefined;
}

const supabaseUrl = value('SUPABASE_URL') ?? value('VITE_SUPABASE_URL') ?? '';
const anonKey = value('SUPABASE_ANON_KEY') ?? value('VITE_SUPABASE_ANON_KEY') ?? '';
const useDatabase = value('WEB_VOICE_STORAGE') === 'supabase';
const serviceKey = value('SUPABASE_SERVICE_ROLE_KEY') ?? '';
// Gemini Live is the active provider; Deepgram stays available as the fallback.
const provider = value('WEB_VOICE_PROVIDER') === 'deepgram' ? 'deepgram' : 'gemini';
const apiKey = value('DEEPGRAM_API_KEY');
const geminiKey = value('GEMINI_API_KEY');
// Optional official advisories for memory storage. With a database, its advisories table is used.
const advisoryFile = value('WEB_VOICE_ADVISORY_FILE');
const advisories = advisoryFile
  ? parseAdvisories(readFileSync(resolve(process.cwd(), advisoryFile), 'utf8'))
  : [];
// Department identity only when authorised in writing; verified camps only from an operator file.
const campsFile = value('WEB_VOICE_CAMPS_FILE');
const callOptions = {
  authorizedOrg: value('WEB_VOICE_AUTHORIZED_ORG'),
  campsJson: campsFile ? readFileSync(resolve(process.cwd(), campsFile), 'utf8') : undefined,
};
const store = useDatabase
  ? new SupabaseWebVoiceStore(new SupabaseRest({ url: supabaseUrl, serviceKey }))
  : new MemoryWebVoiceStore(advisories);
const maxSessionMs = positiveInteger(value('WEB_VOICE_MAX_SECONDS'), 240) * 1_000;
// Verified government facility directory: the database view, or the research dataset locally.
const facilityFile =
  value('WEB_VOICE_FACILITY_FILE') ??
  'research/chennai-facilities/data/chennai_gov_facilities.json';
const hospitals = createHospitalFinder({
  directory: useDatabase
    ? new SupabaseFacilityDirectory(new SupabaseRest({ url: supabaseUrl, serviceKey }))
    : StaticFacilityDirectory.fromDataset(
        readFileSync(resolve(process.cwd(), facilityFile), 'utf8'),
      ),
  googleMapsKey: value('GOOGLE_MAPS_API_KEY'),
  openStreetMap: value('WEB_VOICE_OPENSTREETMAP'),
});
const dashboardOrigin = value('DASHBOARD_ORIGIN');
const allowedOrigins = new Set([
  'http://localhost:5173',
  'http://127.0.0.1:5173',
  ...(dashboardOrigin ? [dashboardOrigin] : []),
]);

const host = await startWebVoiceHost({
  port: positiveInteger(value('WEB_VOICE_PORT'), 8788),
  allowedOrigins,
  dependencies: {
    authenticate: createSupabaseAuthenticator(supabaseUrl, anonKey),
    connectAgent: () =>
      provider === 'gemini'
        ? connectGeminiAgent(geminiKey, (event, fields) =>
            console.info(`[gemini] ${event}`, fields ?? ''),
          )
        : connectDeepgramAgent(apiKey),
    settings: () =>
      provider === 'gemini'
        ? buildGeminiLiveSetup(
            { model: value('WEB_VOICE_GEMINI_MODEL'), voice: value('WEB_VOICE_GEMINI_VOICE') },
            callOptions,
          )
        : buildWebVoiceSettings(
            {
              speakModel: value('WEB_VOICE_TTS_MODEL'),
              speakExpressivity: value('WEB_VOICE_EXPRESSIVITY'),
              speakSpeed: value('WEB_VOICE_SPEED'),
              thinkProvider: value('WEB_VOICE_LLM_PROVIDER'),
              thinkModel: value('WEB_VOICE_LLM_MODEL'),
            },
            callOptions,
          ),
    store,
    hospitals,
    provider,
    // Turns are stored in Tamil for the staff who review them.
    translator: geminiKey
      ? new GeminiTranscriptTranslator(geminiKey, value('WEB_VOICE_TRANSLATE_MODEL'))
      : undefined,
    activeUsers: new Set(),
    limits: { ...DEFAULT_LIMITS, ...OPENING_CHECK_LIMITS, maxSessionMs },
  },
  health: () => ({
    ready: Boolean((provider === 'gemini' ? geminiKey : apiKey) && supabaseUrl && anonKey),
    provider,
    geminiKey: Boolean(geminiKey),
    deepgramKey: Boolean(apiKey),
    signInConfigured: Boolean(supabaseUrl && anonKey),
    storage: store.persistent ? 'database' : 'memory',
    facilityGeocoders: hospitals.geocoders,
    // External map API calls since start, for cost and quota monitoring.
    mapApiCalls: hospitals.usage.counts,
  }),
});

console.info(`Area advisories: ${useDatabase ? 'from the database' : advisories.length}`);
console.info(`NALAM web voice server on http://127.0.0.1:${host.port} (path /web-voice)`);
console.info(
  `Voice provider: ${provider} | Gemini key: ${geminiKey ? 'found' : 'MISSING'} | Deepgram key: ${apiKey ? 'found' : 'MISSING'} | sign-in check: ${
    supabaseUrl && anonKey ? 'configured' : 'MISSING'
  } | storage: ${store.persistent ? 'database' : 'memory (nothing is saved)'}`,
);

process.once('SIGINT', () => void host.close().then(() => process.exit(0)));
