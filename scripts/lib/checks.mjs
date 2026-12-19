// Pure checks used by the release gate. Each returns a list of problems (empty = fine).

// JUnit XML from Node's test runner or Playwright: count test cases and failures.
export function junitSummary(xml) {
  const count = (re) => (xml.match(re) || []).length;
  return {
    tests: count(/<testcase\b/g),
    failures: count(/<failure\b/g),
    errors: count(/<error\b/g),
    skipped: count(/<skipped\b/g),
  };
}

export function checkResults(name, xml, { min = 1 } = {}) {
  if (xml == null) return [`${name}: no results file`];
  const s = junitSummary(xml);
  const p = [];
  if (s.tests < min) p.push(`${name}: expected at least ${min} tests, found ${s.tests}`);
  if (s.failures || s.errors) p.push(`${name}: ${s.failures} failed, ${s.errors} errored`);
  if (s.skipped) p.push(`${name}: ${s.skipped} skipped (tests may not be skipped to get a release)`);
  return p;
}

// The demo video only has to exist and really be a video (WebM starts with the EBML header).
export function checkVideo(buf) {
  if (!buf) return ['demo video: missing'];
  if (buf.length < 10_000) return [`demo video: only ${buf.length} bytes`];
  if (buf.readUInt32BE(0) !== 0x1a45dfa3) return ['demo video: not a WebM file'];
  return [];
}

// The live check on real github.com: it must have run, and every check must have passed.
// On CI, the theme check must really have compared colours (not been skipped).
export function checkLive(json, { ci = false } = {}) {
  if (json == null) return ['live check: no results file'];
  let r;
  try { r = JSON.parse(json); } catch { return ['live check: results are not valid JSON']; }
  const list = Array.isArray(r.results) ? r.results : [];
  if (list.length < 5) return [`live check: only ${list.length} checks ran`];
  const p = list.filter((c) => !c.ok).map((c) => `live check failed: ${c.name}: ${c.error}`);
  if (ci) for (const c of list) if (c.ok && /not checked/.test(c.note || '')) p.push(`live check skipped on CI: ${c.name}`);
  return p;
}

export function pngInfo(buf) {
  if (!buf || buf.length < 26 || buf.toString('latin1', 1, 4) !== 'PNG') return null;
  return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20), colorType: buf[25], alpha: buf[25] === 4 || buf[25] === 6 };
}

// The whole of what RepoPlay may ask for. Widening any of this is a deliberate change here, in
// PRIVACY.md and in the store listing's permission notes.
export const ALLOWED = {
  permissions: ['declarativeNetRequestWithHostAccess'], // the raw-link-in-a-tab rule
  host_permissions: [
    'https://github.com/*', // release downloads, followed with your sign-in
    'https://raw.githubusercontent.com/*', 'https://media.githubusercontent.com/*', // raw files, LFS files
    'https://gist.githubusercontent.com/*', // gist files
    'https://release-assets.githubusercontent.com/*', 'https://objects.githubusercontent.com/*', // where release downloads lead
  ],
  pages: ['https://github.com/*', 'https://gist.github.com/*'], // where the content script runs
};
const sameSet = (a, b) => JSON.stringify([...(a || [])].sort()) === JSON.stringify([...b].sort());

// Chrome Web Store package rules RepoPlay must meet.
// files: list of paths in the zip; read(path) -> Buffer|undefined.
export function checkPackage(files, read, expectedVersion) {
  const p = [];
  if (!files.includes('manifest.json')) return ['package: manifest.json must be at the top of the zip'];
  let m;
  try { m = JSON.parse(read('manifest.json').toString('utf8')); } catch { return ['package: manifest.json is not valid JSON']; }

  if (m.manifest_version !== 3) p.push('manifest_version must be 3');
  if (!/^\d+(\.\d+){0,3}$/.test(m.version || '') || m.version.split('.').some((n) => +n > 65535 || (n.length > 1 && n[0] === '0')))
    p.push(`version "${m.version}" must be 1-4 dot-separated numbers 0-65535, no leading zeros`);
  if (expectedVersion && m.version !== expectedVersion) p.push(`version ${m.version} != package.json ${expectedVersion}`);
  if (!m.name || m.name.length > 75) p.push('name must be 1-75 characters');
  if (!m.description || m.description.length > 132) p.push('description must be 1-132 characters');
  for (const key of ['permissions', 'host_permissions'])
    if (!sameSet(m[key], ALLOWED[key])) p.push(`asks for ${key} ${JSON.stringify(m[key] || [])}: RepoPlay may ask for exactly ${ALLOWED[key].join(', ')}`);
  for (const key of ['optional_permissions', 'optional_host_permissions'])
    if (m[key]?.length) p.push(`asks for ${key}: RepoPlay is meant to need none`);

  const icon128 = m.icons?.['128'];
  const info = icon128 && pngInfo(read(icon128));
  if (!info) p.push('icons: a 128×128 PNG icon is required');
  else if (info.width !== 128 || info.height !== 128) p.push(`icons: 128 icon is ${info.width}×${info.height}`);

  const named = [
    ...Object.values(m.icons || {}),
    ...(m.background?.service_worker ? [m.background.service_worker] : []),
    ...(m.content_scripts || []).flatMap((c) => [...(c.js || []), ...(c.css || [])]),
    ...(m.web_accessible_resources || []).flatMap((w) => w.resources),
  ];
  for (const f of named) if (!files.includes(f)) p.push(`missing file named in manifest: ${f}`);

  for (const f of files) {
    if (f.split('/').some((part) => part.startsWith('.'))) p.push(`hidden file in package: ${f}`);
    if (/\.(pem|key|crx|zip|map)$/i.test(f) || f.includes('node_modules/')) p.push(`file that does not belong in a package: ${f}`);
  }
  // No remote code: Manifest V3 forbids running code that is not in the package.
  for (const f of files.filter((f) => /\.(js|html)$/.test(f))) {
    const text = read(f).toString('utf8');
    if (/<script[^>]+src\s*=\s*["']?(https?:)?\/\//i.test(text)) p.push(`${f}: loads a script from the web`);
    if (/\beval\s*\(|\bnew\s+Function\s*\(/.test(text)) p.push(`${f}: runs code built from text`);
    // importScripts may load files in the package only.
    for (const [, args] of text.matchAll(/importScripts\s*\(([^)]*)\)/g)) {
      const names = [...args.matchAll(/["'`]([^"'`]+)["'`]/g)].map((x) => x[1]);
      if (!names.length || names.some((n) => !files.includes(n))) p.push(`${f}: imports a script that is not in the package`);
    }
    if (/\bimport\s*\(\s*["'`]https?:/.test(text)) p.push(`${f}: imports code from the web`);
  }
  return p;
}

// Store listing images: sizes the Chrome Web Store accepts. Screenshots and promo tiles
// must have no transparency.
export const STORE_IMAGES = [
  { file: 'icon-128.png', width: 128, height: 128, alphaOk: true },
  { file: 'promo-small-440x280.png', width: 440, height: 280 },
  { file: 'promo-marquee-1400x560.png', width: 1400, height: 560 },
  { file: 'screenshot-1-1280x800.png', width: 1280, height: 800 },
  { file: 'screenshot-2-1280x800.png', width: 1280, height: 800 },
];

export function checkStoreImages(read) {
  const p = [];
  for (const want of STORE_IMAGES) {
    const info = pngInfo(read(want.file));
    if (!info) { p.push(`${want.file}: missing or not a PNG`); continue; }
    if (info.width !== want.width || info.height !== want.height) p.push(`${want.file}: ${info.width}×${info.height}, needs ${want.width}×${want.height}`);
    if (info.alpha && !want.alphaOk) p.push(`${want.file}: has transparency; the store needs it without`);
  }
  if (!read('logo.svg')?.toString().includes('<svg')) p.push('logo.svg: missing');
  return p;
}
