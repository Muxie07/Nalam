/**
 * Storage for browser voice demo sessions. Deliberately separate from `calls`, so demo
 * sessions never reach call statistics, the urgent queue or outbreak signals.
 */
import type { SupabaseRest } from './database.ts';
import { SupabaseHealthToolRepository } from './health-repository.ts';
import type {
  AdvisoryRecord,
  HealthCallContext,
  HealthToolRepository,
  SymptomReportRecord,
} from './health-tools.ts';

export interface WebVoiceTurn {
  role: 'user' | 'assistant';
  /** Stored in Tamil for the health staff who review it (translated when spoken in another language). */
  content: string;
  /** What was actually said, kept as evidence when `content` is a translation. */
  original?: string;
  /** ISO 639-1 code of what was said, e.g. "ta", "hi", "te". */
  language?: string;
  translation?: 'not_needed' | 'translated' | 'failed';
}

export interface WebVoiceSummary {
  endReason: string;
  consentStatus: HealthCallContext['consentStatus'];
}

export interface WebVoiceStore {
  /** False when nothing survives the server process (local runs without a database). */
  readonly persistent: boolean;
  createSession(userId: string): Promise<string>;
  addTurn(sessionId: string, userId: string, turn: WebVoiceTurn): Promise<void>;
  finishSession(sessionId: string, userId: string, summary: WebVoiceSummary): Promise<void>;
  /** The existing health tools run against this repository unchanged. */
  readonly health: HealthToolRepository;
}

export interface MemorySession {
  userId: string;
  turns: WebVoiceTurn[];
  consentStatus: HealthCallContext['consentStatus'];
  urgentReason?: string;
  symptomReport?: SymptomReportRecord;
  endReason?: string;
}

const ADVISORY_TEXT_FIELDS = [
  'scope_value',
  'disease_name_en',
  'disease_name_ta',
  'key_symptoms_ta',
  'issued_on',
  'valid_until',
  'source_url',
] as const;

/** Reads an operator-provided advisory list. A bad entry is an error, never silently dropped. */
export function parseAdvisories(json: string): AdvisoryRecord[] {
  const rows: unknown = JSON.parse(json);
  if (!Array.isArray(rows)) throw new Error('The advisory file must contain a JSON list.');
  return rows.map((entry, index) => {
    const row = (entry ?? {}) as Record<string, unknown>;
    const missing: string[] = ADVISORY_TEXT_FIELDS.filter(
      (field) => typeof row[field] !== 'string' || !row[field],
    );
    if (!['pincode', 'ward', 'district', 'state'].includes(String(row.scope)))
      missing.push('scope');
    if (!['info', 'watch', 'alert'].includes(String(row.severity))) missing.push('severity');
    if (!Array.isArray(row.prevention_ta)) missing.push('prevention_ta');
    if (missing.length)
      throw new Error(`Advisory ${index + 1} is missing or invalid: ${missing.join(', ')}`);
    return { ...row, is_sample: row.is_sample === true } as AdvisoryRecord;
  });
}

export class MemoryWebVoiceStore implements WebVoiceStore {
  readonly persistent = false;
  readonly sessions = new Map<string, MemorySession>();

  /** `advisories` are operator-provided (see parseAdvisories); by default there are none. */
  constructor(private readonly advisories: AdvisoryRecord[] = []) {}

  readonly health: HealthToolRepository = {
    advisories: async (scope, value, date) =>
      this.advisories.filter(
        (row) =>
          row.scope === scope &&
          row.scope_value === value &&
          row.issued_on <= date &&
          row.valid_until >= date,
      ),
    // No facility data is available without a database.
    facilities: async () => [],
    recordConsent: async (call) => {
      this.require(call.id).consentStatus = 'given';
      call.consentStatus = 'given';
    },
    saveSymptoms: async (call, report) => {
      this.require(call.id).symptomReport = report;
    },
    raiseUrgent: async (call, reason) => {
      this.require(call.id).urgentReason = reason;
    },
  };

  async createSession(userId: string): Promise<string> {
    const id = crypto.randomUUID();
    this.sessions.set(id, { userId, turns: [], consentStatus: 'unknown' });
    return id;
  }

  async addTurn(sessionId: string, _userId: string, turn: WebVoiceTurn): Promise<void> {
    this.require(sessionId).turns.push(turn);
  }

  async finishSession(sessionId: string, _userId: string, summary: WebVoiceSummary): Promise<void> {
    const session = this.require(sessionId);
    session.endReason = summary.endReason;
    session.consentStatus = summary.consentStatus;
  }

  private require(sessionId: string): MemorySession {
    const session = this.sessions.get(sessionId);
    if (!session) throw new Error('Unknown web voice session.');
    return session;
  }
}

export class SupabaseWebVoiceStore implements WebVoiceStore {
  readonly persistent = true;
  readonly health: HealthToolRepository;

  constructor(private readonly db: SupabaseRest) {
    const reference = new SupabaseHealthToolRepository(db);
    const own = (call: HealthCallContext) => ({
      id: `eq.${call.id}`,
      user_id: `eq.${call.userId}`,
    });
    this.health = {
      // Read-only reference data, same queries as the phone path.
      advisories: (...args) => reference.advisories(...args),
      facilities: (...args) => reference.facilities(...args),
      recordConsent: async (call) => {
        await db.update('web_voice_sessions', own(call), { consent_status: 'given' });
        call.consentStatus = 'given';
      },
      saveSymptoms: async (call, report) => {
        const body: Record<string, unknown> = { ...report };
        delete body.call_id;
        delete body.user_id;
        await db.update('web_voice_sessions', own(call), { symptom_report: body });
      },
      raiseUrgent: async (call, reason) => {
        await db.update('web_voice_sessions', own(call), { urgent: true, urgent_reason: reason });
      },
    };
  }

  async createSession(userId: string): Promise<string> {
    const id = crypto.randomUUID();
    await this.db.insert('web_voice_sessions', { id, user_id: userId });
    return id;
  }

  async addTurn(sessionId: string, userId: string, turn: WebVoiceTurn): Promise<void> {
    await this.db.insert('web_voice_turns', {
      session_id: sessionId,
      user_id: userId,
      role: turn.role,
      content: turn.content.slice(0, 4_000),
      original_content: turn.original?.slice(0, 4_000) ?? null,
      source_language: turn.language ?? null,
      translation_status: turn.translation ?? null,
    });
  }

  async finishSession(sessionId: string, userId: string, summary: WebVoiceSummary): Promise<void> {
    await this.db.update(
      'web_voice_sessions',
      { id: `eq.${sessionId}`, user_id: `eq.${userId}` },
      {
        end_reason: summary.endReason,
        consent_status: summary.consentStatus,
        ended_at: new Date().toISOString(),
      },
    );
  }
}
