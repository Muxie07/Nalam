import { describe, expect, it } from 'vitest';
import { SupabaseRest } from '../../supabase/functions/_shared/database';
import {
  applyProviderStatus,
  terminalStatusFor,
} from '../../supabase/functions/_shared/call-state';

describe('provider status mapping', () => {
  it('maps Twilio terminal statuses and ignores progress events', () => {
    expect(terminalStatusFor('completed')).toBe('completed');
    expect(terminalStatusFor('failed')).toBe('failed');
    for (const status of ['no-answer', 'busy', 'canceled'])
      expect(terminalStatusFor(status)).toBe('no_answer');
    for (const status of ['initiated', 'ringing', 'in-progress', 'queued', ''])
      expect(terminalStatusFor(status)).toBeNull();
  });
});

describe('applyProviderStatus', () => {
  function recorder() {
    const requests: Array<{ url: string; method?: string; body?: string }> = [];
    const fetcher = (async (url: string, init?: RequestInit) => {
      requests.push({ url: String(url), method: init?.method, body: String(init?.body ?? '') });
      return new Response(null, { status: 204 });
    }) as typeof fetch;
    return {
      requests,
      db: new SupabaseRest({ url: 'http://db.test', serviceKey: 'key' }, fetcher),
    };
  }

  it('only updates calls that are still active, so a relay failure is never overwritten', async () => {
    const { db, requests } = recorder();
    await applyProviderStatus(db, 'call-1', 'completed', '2026-11-21T10:00:00.000Z');
    expect(requests).toHaveLength(1);
    expect(requests[0].method).toBe('PATCH');
    const query = new URL(requests[0].url).searchParams;
    expect(query.get('id')).toBe('eq.call-1');
    expect(query.get('status')).toBe('eq.active');
    expect(JSON.parse(requests[0].body ?? '{}')).toEqual({
      status: 'completed',
      ended_at: '2026-11-21T10:00:00.000Z',
    });
  });

  it('does not touch the database for non-terminal statuses', async () => {
    const { db, requests } = recorder();
    expect(await applyProviderStatus(db, 'call-1', 'ringing', 'x')).toBeNull();
    expect(requests).toHaveLength(0);
  });
});
