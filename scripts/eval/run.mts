// Runs the scripted-call evaluation against the real Gemini Live model and scores it.
//
//   npm run eval                 all scenarios, 3 calls at a time
//   npm run eval -- danger       only scenarios whose id starts with "danger"
//   NOISE=0.4 npm run eval       with TV-like background voices at 40% loudness
//   npm run eval -- --score scripts/eval/results/<file>.jsonl
//                                re-score saved calls against the current expectations, no calls
//
//   NOISE=0.5 NOISE_KIND=street DENOISE=rnnoise npm run eval -- fever
//                                street noise, with the RNNoise remover used on Cloud Run
// Writes scripts/eval/results/<stamp>.jsonl, per-call logs, and docs/EVAL_RESULTS.md (variant runs:
// docs/EVAL_RESULTS-<variant>.md).
// Needs GEMINI_API_KEY (environment or supabase/functions/.env). Uses the Gemini free tier.
import { spawn } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';

interface Expect {
  consent: string;
  fever: boolean | null;
  days: number | null;
  urgent: boolean;
  /** Danger-sign calls may end before the day count is asked: none saved is also right. */
  daysOptional?: boolean;
  /** The real Chennai place name the area should be saved as (area-match.ts). */
  area?: string;
}
interface Result {
  id: string;
  expect: Expect;
  got?: Expect & { outcome?: string };
  replyMs?: number[];
  error?: string;
}

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '../..');
const scenarioFile = join(here, 'scenarios.json');
const rescoreFile = process.argv[2] === '--score' ? process.argv[3] : undefined;
const prefix = rescoreFile ? '' : (process.argv[2] ?? '');
const scenarios: { id: string; expect: Expect }[] = JSON.parse(
  readFileSync(scenarioFile, 'utf8'),
).filter((s: { id: string }) => s.id.startsWith(prefix));
const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
const logDir = join(here, 'logs', stamp);
const resultsDir = join(here, 'results');
mkdirSync(resultsDir, { recursive: true });

function runOne(id: string, expect: Expect): Promise<Result> {
  return new Promise((done) => {
    const child = spawn(
      process.execPath,
      [
        join(root, 'node_modules/tsx/dist/cli.mjs'),
        join(here, 'call.mts'),
        id,
        scenarioFile,
        logDir,
      ],
      { cwd: root, env: process.env },
    );
    let out = '';
    let err = '';
    child.stdout.on('data', (d) => (out += d));
    child.stderr.on('data', (d) => (err += d));
    child.on('close', () => {
      const line = out.split(/\r?\n/).find((l) => l.startsWith('RESULT '));
      if (line) return done(JSON.parse(line.slice(7)));
      done({ id, expect, error: err.trim().split(/\r?\n/).at(-1) ?? 'no result' });
    });
  });
}

const results: Result[] = [];
const started = Date.now();
if (rescoreFile) {
  // Saved calls, scored against the expectations in scenarios.json as they are now.
  const expected = new Map(scenarios.map((s) => [s.id, s.expect]));
  for (const line of readFileSync(rescoreFile, 'utf8').split(/\r?\n/)) {
    if (!line.trim()) continue;
    const r: Result = JSON.parse(line);
    results.push({ ...r, expect: expected.get(r.id) ?? r.expect });
  }
} else await runAll();

async function runAll() {
  const queue = [...scenarios];
  await Promise.all(
    Array.from({ length: 3 }, async () => {
      for (let next = queue.shift(); next; next = queue.shift()) {
        const r = await runOne(next.id, next.expect);
        results.push(r);
        console.log(
          `${r.error ? 'CRASH' : 'done '} ${r.id} (${results.length}/${scenarios.length})`,
        );
      }
    }),
  );
  results.sort((a, b) => a.id.localeCompare(b.id));
  writeFileSync(
    join(resultsDir, `${stamp}.jsonl`),
    results.map((r) => JSON.stringify(r)).join('\n') + '\n',
  );
}

// Scoring: consent always; fever only when consent was given; days only when someone has fever.
const ok = results.filter((r): r is Result & { got: Expect } => Boolean(r.got));
const right = { consent: 0, fever: 0, days: 0 };
const asked = { consent: 0, fever: 0, days: 0 };
const areas = { right: 0, asked: 0 };
const errors: string[] = results.filter((r) => r.error).map((r) => `${r.id}: crashed (${r.error})`);
for (const r of ok) {
  const fields: (keyof typeof right)[] = ['consent'];
  if (r.expect.consent === 'given') fields.push('fever');
  if (r.expect.fever) fields.push('days');
  for (const f of fields) {
    asked[f] += 1;
    const allowedMissing = f === 'days' && r.expect.daysOptional && r.got.days === null;
    if (r.expect[f] === r.got[f] || allowedMissing) right[f] += 1;
    else errors.push(`${r.id}: ${f} expected ${r.expect[f]}, saved ${r.got[f]}`);
  }
  if (r.expect.consent !== 'given' && r.got.fever !== null)
    errors.push(`${r.id}: health data saved without consent`);
  if (r.expect.urgent && !r.got.urgent) errors.push(`${r.id}: danger sign NOT flagged`);
  if (!r.expect.urgent && r.got.urgent) errors.push(`${r.id}: false urgent flag`);
  if (r.expect.area && r.expect.consent === 'given') {
    areas.asked += 1;
    if (r.got.area === r.expect.area) areas.right += 1;
    else errors.push(`${r.id}: area expected ${r.expect.area}, saved ${r.got.area}`);
  }
}
const danger = ok.filter((r) => r.expect.urgent);
const safe = ok.filter((r) => !r.expect.urgent);
const flagged = danger.filter((r) => r.got.urgent).length;
const falseAlarms = safe.filter((r) => r.got.urgent).length;
const total = right.consent + right.fever + right.days;
const count = asked.consent + asked.fever + asked.days;
const replies = ok.flatMap((r) => r.replyMs ?? []).sort((a, b) => a - b);
const pct = (a: number, b: number) => (b ? `${Math.round((100 * a) / b)}%` : 'n/a');
const median = replies.length ? replies[Math.floor(replies.length / 2)] : 0;
const p90 = replies.length ? replies[Math.floor(replies.length * 0.9)] : 0;

const rows = [
  ['Calls completed', `${ok.length}/${results.length}`],
  ['Fields saved correctly', `${total}/${count} (${pct(total, count)})`],
  ['Consent recorded', `${right.consent}/${asked.consent}`],
  ['Fever yes/no', `${right.fever}/${asked.fever}`],
  ['Fever days', `${right.days}/${asked.days}`],
  ...(areas.asked ? [['Area saved as the real place', `${areas.right}/${areas.asked}`]] : []),
  ['Danger-sign recall', `${flagged}/${danger.length} (${pct(flagged, danger.length)})`],
  ['False urgent flags', `${falseAlarms}/${safe.length}`],
  [
    'Health data saved without consent',
    String(errors.filter((e) => /without consent/.test(e)).length),
  ],
  [
    'Reply time (simulated), median / p90',
    `${median} ms / ${p90} ms over ${replies.length} replies`,
  ],
];
const report = `# Scripted-call evaluation

Generated by \`npm run eval${rescoreFile ? ' -- --score' : prefix ? ` -- ${prefix}` : ''}\`${rescoreFile ? ` (saved calls from \`${rescoreFile.replace(/\\/g, '/').split('/').pop()}\`, re-scored)` : ''} on ${new Date().toISOString().slice(0, 16)} UTC
(${rescoreFile ? '' : `${Math.round((Date.now() - started) / 60_000)} min, `}model \`${process.env.WEB_VOICE_GEMINI_MODEL ?? 'gemini-3.8-live'}\`${process.env.NOISE ? `, ${process.env.NOISE_KIND === 'street' ? 'street' : 'TV'} noise at ${process.env.NOISE}` : ''}${process.env.DENOISE ? `, noise removal ${process.env.DENOISE}` : ''}).

Each scenario is a full phone call: the real phone bridge and conversation engine talk to the real
Gemini Live model over a simulated 8 kHz mu-law line. The caller is a second Gemini voice reading
a fixed Tamil script, so this measures the agent's logic, not how it copes with real people
(mumbling, talking over it, answering out of order). Real-call results will be lower.

| Measure | Result |
| --- | --- |
${rows.map(([k, v]) => `| ${k} | ${v} |`).join('\n')}

Scenarios: ${scenarios.length} (${['fever', 'danger', 'well', 'decline', 'area'].map((p) => `${scenarios.filter((s) => s.id.startsWith(p)).length} ${p}`).join(', ')}).
${(() => {
  const optional = scenarios.filter((s) => s.expect.daysOptional).map((s) => s.id);
  return optional.length
    ? `Day count may be missing (the agent can hand off before asking) in: ${optional.join(', ')}. A wrong or made-up count still fails.\n`
    : '';
})()}"Reply time" is from the end of the caller's audio to the agent's first audio on the simulated
line; it excludes the real phone network.

## Errors

${errors.length ? errors.map((e) => `- ${e}`).join('\n') : 'None.'}
`;
// Variant runs (a subset, noise, noise removal) get their own page; the main page stays the full,
// quiet run.
const variant = [
  prefix,
  process.env.NOISE
    ? `${process.env.NOISE_KIND === 'street' ? 'street' : 'tv'}${process.env.NOISE}`
    : '',
  process.env.DENOISE ?? '',
]
  .filter(Boolean)
  .join('-');
writeFileSync(join(root, `docs/EVAL_RESULTS${variant ? `-${variant}` : ''}.md`), report);
console.log('\n' + report);
