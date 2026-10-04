import { SupabaseRest } from './database.ts';
import type {
  AdvisoryRecord,
  FacilityRecord,
  HealthCallContext,
  HealthToolRepository,
  SymptomReportRecord,
} from './health-tools.ts';

interface ExistingReport extends Record<string, unknown> {
  id: string;
}

export class SupabaseHealthToolRepository implements HealthToolRepository {
  constructor(private readonly db: SupabaseRest) {}

  async advisories(
    scope: AdvisoryRecord['scope'],
    value: string,
    date: string,
    userId: string,
  ): Promise<AdvisoryRecord[]> {
    return await this.db.select<AdvisoryRecord>('advisories', {
      select:
        'scope,scope_value,disease_name_en,disease_name_ta,severity,key_symptoms_ta,prevention_ta,issued_on,valid_until,source_url,is_sample',
      scope: `eq.${scope}`,
      scope_value: `eq.${value}`,
      or: `(user_id.is.null,user_id.eq.${userId})`,
      is_sample: 'eq.false',
      issued_on: `lte.${date}`,
      valid_until: `gte.${date}`,
      order: 'issued_on.desc',
    });
  }

  async facilities(
    scope: 'pincode' | 'ward' | 'district',
    value: string,
    userId: string,
  ): Promise<FacilityRecord[]> {
    return await this.db.select<FacilityRecord>('facilities', {
      select:
        'name_en,name_ta,type,address_ta,district,ward,pincode,phone,open_hours,is_24x7,is_sample',
      [scope]: `eq.${value}`,
      or: `(user_id.is.null,user_id.eq.${userId})`,
      is_sample: 'eq.false',
    });
  }

  async recordConsent(call: HealthCallContext): Promise<void> {
    await this.db.update(
      'calls',
      { id: `eq.${call.id}`, user_id: `eq.${call.userId}`, consent_status: 'eq.unknown' },
      { consent_status: 'given' },
    );
    call.consentStatus = 'given';
  }

  async saveSymptoms(call: HealthCallContext, report: SymptomReportRecord): Promise<void> {
    const rows = await this.db.select<ExistingReport>('symptom_reports', {
      id: 'not.is.null',
      call_id: `eq.${call.id}`,
      user_id: `eq.${call.userId}`,
      select: 'id',
      order: 'captured_at.desc',
      limit: '1',
    });
    const body = { ...report, captured_at: new Date().toISOString() };
    if (rows[0]) {
      await this.db.update(
        'symptom_reports',
        { id: `eq.${rows[0].id}`, user_id: `eq.${call.userId}` },
        body,
      );
    } else {
      await this.db.insert('symptom_reports', body);
    }
  }

  async raiseUrgent(call: HealthCallContext, reason: string): Promise<void> {
    await this.db.update(
      'calls',
      { id: `eq.${call.id}`, user_id: `eq.${call.userId}` },
      { urgent: true },
    );
    const existing = await this.db.select<ExistingReport>('urgent_flags', {
      call_id: `eq.${call.id}`,
      user_id: `eq.${call.userId}`,
      acknowledged_at: 'is.null',
      select: 'id',
      limit: '1',
    });
    if (!existing[0]) {
      await this.db.insert('urgent_flags', { call_id: call.id, reason, user_id: call.userId });
    }
  }
}
