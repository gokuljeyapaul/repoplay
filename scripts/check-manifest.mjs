// Checks the extension before it is tested or packed:
// it asks for no permissions, every file it names exists,
// and its version matches package.json.
import { readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';

const dir = 'extension';
const m = JSON.parse(readFileSync(join(dir, 'manifest.json'), 'utf8'));
const pkg = JSON.parse(readFileSync('package.json', 'utf8'));
const problems = [];

if (m.manifest_version !== 3) problems.push('manifest_version must be 3');
if (m.version !== pkg.version) problems.push(`manifest version ${m.version} != package.json ${pkg.version}`);
for (const key of ['permissions', 'optional_permissions', 'host_permissions', 'optional_host_permissions', 'background', 'externally_connectable']) {
  if (key in m) problems.push(`"${key}" is not allowed: RepoPlay asks for nothing beyond its content script`);
}
const files = [
  ...Object.values(m.icons || {}),
  ...(m.content_scripts || []).flatMap((c) => [...(c.js || []), ...(c.css || [])]),
  ...(m.web_accessible_resources || []).flatMap((w) => w.resources),
];
for (const f of files) if (!existsSync(join(dir, f))) problems.push(`missing file: ${f}`);
for (const c of m.content_scripts || []) {
  for (const match of c.matches) if (match !== 'https://github.com/*') problems.push(`content script may only run on https://github.com/*, not ${match}`);
}
for (const w of m.web_accessible_resources || []) {
  for (const match of w.matches) if (match !== 'https://github.com/*') problems.push(`web resource may only be used by https://github.com/*, not ${match}`);
}

if (problems.length) {
  console.error('manifest check failed:\n- ' + problems.join('\n- '));
  process.exit(1);
}
console.log(`manifest ok: RepoPlay ${m.version}, ${files.length} files, no permissions`);
