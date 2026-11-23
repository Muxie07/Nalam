// Runs Python inside services/deepgram-voice-agent using its local .venv when present,
// otherwise the python on PATH (used in CI). Usage: node scripts/py.mjs <python args...>
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import process from 'node:process';

const cwd = resolve('services/deepgram-voice-agent');
const venvPython = [
  join(cwd, '.venv', 'Scripts', 'python.exe'),
  join(cwd, '.venv', 'bin', 'python'),
].find(existsSync);
const python = venvPython ?? (process.platform === 'win32' ? 'python' : 'python3');
const result = spawnSync(python, process.argv.slice(2), { cwd, stdio: 'inherit' });
process.exit(result.status ?? 1);
