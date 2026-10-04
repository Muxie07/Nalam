import { createHmac } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import {
  buildStreamTwiML,
  isE164,
  isWithinCallingHours,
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
    expect(isWithinCallingHours(new Date('2026-10-04T14:00:00.000Z'))).toBe(false);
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
