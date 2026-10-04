import { SupabaseRest } from './database.ts';

export interface CallReport extends Record<string, unknown> {
  call_id: string;
  transcript: string | null;
  summary: string;
  sentiment: string | null;
  health_concerns: string[];
  grievances: string[];
  raw_analysis: Record<string, unknown>;
  processed_at: string;
  user_id: string;
}

export function unavailableReport(callId: string, userId: string): CallReport {
  return {
    call_id: callId,
    transcript: null,
    summary: 'No recording was available for post-call analysis.',
    sentiment: null,
    health_concerns: [],
    grievances: [],
    raw_analysis: {
      confidence_score: 0,
      data_source: 'none',
      status: 'recording_unavailable',
    },
    processed_at: new Date().toISOString(),
    user_id: userId,
  };
}

export async function saveCallReport(db: SupabaseRest, report: CallReport): Promise<void> {
  await db.upsert('call_reports', 'call_id', report);
}
