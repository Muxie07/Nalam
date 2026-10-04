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
  return typeof key === 'string' && /^AIza[0-9A-Za-z_-]{35}$/.test(key);
}

export function positiveInteger(value: string | undefined, fallback: number): number {
  if (!value) return fallback;
  const parsed = Number(value);
  return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : fallback;
}
