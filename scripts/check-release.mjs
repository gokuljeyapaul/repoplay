// The release gate. Fails unless:
//  - the unit and browser test results exist, have tests, and none failed or were skipped;
//  - the demo video exists and is a real video;
//  - (with --live DIR) every check on real github.com passed;
//  - the extension zip meets the Chrome Web Store package rules;
//  - (with --store DIR) the store images have the right sizes and formats.
// Usage: node scripts/check-release.mjs --results DIR --demo DIR --zip FILE [--live DIR] [--store DIR]
import { existsSync, readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { join } from 'node:path';
import { checkResults, checkVideo, checkPackage, checkStoreImages, checkLive, junitSummary } from './lib/checks.mjs';

const arg = (k) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : undefined; };
const readMaybe = (p) => (existsSync(p) ? readFileSync(p) : undefined);
const { version } = JSON.parse(readFileSync('package.json', 'utf8'));
const problems = [];
const report = [];

if (arg('--results')) {
  for (const [name, file, min] of [['unit tests', 'unit.xml', 1], ['browser tests', 'e2e.xml', 1]]) {
    const xml = readMaybe(join(arg('--results'), file))?.toString('utf8');
    problems.push(...checkResults(name, xml, { min }));
    if (xml) { const s = junitSummary(xml); report.push(`${name}: ${s.tests - s.failures - s.errors} of ${s.tests} passed`); }
  }
}
if (arg('--demo')) {
  const v = readMaybe(join(arg('--demo'), 'repoplay-demo.webm'));
  problems.push(...checkVideo(v));
  if (!existsSync(join(arg('--demo'), 'demo-steps.md'))) problems.push('demo: demo-steps.md missing');
  if (v) report.push(`demo video: ${(v.length / 1e6).toFixed(1)} MB`);
}
if (arg('--live')) {
  const json = readMaybe(join(arg('--live'), 'live-check.json'))?.toString('utf8');
  problems.push(...checkLive(json, { ci: !!process.env.CI }));
  if (json) { const r = JSON.parse(json).results || []; report.push(`live check on github.com: ${r.filter((c) => c.ok).length} of ${r.length} passed`); }
}
if (arg('--zip')) {
  const zip = arg('--zip');
  if (!existsSync(zip)) problems.push(`package: ${zip} not found`);
  else {
    const files = execFileSync('unzip', ['-Z1', zip], { encoding: 'utf8' }).split('\n').filter((f) => f && !f.endsWith('/'));
    const read = (f) => (files.includes(f) ? execFileSync('unzip', ['-p', zip, f], { maxBuffer: 64e6 }) : undefined);
    problems.push(...checkPackage(files, read, version));
    report.push(`package: ${files.length} files, Chrome Web Store rules checked`);
  }
}
if (arg('--store')) {
  problems.push(...checkStoreImages((f) => readMaybe(join(arg('--store'), f))));
  report.push('store images: sizes and formats checked');
}

for (const line of report) console.log(line);
if (problems.length) { console.error('release gate FAILED:\n- ' + problems.join('\n- ')); process.exit(1); }
console.log(`release gate passed for ${version}`);
