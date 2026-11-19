import { createHmac } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import {
  buildStreamTwiML,
  isE164,
  isWithinCallingHours,
  isWithinTrialCallingHours,
  verifyTwilioSignature,
} from '../../supabase/functions/_shared/telephony';

describe('telephony helpers', () => {
  it('accepts only E.164 phone numbers', () => {
    expect(isE164('+919876543210')).toBe(true);
    expect(isE164('9876543210')).toBe(false);
    expect(isE164('+0123456789')).toBe(false);
  });

  it('uses the configured India calling window', () => {
    expect(isWithinCallingHours(new Date('2026-10-04T03:30:00.000Z'))).toBe(true);
    expect(isWithinCallingHours(new Date('2026-10-04T14:00:00.000Z'))).toBe(true);
    expect(isWithinCallingHours(new Date('2026-10-04T17:29:00.000Z'))).toBe(true);
    expect(isWithinCallingHours(new Date('2026-10-04T17:30:00.000Z'))).toBe(false);
  });

  it('enforces the Trial-only 09:00–19:00 IST window across UTC date boundaries', () => {
    expect(isWithinTrialCallingHours(new Date('2026-10-04T03:29:00.000Z'))).toBe(false);
    expect(isWithinTrialCallingHours(new Date('2026-10-04T03:30:00.000Z'))).toBe(true);
    expect(isWithinTrialCallingHours(new Date('2026-10-04T13:29:00.000Z'))).toBe(true);
    expect(isWithinTrialCallingHours(new Date('2026-10-04T13:30:00.000Z'))).toBe(false);
    expect(isWithinTrialCallingHours(new Date('2025-12-31T18:30:00.000Z'))).toBe(false);
    expect(isWithinTrialCallingHours(new Date('2026-01-01T18:29:00.000Z'))).toBe(false);
    expect(isWithinTrialCallingHours(new Date('2026-01-01T18:30:00.000Z'))).toBe(false);
    expect(isWithinTrialCallingHours(new Date('2026-01-01T03:30:00.000Z'))).toBe(true);
    // The pre-existing production helper keeps its existing 09:00–23:00 policy.
    expect(isWithinCallingHours(new Date('2026-10-04T14:30:00.000Z'))).toBe(true);
  });

  it('places identifiers in Twilio custom parameters and escapes XML', () => {
    expect(buildStreamTwiML('wss://example.test/stream', 'call&1', 'sig"2')).toContain(
      'value="call&amp;1"',
    );
    expect(buildStreamTwiML('wss://example.test/stream', 'call-1', 'sig-2')).not.toContain('?');
  });

  it('checks Twilio HMAC signatures over the exact URL and sorted form fields', async () => {
    const url = 'https://example.test/recording-callback';
    const params = new URLSearchParams({ RecordingStatus: 'completed', CallSid: 'CA123' });
    const canonical = `${url}CallSidCA123RecordingStatuscompleted`;
    const signature = createHmac('sha1', 'test-token').update(canonical).digest('base64');
    expect(await verifyTwilioSignature(url, params, 'test-token', signature)).toBe(true);
    expect(await verifyTwilioSignature(url, params, 'wrong-token', signature)).toBe(false);
  });
});
