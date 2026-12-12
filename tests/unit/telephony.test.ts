import { createHmac } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import {
  buildStreamTwiML,
  demoRecordingParams,
  DEFAULT_CALLING_WINDOW,
  parseCallingWindow,
  isE164,
  isWithinCallingHours,
  isWithinTrialCallingHours,
  publicCallbackUrl,
  verifyTwilioSignature,
} from '../../supabase/functions/_shared/telephony';

describe('telephony helpers', () => {
  it('accepts only E.164 phone numbers', () => {
    expect(isE164('+919876543210')).toBe(true);
    expect(isE164('9876543210')).toBe(false);
    expect(isE164('+0123456789')).toBe(false);
  });

  it('defaults to the conservative 09:00-19:00 IST window', () => {
    expect(isWithinCallingHours(new Date('2026-10-04T03:29:00.000Z'))).toBe(false);
    expect(isWithinCallingHours(new Date('2026-10-04T03:30:00.000Z'))).toBe(true);
    expect(isWithinCallingHours(new Date('2026-10-04T13:29:00.000Z'))).toBe(true);
    expect(isWithinCallingHours(new Date('2026-10-04T13:30:00.000Z'))).toBe(false);
  });

  it('reads a configured window and falls back to the default when invalid', () => {
    const wide = parseCallingWindow('09:00', '21:00');
    expect(isWithinCallingHours(new Date('2026-10-04T15:00:00.000Z'), wide)).toBe(true);
    expect(isWithinCallingHours(new Date('2026-10-04T15:30:00.000Z'), wide)).toBe(false);
    expect(parseCallingWindow('nine', '21:00')).toEqual(DEFAULT_CALLING_WINDOW);
    expect(parseCallingWindow('20:00', '09:00')).toEqual(DEFAULT_CALLING_WINDOW);
    expect(parseCallingWindow(undefined, undefined)).toEqual(DEFAULT_CALLING_WINDOW);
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
    // The production helper now defaults to the same conservative window; 20:00 IST is closed.
    expect(isWithinCallingHours(new Date('2026-10-04T14:30:00.000Z'))).toBe(false);
  });

  it('adds the stream token as a custom parameter only when provided', () => {
    expect(buildStreamTwiML('wss://example.test/stream', 'call-1', 'sig-2')).not.toContain(
      'streamToken',
    );
    expect(buildStreamTwiML('wss://example.test/stream', 'call-1', 'sig-2', '170.abc&"')).toContain(
      '<Parameter name="streamToken" value="170.abc&amp;&quot;"/>',
    );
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

describe('publicCallbackUrl', () => {
  it('signs the configured public URL with the raw query, not the proxied request URL', async () => {
    const proxied = 'http://edge-runtime.internal:8081/call-status?callId=abc&signature=a%2Bb';
    const url = publicCallbackUrl(
      'https://proj.supabase.co/functions/v1/',
      '/call-status',
      proxied,
    );
    expect(url).toBe(
      'https://proj.supabase.co/functions/v1/call-status?callId=abc&signature=a%2Bb',
    );
    const params = new URLSearchParams({ CallSid: 'CA1', CallStatus: 'completed' });
    const payload = `${url}CallSidCA1CallStatuscompleted`;
    const signature = createHmac('sha1', 'token').update(payload).digest('base64');
    expect(await verifyTwilioSignature(url, params, 'token', signature)).toBe(true);
    expect(await verifyTwilioSignature(proxied, params, 'token', signature)).toBe(false);
  });
});

describe('demo recording', () => {
  it('records only numbers on the allow list', () => {
    const list = '+919876543210, +15550100';
    const callback = 'https://example.test/recording-callback';
    expect(demoRecordingParams('+919876543210', list, callback)).toEqual({
      Record: 'true',
      RecordingChannels: 'mono',
      RecordingStatusCallback: callback,
      RecordingStatusCallbackEvent: 'completed absent',
    });
    expect(demoRecordingParams('+919800000000', list, callback)).toEqual({});
    expect(demoRecordingParams('+919876543210', undefined, callback)).toEqual({});
    expect(demoRecordingParams('+919876543210', 'not-a-number', callback)).toEqual({});
  });
});
