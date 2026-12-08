/**
 * Loads one outbound call and stores what the conversation produces in the operator's tables:
 * `calls`, `symptom_reports` and `urgent_flags` (the existing health tools) and the Tamil
 * transcript in `call_reports`. No audio is recorded on this path.
 */
import type { SupabaseRest } from './database.ts';
import { saveCallReport } from './call-reports.ts';
import type { HealthToolRepository, SymptomReportRecord } from './health-tools.ts';
import { SupabaseHealthToolRepository } from './health-repository.ts';
import type { WebVoiceStore, WebVoiceSummary, WebVoiceTurn } from './web-voice-store.ts';

export interface PhoneCall {
  id: string;
  userId: string;
  recipientName?: string;
  voice?: string;
  maxSessionMs?: number;
}

interface CallRow extends Record<string, unknown> {
  id: string;
  user_id: string;
  status: string;
  call_sid: string | null;
  contact_id: string | null;
  contact_name: string | null;
  voice_used: string | null;
  consent_status: string;
}

/** Only a call NALAM started, still waiting for its conversation, can be streamed. */
export async function loadPhoneCall(
  db: SupabaseRest,
  callId: string,
  callSid: string,
): Promise<PhoneCall> {
  const call = await db.selectOne<CallRow>('calls', {
    id: `eq.${callId}`,
    select: 'id,user_id,status,call_sid,contact_id,contact_name,voice_used,consent_status',
  });
  if (!call || call.status !== 'active' || call.consent_status !== 'unknown')
    throw new Error('No live call is waiting for this stream.');
  if (call.call_sid && call.call_sid !== callSid) throw new Error('Call id mismatch.');
  // Read together: the person is already on the line.
  const [contact, settings] = await Promise.all([
    call.contact_id
      ? db.selectOne<{ name: string }>('contacts', {
          id: `eq.${call.contact_id}`,
          user_id: `eq.${call.user_id}`,
          select: 'name',
        })
      : null,
    db.selectOne<{ call_time_limit_seconds: number }>('settings', {
      user_id: `eq.${call.user_id}`,
      select: 'call_time_limit_seconds',
    }),
  ]);
  await db.update('calls', { id: `eq.${call.id}`, status: 'eq.active' }, { call_sid: callSid });
  const seconds = settings?.call_time_limit_seconds;
  return {
    id: call.id,
    userId: call.user_id,
    recipientName: contact?.name ?? call.contact_name ?? undefined,
    voice: call.voice_used ?? undefined,
    maxSessionMs: Number.isSafeInteger(seconds) ? (seconds as number) * 1_000 : undefined,
  };
}

const AGENT_OUTCOMES: Record<string, string> = {
  agent_completed: 'completed',
  agent_declined: 'declined',
  agent_abusive: 'abusive',
  agent_urgent_handed_off: 'urgent_handed_off',
  agent_time_limit: 'time_limit',
  time_limit: 'time_limit',
};
/** The caller put the phone down: the call happened, with no outcome claimed. */
const HUNG_UP = new Set(['ended_by_user', 'browser_disconnected']);

export function callOutcome(endReason: string): { status: string; outcome: string | null } {
  if (endReason in AGENT_OUTCOMES)
    return { status: 'completed', outcome: AGENT_OUTCOMES[endReason] };
  if (HUNG_UP.has(endReason)) return { status: 'completed', outcome: null };
  // Nobody answered "Hello?" or the two checks that followed.
  if (endReason === 'no_answer') return { status: 'no_answer', outcome: null };
  return { status: 'failed', outcome: null };
}

const SPEAKER = { assistant: 'உதவியாளர்', user: 'அழைப்பாளர்' } as const;

export class PhoneCallStore implements WebVoiceStore {
  readonly persistent = true;
  readonly health: HealthToolRepository;
  private readonly turns: WebVoiceTurn[] = [];
  private symptoms: SymptomReportRecord | undefined;

  constructor(
    private readonly db: SupabaseRest,
    private readonly call: PhoneCall,
  ) {
    const repository = new SupabaseHealthToolRepository(db);
    this.health = {
      advisories: (...args) => repository.advisories(...args),
      facilities: (...args) => repository.facilities(...args),
      recordConsent: (owner) => repository.recordConsent(owner),
      raiseUrgent: (owner, reason) => repository.raiseUrgent(owner, reason),
      saveSymptoms: async (owner, report) => {
        await repository.saveSymptoms(owner, report);
        this.symptoms = report;
      },
    };
  }

  /** The session is the existing call row. */
  createSession(): Promise<string> {
    return Promise.resolve(this.call.id);
  }

  addTurn(_sessionId: string, _userId: string, turn: WebVoiceTurn): Promise<void> {
    this.turns.push(turn);
    return Promise.resolve();
  }

  async finishSession(_sessionId: string, _userId: string, summary: WebVoiceSummary) {
    // The transcript first: once the call row is final, process-call may look for it.
    if (summary.consentStatus === 'given' && this.turns.length) await this.saveTranscript();
    const { status, outcome } = callOutcome(summary.endReason);
    await this.db.update(
      'calls',
      { id: `eq.${this.call.id}`, user_id: `eq.${this.call.userId}` },
      {
        status,
        outcome,
        ended_at: new Date().toISOString(),
        ...(summary.consentStatus === 'declined' ? { consent_status: 'declined' } : {}),
        ...(outcome === 'urgent_handed_off' ? { urgent: true } : {}),
      },
    );
  }

  private async saveTranscript() {
    const untranslated = this.turns.filter((turn) => turn.translation === 'failed').length;
    const concerns = [
      ...new Set((this.symptoms?.affected_people ?? []).flatMap((person) => person.symptoms)),
    ];
    await saveCallReport(this.db, {
      call_id: this.call.id,
      user_id: this.call.userId,
      transcript: this.turns.map((turn) => `${SPEAKER[turn.role]}: ${turn.content}`).join('\n'),
      summary: `Transcript of the live call, in Tamil. No audio was recorded and no separate analysis was run.${
        untranslated
          ? ` ${untranslated} line(s) could not be translated and are shown as spoken.`
          : ''
      }`,
      sentiment: null,
      // Only what the caller reported and the health record saved.
      health_concerns: concerns,
      grievances: [],
      raw_analysis: {
        confidence_score: 0,
        data_source: 'live_transcript',
        status: 'live_transcript',
        // The words actually spoken, kept as evidence beside the Tamil text.
        lines: this.turns.map((turn) => ({
          role: turn.role,
          language: turn.language,
          translation: turn.translation,
          original: turn.original ?? turn.content,
        })),
      },
      processed_at: new Date().toISOString(),
    });
  }
}
