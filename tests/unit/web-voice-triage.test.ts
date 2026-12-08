import { describe, expect, it } from 'vitest';
import type { SymptomReportRecord } from '../../supabase/functions/_shared/health-tools';
import { assessSurvey } from '../../supabase/functions/_shared/web-voice-triage';

type Person = SymptomReportRecord['affected_people'][number];

const report = (
  people: Person[],
  extra: Partial<SymptomReportRecord> = {},
): SymptomReportRecord => ({
  call_id: 'c',
  user_id: 'u',
  household_size: 4,
  area: null,
  pincode: null,
  members: [],
  anyone_with_fever: people.some((person) => person.symptoms.includes('fever')),
  affected_people: people,
  travel_history: null,
  stagnant_water_nearby: null,
  water_supply_concern: null,
  red_flag: false,
  ...extra,
});

describe('survey triage', () => {
  it('is green when nobody is unwell', () => {
    expect(assessSurvey(report([]))).toEqual({ level: 'green', reasons: [] });
  });

  it('sends fever of more than two days to a doctor today, naming the duration', () => {
    expect(assessSurvey(report([{ fever_days: 3, symptoms: ['fever'] }]))).toEqual({
      level: 'see_doctor_today',
      reasons: ['fever for 3 days'],
    });
  });

  it('does not escalate fever of exactly two days on duration alone', () => {
    expect(assessSurvey(report([{ fever_days: 2, symptoms: ['fever'] }])).level).toBe('follow_up');
  });

  // The number of symptoms is not a rule: only named signs and combinations are.
  it('does not escalate because of how many mild symptoms there are', () => {
    const many: Person = { fever_days: 1, symptoms: ['fever', 'headache', 'joint_pain', 'rash'] };
    expect(assessSurvey(report([many]))).toEqual({ level: 'follow_up', reasons: [] });
  });

  it.each([
    ['loose_stools', 'fever with loose stools'],
    ['vomiting', 'fever with vomiting'],
  ])('sends fever with %s to a doctor today', (symptom, reason) => {
    expect(assessSurvey(report([{ fever_days: 1, symptoms: ['fever', symptom] }]))).toEqual({
      level: 'see_doctor_today',
      reasons: [reason],
    });
  });

  it.each([
    ['breathlessness', 'difficulty breathing'],
    ['bleeding', 'bleeding'],
  ])('treats %s alone as urgent, even without fever or a red flag', (symptom, reason) => {
    expect(assessSurvey(report([{ symptoms: [symptom] }]))).toEqual({
      level: 'urgent',
      reasons: [reason],
    });
  });

  it('honours the red flag set by the model', () => {
    expect(assessSurvey(report([{ symptoms: ['fever'] }], { red_flag: true })).level).toBe(
      'urgent',
    );
  });

  it('uses the highest level across household members', () => {
    const result = assessSurvey(
      report([
        { fever_days: 1, symptoms: ['fever'] },
        { fever_days: 4, symptoms: ['fever'] },
      ]),
    );
    expect(result).toEqual({ level: 'see_doctor_today', reasons: ['fever for 4 days'] });
  });

  it('marks a non-fever health problem for follow-up', () => {
    expect(assessSurvey(report([{ symptoms: ['cough'] }])).level).toBe('follow_up');
  });
});
