export type AdvisoryScope = 'pincode' | 'ward' | 'district' | 'state';
export type Severity = 'info' | 'watch' | 'alert';

export interface Advisory {
  scope: AdvisoryScope;
  scopeValue: string;
  nameEn: string;
  nameTa: string;
  severity: Severity;
  symptomsTa: string;
  preventionTa: string[];
  issuedOn: string;
  validUntil: string;
  source: string;
  isSample: boolean;
}

export interface Facility {
  nameEn: string;
  nameTa: string;
  type: 'PHC' | 'CHC' | 'GH' | 'private';
  addressTa: string;
  district: string;
  ward?: string;
  pincode?: string;
  phone?: string;
  openHours?: string;
  is24x7: boolean;
  lat?: number;
  lng?: number;
  isSample: boolean;
}

export interface CallForCluster {
  callId: string;
  district: string;
  ward?: string;
  reachedAt: string;
  symptomReport?: { anyoneWithFever: boolean };
}

export interface ClusterSignal {
  district: string;
  ward?: string;
  windowStart: string;
  windowEnd: string;
  feverReports: number;
  totalReached: number;
  rate: number;
  status: 'open';
  label: 'Signal for human review';
}

export interface ContactCsvRow {
  name: string;
  phone: string;
  pincode?: string;
  ward?: string;
  district?: string;
  preferredLanguage: 'ta' | 'en';
  consentToCall: boolean;
}
