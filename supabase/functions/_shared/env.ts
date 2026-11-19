export interface RuntimeEnv {
  get(name: string): string | undefined;
}

interface DenoRuntime {
  env?: RuntimeEnv;
}

export function runtimeEnv(): RuntimeEnv {
  const deno = (globalThis as unknown as { Deno?: DenoRuntime }).Deno;
  return deno?.env ?? { get: () => undefined };
}

export function isValidGeminiApiKey(key: string | undefined): key is string {
  // Google has multiple Gemini credential types (standard and newer
  // authorization keys) and does not guarantee one public prefix/length.
  // Only reject values that are clearly absent, truncated, or malformed here;
  // Gemini remains the authority on whether the credential is valid.
  return typeof key === 'string' && key.length >= 16 && key.length <= 512 && !/\s/.test(key);
}

export function positiveInteger(value: string | undefined, fallback: number): number {
  if (!value) return fallback;
  const parsed = Number(value);
  return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : fallback;
}
