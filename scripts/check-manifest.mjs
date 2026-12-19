// Checks the extension before it is tested or packed:
// it asks for exactly the permissions and sites listed here and nothing more, every file it
// names exists, and its version matches package.json.
import { readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { ALLOWED } from './lib/checks.mjs';

const dir = 'extension';
const m = JSON.parse(readFileSync(join(dir, 'manifest.json'), 'utf8'));
const pkg = JSON.parse(readFileSync('package.json', 'utf8'));
const problems = [];
const same = (a, b) => JSON.stringify([...(a || [])].sort()) === JSON.stringify([...b].sort());

const { permissions: PERMISSIONS, host_permissions: HOSTS, pages: PAGES } = ALLOWED; // see scripts/lib/checks.mjs

if (m.manifest_version !== 3) problems.push('manifest_version must be 3');
if (m.version !== pkg.version) problems.push(`manifest version ${m.version} != package.json ${pkg.version}`);
if (!same(m.permissions, PERMISSIONS)) problems.push(`permissions must be exactly ${PERMISSIONS.join(', ')}`);
if (!same(m.host_permissions, HOSTS)) problems.push(`host_permissions must be exactly ${HOSTS.join(', ')}`);
for (const key of ['optional_permissions', 'optional_host_permissions', 'externally_connectable', 'content_security_policy', 'declarative_net_request']) {
  if (key in m) problems.push(`"${key}" is not allowed`);
}
if (!m.background || m.background.service_worker !== 'background.js' || Object.keys(m.background).length !== 1) problems.push('background must be just the service worker background.js');
const files = [
  ...Object.values(m.icons || {}),
  m.background && m.background.service_worker,
  ...(m.content_scripts || []).flatMap((c) => [...(c.js || []), ...(c.css || [])]),
  ...(m.web_accessible_resources || []).flatMap((w) => w.resources),
].filter(Boolean);
for (const f of files) if (!existsSync(join(dir, f))) problems.push(`missing file: ${f}`);
for (const c of m.content_scripts || []) if (!same(c.matches, PAGES)) problems.push(`content script may only run on ${PAGES.join(', ')}`);
for (const w of m.web_accessible_resources || []) if (!same(w.matches, PAGES)) problems.push(`web resources may only be used by ${PAGES.join(', ')}`);

if (problems.length) {
  console.error('manifest check failed:\n- ' + problems.join('\n- '));
  process.exit(1);
}
console.log(`manifest ok: RepoPlay ${m.version}, ${files.length} files, permissions: ${PERMISSIONS.join(', ')}; sites: ${HOSTS.length} GitHub hosts`);
