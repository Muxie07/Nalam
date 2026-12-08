/**
 * Fixed rules applied to the saved symptom report, so the advice and the survey result do not
 * depend on the language model remembering what it was told.
 *
 * Every rule is a named sign, duration or combination; the number of symptoms is never used.
 * Rule IDs refer to research/medical-kb/datasets/combinations.csv. All rules are drafts
 * awaiting clinician approval (research/medical-kb/CLINICAL_VALIDATION_GAPS.md).
 */
import type { SymptomReportRecord } from './health-tools.ts';

export type SurveyLevel = 'green' | 'follow_up' | 'see_doctor_today' | 'urgent';

export interface SurveyAssessment {
  level: SurveyLevel;
  /** Why the level was chosen, in plain English for the model and the operator. */
  reasons: string[];
}

/**
 * NALAM specification: see a doctor if fever lasts "more than 2 days". Not yet sourced or
 * clinician-approved (decision C1 in the validation gaps).
 */
export const FEVER_DAYS_LIMIT = 2;

/** Danger signs on their own, whatever the model marked (combinations C06, C19). */
const DANGER_SYMPTOMS: Record<string, string> = {
  breathlessness: 'difficulty breathing',
  bleeding: 'bleeding',
};

/** Fever combined with these needs a doctor the same day (C12; programme rule, pending approval). */
const FEVER_COMPANIONS: Record<string, string> = {
  loose_stools: 'fever with loose stools',
  vomiting: 'fever with vomiting',
};

export function assessSurvey(report: SymptomReportRecord): SurveyAssessment {
  const danger = new Set<string>();
  if (report.red_flag) danger.add('danger sign reported');
  for (const person of report.affected_people)
    for (const symptom of person.symptoms)
      if (DANGER_SYMPTOMS[symptom]) danger.add(DANGER_SYMPTOMS[symptom]);
  if (danger.size) return { level: 'urgent', reasons: [...danger] };

  const reasons = new Set<string>();
  for (const person of report.affected_people) {
    const feverish = person.symptoms.includes('fever') || person.fever_days !== undefined;
    if (!feverish) continue;
    if (person.fever_days !== undefined && person.fever_days > FEVER_DAYS_LIMIT)
      reasons.add(`fever for ${person.fever_days} days`);
    for (const symptom of person.symptoms)
      if (FEVER_COMPANIONS[symptom]) reasons.add(FEVER_COMPANIONS[symptom]);
  }
  if (reasons.size) return { level: 'see_doctor_today', reasons: [...reasons] };
  const unwell = report.anyone_with_fever || report.affected_people.length > 0;
  return { level: unwell ? 'follow_up' : 'green', reasons: [] };
}
