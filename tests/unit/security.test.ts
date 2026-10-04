import { describe, expect, it } from 'vitest';
import { isValidGeminiApiKey, positiveInteger } from '../../supabase/functions/_shared/env';
import { buildModelSetup, modelSocketUrl } from '../../supabase/functions/_shared/relay-core';
import { signStreamCall, verifyStreamCall } from '../../supabase/functions/_shared/security';

describe('relay setup and credential guards', () => {
  it('validates Gemini API key shape and positive integer environment values', () => {
    expect(isValidGeminiApiKey(`AIza${'A'.repeat(35)}`)).toBe(true);
    expect(isValidGeminiApiKey('AIza-short')).toBe(false);
    expect(isValidGeminiApiKey(undefined)).toBe(false);
    expect(positiveInteger('240', 60)).toBe(240);
    expect(positiveInteger('0', 60)).toBe(60);
    expect(positiveInteger('NaN', 60)).toBe(60);
  });

  it('builds an audio-only session setup with system prompt, voice, and declared functions', () => {
    const setup = buildModelSetup({ callId: 'c1', name: 'மணி' }, 'gemini-live') as {
      setup: {
        model: string;
        generationConfig: { responseModalities: string[]; speechConfig: { voiceConfig: unknown } };
        systemInstruction: { parts: Array<{ text: string }> };
        tools: unknown[];
      };
    };
    expect(setup.setup.model).toBe('models/gemini-live');
    expect(setup.setup.generationConfig.responseModalities).toEqual(['AUDIO']);
    expect(setup.setup.systemInstruction.parts[0].text).toContain('மணி');
    expect(setup.setup.generationConfig.speechConfig.voiceConfig).toBeDefined();
    expect(setup.setup.tools).toHaveLength(1);
    expect(modelSocketUrl('wss://model.test/live', `AIza${'A'.repeat(35)}`)).toContain('?key=AIza');
  });
});

describe('signed stream parameters', () => {
  it('authenticates a call id without exposing a reusable plaintext token', async () => {
    const signature = await signStreamCall('call-id', 'platform-secret');
    expect(signature).toMatch(/^[a-f0-9]{64}$/);
    expect(await verifyStreamCall('call-id', signature, 'platform-secret')).toBe(true);
    expect(await verifyStreamCall('another-call', signature, 'platform-secret')).toBe(false);
    expect(await verifyStreamCall('call-id', signature, 'wrong-secret')).toBe(false);
    expect(await verifyStreamCall('', signature, 'platform-secret')).toBe(false);
  });
});
