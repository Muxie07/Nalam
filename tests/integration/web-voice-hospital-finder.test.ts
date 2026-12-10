/**
 * The relay's facility search: GPS only after the browser shares it (the caller agreed in the
 * conversation and the browser asked for permission), results shown on screen, and a pending
 * GPS request never blocks the end of a session. In-memory sockets; no network.
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { StaticFacilityDirectory } from '../../supabase/functions/_shared/hospital-finder';
import { createHospitalFinder } from '../../supabase/functions/_shared/hospital-finder-setup';
import {
  handleWebVoiceSocket,
  type WebVoiceSocket,
} from '../../supabase/functions/_shared/web-voice-core';
import { MemoryWebVoiceStore } from '../../supabase/functions/_shared/web-voice-store';

type Listener = (event: { data?: unknown }) => void;

function fakeSocket() {
  const listeners: Record<string, Listener[]> = {};
  const sent: Array<Record<string, unknown>> = [];
  const socket: WebVoiceSocket = {
    readyState: 1,
    send: (data) => {
      if (typeof data === 'string') sent.push(JSON.parse(data) as Record<string, unknown>);
    },
    close: () => undefined,
    addEventListener: (type, listener) => (listeners[type] ??= []).push(listener),
  };
  const emit = (message: Record<string, unknown>) => {
    for (const listener of listeners.message ?? []) listener({ data: JSON.stringify(message) });
  };
  return { socket, sent, emit };
}

const until = async (check: () => boolean) => {
  for (let i = 0; i < 400 && !check(); i += 1) await new Promise((r) => setTimeout(r, 5));
  if (!check()) throw new Error('timed out');
};

async function startSession() {
  const browser = fakeSocket();
  const agent = fakeSocket();
  const directory = StaticFacilityDirectory.fromDataset(
    readFileSync('research/chennai-facilities/data/chennai_gov_facilities.json', 'utf8'),
  );
  const fetcher = (async () => {
    throw new Error('no network in this test');
  }) as typeof fetch;
  const session = handleWebVoiceSocket(browser.socket, {
    authenticate: async () => 'user-1',
    connectAgent: () => agent.socket,
    settings: () => ({ type: 'Settings' }),
    store: new MemoryWebVoiceStore(),
    hospitals: createHospitalFinder({ directory, fetcher }),
    activeUsers: new Set(),
    log: () => undefined,
  });
  browser.emit({ type: 'start', accessToken: 'token' });
  await until(() => agent.sent.length > 0);
  agent.emit({ type: 'SettingsApplied' });
  await until(() => browser.sent.some((m) => m.type === 'ready'));
  const callTool = (id: string, args: Record<string, unknown>) =>
    agent.emit({
      type: 'FunctionCallRequest',
      functions: [
        {
          id,
          name: 'find_nearby_government_hospitals',
          arguments: JSON.stringify(args),
          client_side: true,
        },
      ],
    });
  const answer = (id: string) =>
    agent.sent.find((m) => m.type === 'FunctionCallResponse' && m.id === id);
  return { browser, agent, session, callTool, answer };
}

describe('relay: find_nearby_government_hospitals', () => {
  it('5. asks the browser for GPS; a refusal is reported without searching', async () => {
    const { browser, callTool, answer } = await startSession();
    callTool('g1', { use_gps: true, category: 'hospital' });
    await until(() => browser.sent.some((m) => m.type === 'location_request'));
    browser.emit({ type: 'location_denied' });
    await until(() => Boolean(answer('g1')));
    expect(JSON.parse(String(answer('g1')!.content))).toMatchObject({ status: 'gps_not_shared' });
    expect(browser.sent.some((m) => m.type === 'facilities')).toBe(false);
  });

  it('uses a shared position once, and shows the results with directions links', async () => {
    const { browser, callTool, answer } = await startSession();
    callTool('g2', { use_gps: true, category: 'hospital' });
    await until(() => browser.sent.some((m) => m.type === 'location_request'));
    browser.emit({ type: 'location', lat: 13.0955, lng: 80.2193 });
    await until(() => Boolean(answer('g2')));
    const result = JSON.parse(String(answer('g2')!.content));
    expect(result).toMatchObject({ status: 'ok', origin: { precision: 'gps' } });
    const shown = browser.sent.find((m) => m.type === 'facilities') as {
      results: Array<{ directions_url: string }>;
    };
    expect(shown.results[0].directions_url).toMatch(
      /^https:\/\/www\.google\.com\/maps\/dir\/\?api=1&destination=/,
    );
    // An unsolicited position later is ignored.
    browser.emit({ type: 'location', lat: 1, lng: 1 });
  });

  it('works from a spoken locality when every map service is down (directory fallback)', async () => {
    const { callTool, answer } = await startSession();
    callTool('g3', { locality: 'Ayanavaram', category: 'any' });
    await until(() => Boolean(answer('g3')));
    expect(JSON.parse(String(answer('g3')!.content))).toMatchObject({
      status: 'ok',
      origin: { source: 'directory' },
    });
  });

  it('names no hospital after a danger sign, even when asked (user decision 2026-12-10)', async () => {
    const { agent, callTool, answer } = await startSession();
    agent.emit({
      type: 'FunctionCallRequest',
      functions: [
        {
          id: 'u1',
          name: 'flag_urgent',
          arguments: JSON.stringify({ reason: 'breathing difficulty' }),
          client_side: true,
        },
      ],
    });
    await until(() => Boolean(answer('u1')));
    callTool('g5', { locality: 'Ayanavaram', category: 'hospital' });
    await until(() => Boolean(answer('g5')));
    const reply = String(answer('g5')!.content);
    expect(JSON.parse(reply)).toMatchObject({ status: 'emergency_no_search' });
    expect(reply).not.toContain('GH');
    expect(reply).toContain('one-zero-eight');
  });

  it('ends cleanly while a GPS request is still waiting', async () => {
    const { browser, callTool, session } = await startSession();
    callTool('g4', { use_gps: true });
    await until(() => browser.sent.some((m) => m.type === 'location_request'));
    browser.emit({ type: 'end' });
    await session.done;
    expect(browser.sent.at(-1)).toMatchObject({ type: 'ended', reason: 'ended_by_user' });
  });
});
