/** Both call-placing functions must refuse to act unless phone calling is explicitly enabled. */
import { afterEach, describe, expect, it, vi } from 'vitest';

async function loadHandler(name: string, telephonyEnabled: string | undefined) {
  vi.resetModules();
  // Everything else is configured for live calling, so only the gate can stop the request.
  const envs: Record<string, string | undefined> = {
    SUPABASE_URL: 'https://project.supabase.co',
    SUPABASE_SERVICE_ROLE_KEY: 'local-service-role-secret',
    TWILIO_ACCOUNT_SID: `AC${'b'.repeat(32)}`,
    TWILIO_AUTH_TOKEN: 'test-token',
    TWILIO_PHONE_NUMBER: '+919876543210',
    TRIAL_TWILIO_ACCOUNT_SID: `AC${'c'.repeat(32)}`,
    TRIAL_TWILIO_AUTH_TOKEN: 'test-trial-token',
    TRIAL_TWILIO_PHONE_NUMBER: '+919876543211',
    PUBLIC_BASE_URL: 'https://project.supabase.co/functions/v1',
    DEEPGRAM_STREAM_URL: 'wss://voice.example.test/stream',
    STREAM_SIGNING_SECRET: 'local-signing-secret',
    MOCK_MODE: 'false',
    TELEPHONY_ENABLED: telephonyEnabled,
  };
  let route: ((request: Request) => Response | Promise<Response>) | undefined;
  const fetchMock = vi.fn(async () => {
    throw new Error('No network request is allowed.');
  });
  vi.stubGlobal('fetch', fetchMock);
  (globalThis as typeof globalThis & { Deno?: unknown }).Deno = {
    env: { get: (key: string) => envs[key] },
    serve: (handler: typeof route) => {
      route = handler;
    },
  };
  await import(`../../supabase/functions/${name}/index.ts`);
  if (!route) throw new Error(`${name} did not register a handler.`);
  const invoke = async () =>
    await route!(
      new Request(`https://project.supabase.co/functions/v1/${name}`, {
        method: 'POST',
        headers: { authorization: 'Bearer user-session-token' },
        body: JSON.stringify({
          contact_id: '75b6ac8e-64ec-4a60-a56b-d34a87dd0504',
          contact_ids: ['75b6ac8e-64ec-4a60-a56b-d34a87dd0504'],
        }),
      }),
    );
  return { invoke, fetchMock };
}

afterEach(() => {
  vi.unstubAllGlobals();
  delete (globalThis as typeof globalThis & { Deno?: unknown }).Deno;
});

describe.each(['outbound-call', 'trial-outbound'])('%s while phone calling is inactive', (name) => {
  it.each([undefined, '', 'false', 'TRUE', '1'])(
    'refuses when TELEPHONY_ENABLED is %j, before any database or provider request',
    async (value) => {
      const handler = await loadHandler(name, value);
      const response = await handler.invoke();
      expect(response.status).toBe(403);
      expect(await response.json()).toEqual({ error: 'telephony_disabled' });
      expect(handler.fetchMock).not.toHaveBeenCalled();
    },
  );
});
