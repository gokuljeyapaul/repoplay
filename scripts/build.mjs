// Packs extension/ into dist/repoplay-<version>.zip for the Chrome Web Store.
import { readFileSync, mkdirSync, rmSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { resolve } from 'node:path';

const { version } = JSON.parse(readFileSync('extension/manifest.json', 'utf8'));
mkdirSync('dist', { recursive: true });
const out = resolve('dist', `repoplay-${version}.zip`);
rmSync(out, { force: true });
execFileSync('zip', ['-X', '-r', out, '.', '-x', '.*'], { cwd: 'extension', stdio: 'inherit' });
console.log(`built ${out}`);
