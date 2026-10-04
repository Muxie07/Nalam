import type {
  AdvisoryRecord,
  FacilityRecord,
  HealthCallContext,
  HealthToolRepository,
  SymptomReportRecord,
} from '../../supabase/functions/_shared/health-tools';

export class MemoryHealthRepository implements HealthToolRepository {
  advisoryRows: AdvisoryRecord[] = [];
  facilityRows: FacilityRecord[] = [];
  symptomReports: SymptomReportRecord[] = [];
  urgentFlags: Array<{ call_id: string; reason: string; user_id: string }> = [];
  urgent = false;

  async advisories(scope: AdvisoryRecord['scope'], value: string, date: string, userId: string) {
    void userId;
    return this.advisoryRows.filter(
      (row) =>
        row.scope === scope &&
        row.scope_value === value &&
        row.issued_on <= date &&
        row.valid_until >= date &&
        !row.is_sample,
    );
  }

  async facilities(scope: 'pincode' | 'ward' | 'district', value: string, userId: string) {
    void userId;
    return this.facilityRows.filter((row) => row[scope] === value && !row.is_sample);
  }

  async recordConsent(call: HealthCallContext) {
    call.consentStatus = 'given';
  }

  async saveSymptoms(_call: HealthCallContext, report: SymptomReportRecord) {
    const index = this.symptomReports.findIndex((item) => item.call_id === report.call_id);
    if (index < 0) this.symptomReports.push(report);
    else this.symptomReports[index] = report;
  }

  async raiseUrgent(call: HealthCallContext, reason: string) {
    this.urgent = true;
    if (
      !this.urgentFlags.some((flag) => flag.call_id === call.id && flag.user_id === call.userId)
    ) {
      this.urgentFlags.push({ call_id: call.id, reason, user_id: call.userId });
    }
  }
}

export function sampleOfficialAdvisory(
  scope: AdvisoryRecord['scope'],
  scopeValue: string,
  name = 'Official example',
): AdvisoryRecord {
  return {
    scope,
    scope_value: scopeValue,
    disease_name_en: name,
    disease_name_ta: 'உதாரண தகவல்',
    severity: 'watch',
    key_symptoms_ta: 'தகவல் சோதனை',
    prevention_ta: ['கைகளை கழுவுங்கள்'],
    issued_on: '2026-10-01',
    valid_until: '2026-10-31',
    source_url: 'https://health.example/advisory',
    is_sample: false,
  };
}

export function sampleFacility(
  pincode: string,
  name = 'Test PHC',
  isSample = false,
): FacilityRecord {
  return {
    name_en: name,
    name_ta: 'சோதனை PHC',
    type: 'PHC',
    address_ta: 'சோதனை முகவரி',
    district: 'Thanjavur',
    ward: 'Ward 4',
    pincode,
    phone: null,
    open_hours: '08:00-17:00',
    is_24x7: false,
    is_sample: isSample,
  };
}
