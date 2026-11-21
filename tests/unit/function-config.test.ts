import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const functionsDir = 'supabase/functions';
const config = readFileSync('supabase/config.toml', 'utf-8');

function declared(): Map<string, boolean> {
  const result = new Map<string, boolean>();
  const pattern = /\[functions\.([a-z-]+)\]\s*\r?\nverify_jwt\s*=\s*(true|false)/g;
  for (const match of config.matchAll(pattern)) result.set(match[1], match[2] === 'true');
  return result;
}

describe('edge function gateway config', () => {
  const functions = readdirSync(functionsDir, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && !entry.name.startsWith('_'))
    .map((entry) => entry.name);

  it('declares verify_jwt explicitly for every function', () => {
    const entries = declared();
    expect(functions.filter((name) => !entries.has(name))).toEqual([]);
  });

  it('keeps JWT verification only on functions called with a user session', () => {
    const entries = declared();
    const userFacing = ['outbound-call', 'download-recording', 'trial-outbound'];
    for (const name of functions) {
      expect(entries.get(name), name).toBe(userFacing.includes(name));
    }
  });
});
