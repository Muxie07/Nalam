import { describe, expect, it } from 'vitest';
import { SupabaseRest } from '../../supabase/functions/_shared/database';
import { buildSystemInstruction } from '../../supabase/functions/_shared/prompt';
import { createSupabaseAuthenticator } from '../../supabase/functions/_shared/web-voice-core';
import {
  buildAgentFunctions,
  buildWebVoiceInstruction,
  buildWebVoiceSettings,
  EMERGENCY_NUMBER_WORDS,
} from '../../supabase/functions/_shared/web-voice-settings';
import { SupabaseWebVoiceStore } from '../../supabase/functions/_shared/web-voice-store';

describe('browser voice settings', () => {
  const instruction = buildWebVoiceInstruction();

  it('keeps the NALAM safety rules and adapts only the phone-specific parts', () => {
    for (const rule of ['ஆபத்துக் குறி', 'நோயைக் கண்டறியாதீர்கள்', 'flag_urgent'])
      expect(instruction).toContain(rule);
    expect(instruction).toContain('உலாவி சோதனை விதிகள்');
    expect(instruction).toContain('DANGER SIGNS COME FIRST');
    // Saving is asked for in one short line after the area; nothing is saved before a yes.
    expect(instruction).toContain('நீங்க சொல்றத note பண்ணிக்கலாமா?');
    expect(instruction).toContain('consent_only=true');
    expect(instruction).not.toContain('text-ஆ மட்டும் save ஆகும்');
    expect(instruction).not.toContain('இந்த உரையாடல் பதிவு செய்யப்படலாம்');
    expect(instruction).not.toContain('[CITIZEN_NAME]');
    expect(instruction.length).toBeLessThan(25_000);
  });

  it('spells emergency numbers as words without changing the phone instructions', () => {
    expect(instruction).not.toMatch(/108|104/);
    expect(instruction).toContain(EMERGENCY_NUMBER_WORDS['108']);
    expect(instruction).toContain(EMERGENCY_NUMBER_WORDS['104']);
    expect(buildSystemInstruction({})).toContain('108');
  });

  it('exposes the NALAM tools as JSON Schema, with the facility finder in place of find_facility', () => {
    const functions = buildAgentFunctions();
    expect(functions.map((item) => item.name)).toEqual([
      'end_call',
      'get_advisory',
      'log_symptoms',
      'flag_urgent',
      'check_area',
      'note_household',
      'find_nearby_government_hospitals',
    ]);
    const json = JSON.stringify(functions);
    expect(json).not.toMatch(/"type":"(OBJECT|STRING|BOOLEAN|INTEGER|ARRAY)"/);
    expect(json).not.toContain('behavior');
    expect(json).not.toContain('endpoint');
  });

  it('configures Tamil listening and speech with browser audio formats', () => {
    const settings = buildWebVoiceSettings({ speakModel: undefined });
    expect(settings.audio.input).toEqual({ encoding: 'linear16', sample_rate: 16_000 });
    expect(settings.audio.output.sample_rate).toBe(24_000);
    expect(settings.agent.listen.provider).toMatchObject({ model: 'nova-3', language: 'ta' });
  });

  // Hosts pass optional environment values straight through. An unset value once removed the
  // model from the message and Deepgram rejected it with UNPARSABLE_CLIENT_MESSAGE.
  it.each([undefined, ''])('keeps every default when overrides are %j', (unset) => {
    const settings = buildWebVoiceSettings({ speakModel: unset, thinkModel: unset });
    expect(JSON.parse(JSON.stringify(settings))).toEqual(
      JSON.parse(JSON.stringify(buildWebVoiceSettings())),
    );
    expect(settings.agent.think.provider.model).toBe('gpt-4.1');
    expect(settings.agent.speak.provider.model).toBe('flux-kavya-ta');
  });

  it('applies an override that is set', () => {
    const settings = buildWebVoiceSettings({ speakModel: 'flux-gokul-ta' });
    expect(settings.agent.speak.provider.model).toBe('flux-gokul-ta');
    expect(settings.agent.think.provider.model).toBe('gpt-4.1');
  });

  it('keeps the default voice when no override is configured', () => {
    expect(buildWebVoiceSettings().agent.speak.provider).toEqual({
      type: 'deepgram',
      version: 'v2',
      model: 'flux-kavya-ta',
      expressivity: 0,
      speed: 1.15,
    });
  });

  it("rejects an expressivity outside Deepgram's range", () => {
    expect(() => buildWebVoiceSettings({ speakExpressivity: '3' })).toThrow('-2 to 2');
  });

  it.each(['1.6', '0.4', '1.12', 'fast'])('rejects speed %s outside Deepgram rules', (rate) => {
    expect(() => buildWebVoiceSettings({ speakSpeed: rate })).toThrow('0.5 to 1.5');
  });

  it('accepts a speed override in steps of 0.05', () => {
    expect(buildWebVoiceSettings({ speakSpeed: '1.1' }).agent.speak.provider.speed).toBe(1.1);
  });

  it('greets briefly in Tanglish, names நலம் in Tamil and discloses that it is an AI', () => {
    const settings = buildWebVoiceSettings();
    expect(settings.agent.greeting).toBe('Hello?');
    expect(settings.agent.think.prompt).toContain(
      'This turn ALWAYS begins with exactly "வணக்கம்! நான் நலம் health awareness team-ல இருந்து பேசுற AI assistant."',
    );
  });

  it('ignores noise and answers an interruption instead of restarting', () => {
    expect(instruction).toContain('Never restart or finish the sentence you were saying');
    expect(instruction).toContain('சாரி, சரியா கேக்கல');
  });

  it('gives the verified dengue reason, then asks the area before any health question', () => {
    expect(instruction).toContain('அறுநூத்தி பதினாலு பேருக்கு dengue');
    expect(instruction).toContain('Never call the cases rising now');
    expect(instruction).not.toContain('போன வருஷம் Tamil Nadu-லயே அதிகமா malaria');
    const reason = instruction.indexOf('நீங்க எந்த area-ல இருந்து பேசுறீங்க?');
    expect(reason).toBeGreaterThan(-1);
    expect(reason).toBeLessThan(instruction.indexOf('உங்க வீட்ல யாருக்காவது இப்போ fever'));
  });

  it('saves the exact number of fever days said, never capped', () => {
    expect(instruction).toContain('"நாலு நாளா" is 4');
    expect(instruction).not.toContain('fever_days=3');
  });

  it('asks dengue symptoms in one question and closes without scolding', () => {
    expect(instruction).toContain('கண்ணுக்குப் பின்னாடி வலி, rash, வாந்தி, இல்ல bleeding');
    expect(instruction).toContain('பயப்பட ஒன்னும் இல்ல');
    // A live call said "I can't give medical advice" after the symptom question (2026-12-13).
    expect(instruction).toContain('NEVER SAY A DISCLAIMER');
    // No "can we talk for two minutes?": the call goes straight into why it called.
    expect(instruction).not.toContain('நிமிஷம் பேசலாமா');
    expect(instruction).not.toContain('ஏங்க இன்னும் hospital போகாம இருக்கீங்க?');
    // A danger sign ends with its own urgent closing, never the calm one.
    const closing = 'ரொம்ப நன்றிங்க, family health-அ பாத்துக்கோங்க. வணக்கம்!';
    expect(instruction).toContain(`சீக்கிரம் கூட்டிட்டுப் போங்க. ${closing}`);
    expect(instruction).toContain('Only when NO danger sign was mentioned');
    // Every ending uses the same closing line; the old ones are gone.
    expect(instruction).toContain(`ends with exactly "${closing}"`);
    expect(instruction).not.toContain('ரொம்ப நன்றிங்க, take care');
    // No fever: two tips and the closing in one turn.
    expect(instruction).toContain(
      'say exactly "சூப்பர், நல்லது! வீட்ல தண்ணி தேங்க விடாதீங்க. Tank, பாத்திரம் எல்லாம் மூடி வைங்க. இந்த கொசு பகல்ல தான் கடிக்கும். ரொம்ப நன்றிங்க, family health-அ பாத்துக்கோங்க. வணக்கம்!" and call end_call',
    );
    expect(instruction).not.toContain('neighbours');
    // Note question, then health; no pincode and no household questions.
    const order = ['நீங்க சொல்றத note பண்ணிக்கலாமா?', 'உங்க வீட்ல யாருக்காவது இப்போ fever'];
    expect(instruction).toContain('Never ask how many people live there');
    expect(instruction).toContain('Never ask for a pincode');
    expect(instruction).not.toContain('pincode என்ன');
    const positions = order.map((text) => instruction.indexOf(text));
    expect(positions.every((position) => position > -1)).toBe(true);
    expect([...positions].sort((a, b) => a - b)).toEqual(positions);
  });

  it('claims no government identity unless one is configured as authorised', () => {
    const plain = buildWebVoiceSettings();
    expect(plain.agent.think.prompt).not.toMatch(/say exactly "[^"]*(Corporation|மாநகராட்சி)/);
    expect(plain.agent.think.prompt).toContain('NOT authorised to say you represent');
    const org = 'Greater Chennai Corporation Public Health Department';
    const authorised = buildWebVoiceSettings({}, { authorizedOrg: org });
    expect(authorised.agent.think.prompt).toContain(`${org} (authorised)`);
    const gcc = buildWebVoiceSettings({}, { authorizedOrg: 'சென்னை மாநகராட்சி health department' });
    expect(gcc.agent.think.prompt).toContain(
      'begins with exactly "வணக்கம்! நான் சென்னை மாநகராட்சி health department-ல இருந்து AI assistant பேசுறேன்."',
    );
  });

  it('mentions only verified upcoming camps and none by default', () => {
    expect(buildWebVoiceInstruction()).toContain('NO verified camp information');
    const camps = JSON.stringify([
      {
        place: 'MMDA bus depot பக்கத்துல',
        area: 'Arumbakkam',
        date: '2026-12-05',
        time: 'காலை ஒன்பது மணி முதல்',
        source: 'test',
      },
      { place: 'old camp', area: 'Anna Nagar', date: '2026-01-01', time: 'x', source: 'test' },
    ]);
    const prompt = buildWebVoiceInstruction({ campsJson: camps, today: '2026-11-29' });
    expect(prompt).toContain('MMDA bus depot');
    expect(prompt).not.toContain('old camp');
    expect(() => buildWebVoiceInstruction({ campsJson: '[{"place":"x"}]' })).toThrow('Camp 1');
  });

  it('frames Chennai malaria as a past trend, never a current outbreak', () => {
    expect(instruction).toContain('PAST trend, not a current outbreak');
    expect(instruction).toContain('fever alone never means malaria');
  });
});

describe('sign-in check and database storage', () => {
  it('verifies tokens with Supabase Auth and rejects the bare anon key', async () => {
    const original = globalThis.fetch;
    const requested: string[] = [];
    globalThis.fetch = (async (url: string, init?: RequestInit) => {
      requested.push(String(url));
      const header = new Headers(init?.headers).get('authorization');
      return header === 'Bearer session'
        ? Response.json({ id: 'user-1' })
        : new Response('', { status: 401 });
    }) as typeof fetch;
    try {
      const authenticate = createSupabaseAuthenticator('https://db.test', 'anon');
      await expect(authenticate('session')).resolves.toBe('user-1');
      await expect(authenticate('other')).rejects.toThrow();
      await expect(authenticate('anon')).rejects.toThrow();
      expect(requested[0]).toBe('https://db.test/auth/v1/user');
      await expect(createSupabaseAuthenticator('', '')('session')).rejects.toThrow();
    } finally {
      globalThis.fetch = original;
    }
  });

  it('writes only to the web voice tables, scoped to the owner', async () => {
    const requests: Array<{ url: URL; body: Record<string, unknown> }> = [];
    const fetcher = (async (url: string, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown>;
      requests.push({ url: new URL(url), body });
      return init?.method === 'POST'
        ? Response.json([body], { status: 201 })
        : new Response(null, { status: 204 });
    }) as typeof fetch;
    const store = new SupabaseWebVoiceStore(
      new SupabaseRest({ url: 'https://db.test', serviceKey: 'k' }, fetcher),
    );
    const id = await store.createSession('user-1');
    const call = { id, userId: 'user-1', consentStatus: 'unknown' as const };
    await store.health.recordConsent({ ...call });
    await store.health.raiseUrgent(call, 'reason');
    await store.addTurn(id, 'user-1', { role: 'user', content: 'x'.repeat(5_000) });
    await store.finishSession(id, 'user-1', { endReason: 'done', consentStatus: 'given' });
    expect(new Set(requests.map((item) => item.url.pathname))).toEqual(
      new Set(['/rest/v1/web_voice_sessions', '/rest/v1/web_voice_turns']),
    );
    for (const update of [requests[1], requests[2], requests[4]])
      expect(update.url.searchParams.get('user_id')).toBe('eq.user-1');
    expect(String(requests[3].body.content)).toHaveLength(4_000);
  });
});
