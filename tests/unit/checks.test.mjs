import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { checkResults, checkVideo, checkPackage, checkStoreImages, checkLive, pngInfo } from '../../scripts/lib/checks.mjs';

const ok = '<testsuites><testcase name="a"/><testcase name="b"/></testsuites>';

test('results pass only with tests and no failures, errors or skips', () => {
  assert.deepEqual(checkResults('unit', ok), []);
  assert.match(checkResults('unit', null)[0], /no results/);
  assert.match(checkResults('unit', '<testsuites></testsuites>')[0], /at least 1/);
  assert.match(checkResults('unit', '<testcase name="a"><failure message="x"/></testcase>')[0], /1 failed/);
  assert.match(checkResults('unit', '<testcase name="a"><skipped/></testcase>')[0], /skipped/);
});

test('the demo video must exist and be WebM', () => {
  const webm = Buffer.alloc(20_000); webm.writeUInt32BE(0x1a45dfa3, 0);
  assert.deepEqual(checkVideo(webm), []);
  assert.match(checkVideo(undefined)[0], /missing/);
  assert.match(checkVideo(Buffer.alloc(100))[0], /bytes/);
  assert.match(checkVideo(Buffer.alloc(20_000))[0], /not a WebM/);
});

// The real extension folder, read as if it were the zip.
const ext = 'extension/';
const extFiles = readdirSync(ext, { recursive: true }).filter((f) => !f.endsWith('icons'));
const readExt = (over = {}) => (f) => (f in over ? (over[f] === undefined ? undefined : Buffer.from(over[f])) : (extFiles.includes(f) ? readFileSync(ext + f) : undefined));
const manifest = JSON.parse(readFileSync(ext + 'manifest.json', 'utf8'));

test('the real extension meets the store package rules', () => {
  assert.deepEqual(checkPackage(extFiles, readExt(), manifest.version), []);
});

test('package rules catch what the store would reject', () => {
  const bad = (m) => checkPackage(extFiles, readExt({ 'manifest.json': JSON.stringify({ ...manifest, ...m }) }));
  assert.match(bad({ manifest_version: 2 }).join(), /must be 3/);
  assert.match(bad({ version: '1.02' }).join(), /leading zeros/);
  assert.match(bad({ description: 'x'.repeat(133) }).join(), /1-132/);
  assert.match(bad({ permissions: ['tabs'] }).join(), /permissions/);
  assert.match(bad({ permissions: [...manifest.permissions, 'tabs'] }).join(), /permissions/);
  assert.match(bad({ host_permissions: ['<all_urls>'] }).join(), /host_permissions/);
  assert.match(bad({ optional_permissions: ['history'] }).join(), /optional_permissions/);
  assert.match(checkPackage(extFiles, readExt({ 'background.js': 'importScripts("https://x.example/a.js")' })).join(), /not in the package/);
  assert.match(checkPackage(extFiles, readExt({ 'background.js': 'importScripts(name)' })).join(), /not in the package/);
  assert.match(checkPackage(extFiles, readExt(), '9.9.9').join(), /!= package.json/);
  assert.match(checkPackage([...extFiles, '.DS_Store'], readExt()).join(), /hidden file/);
  assert.match(checkPackage(extFiles, readExt({ 'player.js': 'eval("1")' })).join(), /code built from text/);
  assert.match(checkPackage(extFiles, readExt({ 'player.html': '<script src="https://x.example/a.js"></script>' })).join(), /from the web/);
  assert.match(checkPackage(extFiles.filter((f) => f !== 'manifest.json'), readExt())[0], /manifest.json/);
});

// A minimal PNG header with a given size and colour type.
const png = (w, h, colorType) => {
  const b = Buffer.alloc(33); Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(b);
  b.writeUInt32BE(w, 16); b.writeUInt32BE(h, 20); b[24] = 8; b[25] = colorType; return b;
};

test('store images need the right sizes, and no transparency except the icon', () => {
  const good = {
    'icon-128.png': png(128, 128, 6), 'promo-small-440x280.png': png(440, 280, 2), 'promo-marquee-1400x560.png': png(1400, 560, 2),
    'screenshot-1-1280x800.png': png(1280, 800, 2), 'screenshot-2-1280x800.png': png(1280, 800, 2), 'logo.svg': Buffer.from('<svg/>'),
  };
  assert.deepEqual(checkStoreImages((f) => good[f]), []);
  assert.match(checkStoreImages((f) => ({ ...good, 'promo-small-440x280.png': png(440, 280, 6) })[f]).join(), /transparency/);
  assert.match(checkStoreImages((f) => ({ ...good, 'screenshot-1-1280x800.png': png(1280, 720, 2) })[f]).join(), /needs 1280×800/);
  assert.match(checkStoreImages((f) => ({ ...good, 'logo.svg': undefined })[f]).join(), /logo.svg/);
  assert.deepEqual(pngInfo(png(3, 4, 2)), { width: 3, height: 4, colorType: 2, alpha: false });
});

test('the live check must have run fully and passed; on CI nothing may be skipped', () => {
  const run = (results) => JSON.stringify({ results });
  const ok = Array.from({ length: 6 }, (_, i) => ({ name: `c${i}`, ok: true }));
  assert.deepEqual(checkLive(run(ok)), []);
  assert.match(checkLive(null)[0], /no results/);
  assert.match(checkLive('{oops')[0], /not valid JSON/);
  assert.match(checkLive(run(ok.slice(0, 2)))[0], /only 2 checks ran/);
  assert.match(checkLive(run([...ok, { name: 'theme', ok: false, error: 'renamed' }]))[0], /theme: renamed/);
  const skipped = [...ok, { name: 'theme', ok: true, note: 'not checked: stylesheet did not load' }];
  assert.deepEqual(checkLive(run(skipped)), [], 'allowed on a development machine');
  assert.match(checkLive(run(skipped), { ci: true })[0], /skipped on CI: theme/);
});
