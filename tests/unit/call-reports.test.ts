import { describe, expect, it } from 'vitest';
import { unavailableReport } from '../../supabase/functions/_shared/call-reports';

describe('honest post-call report fallback', () => {
  it('stores a recording_unavailable report with zero confidence and no invented transcript', () => {
    expect(unavailableReport('call-1', 'user-1')).toMatchObject({
      call_id: 'call-1',
      user_id: 'user-1',
      transcript: null,
      health_concerns: [],
      raw_analysis: { confidence_score: 0, data_source: 'none', status: 'recording_unavailable' },
    });
  });
});
