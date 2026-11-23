import { describe, expect, it } from 'vitest';
import { isValidGeminiApiKey, positiveInteger } from '../../supabase/functions/_shared/env';
import { buildModelSetup, modelSocketUrl } from '../../supabase/functions/_shared/relay-core';
import {
  signStreamCall,
  signStreamToken,
  verifyStreamCall,
} from '../../supabase/functions/_shared/security';

describe('relay setup and credential guards', () => {
  it('accepts opaque Gemini key types and rejects clearly malformed values', () => {
    expect(isValidGeminiApiKey(`AIza${'A'.repeat(35)}`)).toBe(true);
    expect(isValidGeminiApiKey('AQ.authorization-key-value')).toBe(true);
    expect(isValidGeminiApiKey('short')).toBe(false);
    expect(isValidGeminiApiKey('key with spaces that should fail')).toBe(false);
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
        inputAudioTranscription?: Record<string, never>;
        outputAudioTranscription?: Record<string, never>;
        realtimeInputConfig: {
          automaticActivityDetection: {
            disabled: boolean;
            prefixPaddingMs: number;
            silenceDurationMs: number;
          };
        };
        systemInstruction: { parts: Array<{ text: string }> };
        tools: Array<{ functionDeclarations: Array<{ behavior?: string }> }>;
      };
    };
    expect(setup.setup.model).toBe('models/gemini-live');
    expect(setup.setup.generationConfig.responseModalities).toEqual(['AUDIO']);
    expect(setup.setup.systemInstruction.parts[0].text).toContain('மணி');
    expect(setup.setup.generationConfig.speechConfig.voiceConfig).toBeDefined();
    expect(setup.setup.realtimeInputConfig.automaticActivityDetection).toEqual({
      disabled: false,
      prefixPaddingMs: 80,
      silenceDurationMs: 650,
    });
    // Gemini 3.8 Live documents affective dialog as removed; only documented fields may be sent.
    const documented = new Set([
      'model',
      'generationConfig',
      'systemInstruction',
      'tools',
      'realtimeInputConfig',
      'sessionResumption',
      'contextWindowCompression',
      'inputAudioTranscription',
      'outputAudioTranscription',
      'proactivity',
      'historyConfig',
      'labels',
    ]);
    expect(Object.keys(setup.setup).filter((key) => !documented.has(key))).toEqual([]);
    expect(setup.setup).not.toHaveProperty('enableAffectiveDialog');
    expect(setup.setup.inputAudioTranscription).toBeUndefined();
    expect(
      setup.setup.tools[0].functionDeclarations.every((tool) => tool.behavior === 'BLOCKING'),
    ).toBe(true);
    expect(setup.setup.tools).toHaveLength(1);
    expect(modelSocketUrl('wss://model.test/live', `AIza${'A'.repeat(35)}`)).toContain('?key=AIza');
  });

  it('adds transcription only for local voice-test sessions without changing the default relay setup', () => {
    const setup = buildModelSetup({ callId: 'local', name: 'சோதனை' }, 'gemini-3.8-live', {
      includeTranscriptions: true,
      systemInstruction: 'Local voice test instructions.',
    }) as {
      setup: {
        inputAudioTranscription?: Record<string, never>;
        outputAudioTranscription?: Record<string, never>;
        systemInstruction: { parts: Array<{ text: string }> };
      };
    };
    expect(setup.setup.inputAudioTranscription).toEqual({});
    expect(setup.setup.outputAudioTranscription).toEqual({});
    expect(setup.setup.systemInstruction.parts[0].text).toBe('Local voice test instructions.');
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

describe('Deepgram stream tokens', () => {
  it('matches the Python verifier test vector (shared with test_nalam_server.py)', async () => {
    const token = await signStreamToken(
      '123e4567-e89b-42d3-a456-426614174000',
      'test-secret',
      600,
      1_700_000_000_000,
    );
    expect(token).toBe(
      '1700000600.a80460d11e3cfdb6b4479cd911d343b231cc7b7b82ff879f397a8b6666f7bee4',
    );
  });

  it('is bound to the call and rejects unusable inputs', async () => {
    const a = await signStreamToken('call-a', 'secret', 60, 0);
    const b = await signStreamToken('call-b', 'secret', 60, 0);
    expect(a).not.toBe(b);
    await expect(signStreamToken('call-a', '', 60)).rejects.toThrow();
    await expect(signStreamToken('', 'secret', 60)).rejects.toThrow();
    await expect(signStreamToken('call-a', 'secret', 0)).rejects.toThrow(RangeError);
    await expect(signStreamToken('call-a', 'secret', 7200)).rejects.toThrow(RangeError);
  });
});
