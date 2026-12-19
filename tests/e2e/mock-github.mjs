/**
 * A stand-in for github.com and raw.githubusercontent.com, for browser tests only.
 * It behaves like GitHub where it matters:
 * - github.com pages carry GitHub's real media and frame rules (Content-Security-Policy),
 *   which block players and frames from other hosts;
 * - files in the "private" repository need a sign-in cookie;
 * - /raw/ addresses redirect to raw.githubusercontent.com with a one-time token;
 * - raw files are served with their media type (as the real raw host now does; MP4 and files with
 *   no extension as application/octet-stream), nosniff and access-control-allow-origin: *, and
 *   answer byte-range requests. For one file the host refuses requests from a media player (a
 *   stand-in for any stream Chrome cannot open): RepoPlay must fall back to downloading it;
 * - release downloads redirect to release-assets.githubusercontent.com, which sends no
 *   access-control-allow-origin (checked against the real host);
 * - gist.github.com pages link to raw files on gist.githubusercontent.com, here without
 *   access-control-allow-origin (the worst case; the real host could not be checked from here);
 * - files stored with Git LFS redirect to media.githubusercontent.com instead, which also allows
 *   any origin (checked against the real host: it sends access-control-allow-origin: *).
 */
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import { createServer } from 'node:https';
import { join } from 'node:path';

const FIX = new URL('../fixtures/', import.meta.url).pathname;
const CSP = [
  "default-src 'none'",
  "script-src 'self' 'unsafe-inline'", // the test pages' own navigation script
  'connect-src \'self\' raw.githubusercontent.com api.github.com',
  'frame-src viewscreen.githubusercontent.com notebooks.githubusercontent.com',
  'media-src github.com user-images.githubusercontent.com github.githubassets.com',
  "style-src 'unsafe-inline'",
  "img-src 'self' data:",
].join('; ');
const FILES = {
  'audio/hello.mp3': 'hello.mp3', 'audio/tone.wav': 'tone.wav', 'video/clip.webm': 'clip.webm', 'video/showcase.webm': 'showcase.webm',
  'video/clip.mkv': 'clip.mkv', 'media/clip.mkv': 'clip.mkv', 'media/clip.webm': 'clip.webm', 'media/hello.mp3': 'hello.mp3', 'media/tone.wav': 'tone.wav', 'media/showcase.webm': 'showcase.webm', 'media/interview.mp3': 'hello.mp3', 'audio/recording': 'hello.mp3', 'audio/lfs-take.mp3': 'hello.mp3', 'docs/data.bin': '../../package.json', 'audio/nostream.wav': 'tone.wav',
};
const LFS = new Set(['audio/lfs-take.mp3']); // served from media.githubusercontent.com
const NOSTREAM = new Set(['audio/nostream.wav']); // the raw host refuses to stream this one
const RELEASES = { 'v1/take.mp3': 'hello.mp3', 'v1/demo.webm': 'clip.webm' };
const GISTS = { 'song.mp3': 'hello.mp3' };
// The hosts the tests map to this server.
export const HOSTS = ['github.com', 'raw.githubusercontent.com', 'media.githubusercontent.com', 'release-assets.githubusercontent.com',
  'gist.github.com', 'gist.githubusercontent.com'];
// Content types as GitHub's raw host sends them.
const TYPES = { mp3: 'audio/mpeg', wav: 'audio/wav', webm: 'video/webm', mkv: 'video/matroska', m4a: 'audio/mp4', ogg: 'audio/ogg' };
const typeOf = (path) => TYPES[(path.split('.').pop() || '').toLowerCase()] || 'application/octet-stream';
// Sends a file, answering byte-range requests.
function sendFile(req, res, body, headers) {
  const range = /^bytes=(\d+)-(\d*)$/.exec(req.headers.range || '');
  if (range) {
    const start = Number(range[1]), end = Math.min(body.length - 1, range[2] ? Number(range[2]) : body.length - 1);
    res.writeHead(206, { ...headers, 'accept-ranges': 'bytes', 'content-range': `bytes ${start}-${end}/${body.length}`, 'content-length': end - start + 1 });
    return res.end(body.subarray(start, end + 1));
  }
  res.writeHead(200, { ...headers, 'accept-ranges': 'bytes', 'content-length': body.length });
  return res.end(body);
}
const TOKEN = 'T0KEN';

// Colour variables named like GitHub's own (RepoPlay reads these to match the theme).
const THEMES = {
  light: '--bgColor-default:#ffffff;--bgColor-muted:#f6f8fa;--bgColor-neutral-muted:#eff2f5;--fgColor-default:#1f2328;--fgColor-muted:#59636e;--fgColor-accent:#0969da;--fgColor-danger:#d1242f;--borderColor-default:#d1d9e0;--button-primary-bgColor-rest:#1f883d;--button-primary-fgColor-rest:#ffffff;--focus-outlineColor:#0969da;',
  // GitHub dark, as if its colour variables had other names: RepoPlay must still turn dark.
  // No colours at all (as when GitHub's stylesheet fails to load): a plain white page.
  unstyled: '',
  'dark-novars': '--bgColor-default:#0d1117;--fgColor-default:#f0f6fc;',
  dark: '--bgColor-default:#0d1117;--bgColor-muted:#151b23;--bgColor-neutral-muted:#262c36;--fgColor-default:#f0f6fc;--fgColor-muted:#9198a1;--fgColor-accent:#4493f8;--fgColor-danger:#f85149;--borderColor-default:#3d444d;--button-primary-bgColor-rest:#238636;--button-primary-fgColor-rest:#ffffff;--focus-outlineColor:#1f6feb;',
};
const STYLE = `
  body { margin: 0; font: 14px/1.5 -apple-system, BlinkMacSystemFont, "Segoe UI", "Noto Sans", Helvetica, Arial, sans-serif;
    background: var(--bgColor-default); color: var(--fgColor-default); }
  header { display: flex; align-items: center; gap: 8px; height: 56px; padding: 0 24px; background: var(--bgColor-muted);
    border-bottom: 1px solid var(--borderColor-default); }
  header a { color: var(--fgColor-default); font-weight: 600; text-decoration: none; }
  #repo-content-pjax-container { max-width: 1012px; margin: 24px auto; padding: 0 24px; }
  /* GitHub's file view: the header bar (file name, Raw, Copy, Download) is drawn absolutely inside a
     zero-height sticky element, and the content below keeps clear of it with a 46px top margin. */
  .blobContainer { position: relative; display: flow-root; } /* a flex item on GitHub: margins stay inside */
  #repos-sticky-header { position: sticky; top: 0; z-index: 4; height: 0; }
  .rp-mock-headerbar { position: absolute; top: 0; left: 0; right: 0; height: 46px; box-sizing: border-box; display: flex;
    align-items: center; justify-content: space-between; padding: 8px 16px; font-size: 14px; font-weight: 600;
    background: var(--bgColor-muted); border: 1px solid var(--borderColor-default); border-radius: 6px 6px 0 0; }
  .rp-mock-headerbar .muted { font-weight: 400; font-size: 12px; }
  .blobContentSection { margin-top: 46px; }
  #content { border: 1px solid var(--borderColor-default); border-top: 0; border-radius: 0 0 6px 6px; padding: 16px 32px; }
  #content h1 { font-size: 24px; margin: 8px 0 16px; padding-bottom: 8px; border-bottom: 1px solid var(--borderColor-default); }
  #content ul { padding-left: 2em; } #content li { margin: 4px 0; }
  a { color: var(--fgColor-accent); text-decoration: none; } a:hover { text-decoration: underline; }
  .muted { color: var(--fgColor-muted); }
  /* GitHub's folder listing: a table of fixed-height rows. Each file name is there twice, one cell
     for narrow windows and one for wide ones, and only one is shown. Content taller than a row
     spills over the rows below it instead of making the row taller. */
  .rp-dir { width: 100%; border-collapse: collapse; }
  .rp-dir .react-directory-row-name-cell-large-screen { width: 65%; }
  .rp-dir td { border-top: 1px solid var(--borderColor-default); padding: 0 16px; height: 40px; vertical-align: top; }
  .rp-dir .react-directory-row-name-cell-small-screen { display: none; }
  .react-directory-filename-column { display: flex; align-items: center; gap: 8px; height: 40px; }
  .react-directory-truncate { white-space: nowrap; }
  .rp-dir .commit { color: var(--fgColor-muted); line-height: 40px; white-space: nowrap; }`;

const page = (title, body, theme = 'light') => `<!doctype html><html data-color-mode="${theme}" style="${THEMES[theme]}"><head><meta charset="utf-8"><title>${title}</title><style>${STYLE}</style></head>
<body><header><a href="/me/private">me / private</a><span class="muted">test repository</span></header><main id="js-repo-pjax-container"><div id="repo-content-pjax-container">
<div class="container blobContainer"><div id="repos-sticky-header" class="react-blob-view-header-sticky"><div class="rp-mock-headerbar"><span data-testid="breadcrumbs-filename">${title}</span><span class="muted">Raw · Copy · Download</span></div></div>
<div class="blobContentWrapper"><section class="blobContentSection"><div id="content">${body}</div></section></div></div></div></main>
<script>
  // GitHub swaps page content without a full load; the tests use this to do the same.
  window.softNavigate = (url, title, html) => { history.pushState({}, '', url); document.querySelector('[data-testid=breadcrumbs-filename]').textContent = title; document.getElementById('content').innerHTML = html; };
</script></body></html>`;

// GitHub's "not found" page has no repository or file header.
const NOT_FOUND = '<!doctype html><html><head><meta charset="utf-8"><title>Page not found</title></head><body><main><h1>404</h1><p>This is not the web page you are looking for.</p></main></body></html>';

function cert(dir) {
  mkdirSync(dir, { recursive: true });
  const key = join(dir, 'key.pem'), crt = join(dir, 'cert.pem');
  if (!existsSync(crt)) {
    execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-keyout', key, '-out', crt, '-days', '2',
      '-subj', '/CN=github.com', '-addext', 'subjectAltName=' + HOSTS.map((h) => 'DNS:' + h).join(',')], { stdio: 'ignore' });
  }
  return { key: readFileSync(key), cert: readFileSync(crt) };
}

export function startMock(port, certDir) {
  const seen = [];
  const server = createServer(cert(certDir), (req, res) => {
    const host = (req.headers.host || '').split(':')[0];
    const url = new URL(req.url, `https://${host}`);
    seen.push(`${host}${url.pathname}`);
    const signedIn = /(?:^|;\s*)user_session=ok/.test(req.headers.cookie || '');
    // The raw host (and, for Git LFS files, the media host): any origin may read, with a token.
    const fileHost = host === 'raw.githubusercontent.com' ? /^\/me\/private\/main\/(.+)$/ : host === 'media.githubusercontent.com' ? /^\/media\/me\/private\/main\/(.+)$/ : null;
    if (fileHost) {
      const m = fileHost.exec(url.pathname);
      const path = m && m[1];
      const ok = path && FILES[path] && url.searchParams.get('token') === TOKEN && LFS.has(path) === (host === 'media.githubusercontent.com');
      if (!ok) { res.writeHead(404, { 'access-control-allow-origin': '*' }); return res.end('404: Not Found'); }
      if (NOSTREAM.has(path) && /^(audio|video)$/.test(req.headers['sec-fetch-dest'] || '')) { res.writeHead(403); return res.end('no'); }
      return sendFile(req, res, readFileSync(join(FIX, FILES[path])), { 'content-type': typeOf(path), 'x-content-type-options': 'nosniff',
        'access-control-allow-origin': '*', 'content-security-policy': "default-src 'none'; style-src 'unsafe-inline'; sandbox" });
    }
    // Release files: a signed address, no access-control-allow-origin.
    if (host === 'release-assets.githubusercontent.com') {
      const m = /^\/github-production-release-asset\/(.+)$/.exec(url.pathname);
      if (!m || !RELEASES[m[1]] || url.searchParams.get('sig') !== 'OK') { res.writeHead(403); return res.end('expired'); }
      return sendFile(req, res, readFileSync(join(FIX, RELEASES[m[1]])), { 'content-type': 'application/octet-stream', 'x-content-type-options': 'nosniff',
        'content-disposition': 'attachment' });
    }
    // Gist raw files: public, and (worst case) no access-control-allow-origin.
    if (host === 'gist.githubusercontent.com') {
      const m = /^\/me\/0123abcd\/raw\/(?:[0-9a-f]+\/)?(.+)$/.exec(url.pathname);
      if (!m || !GISTS[m[1]]) { res.writeHead(404); return res.end('404'); }
      return sendFile(req, res, readFileSync(join(FIX, GISTS[m[1]])), { 'content-type': typeOf(m[1]), 'x-content-type-options': 'nosniff' });
    }
    if (host === 'gist.github.com') {
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'content-security-policy': CSP });
      return res.end(page('song.mp3', `<p>A gist with a recording: <a id="g-song" href="https://gist.githubusercontent.com/me/0123abcd/raw/9f8e7d/song.mp3">Raw</a> song.mp3</p>`));
    }
    if (host !== 'github.com') { res.writeHead(404); return res.end(); }
    if (url.pathname === '/login') { res.writeHead(200, { 'set-cookie': 'user_session=ok; Path=/; Secure; HttpOnly; SameSite=Lax', 'content-type': 'text/html' }); return res.end('signed in'); }
    // Like GitHub, a private repository looks like it does not exist unless you are signed in.
    if (!signedIn) { res.writeHead(404, { 'content-type': 'text/html', 'content-security-policy': CSP }); return res.end(NOT_FOUND); }
    const rel = /^\/me\/private\/releases\/download\/(.+)$/.exec(url.pathname);
    if (rel) {
      if (!RELEASES[rel[1]]) { res.writeHead(404); return res.end('Not Found'); }
      res.writeHead(302, { location: `https://release-assets.githubusercontent.com/github-production-release-asset/${rel[1]}?sig=OK` });
      return res.end();
    }
    if (url.pathname === '/me/private/releases') {
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'content-security-policy': CSP });
      return res.end(page('Releases', `<h2>v1</h2><ul><li><a id="r-mp3" href="/me/private/releases/download/v1/take.mp3">take.mp3</a></li><li><a id="r-webm" href="/me/private/releases/download/v1/demo.webm">demo.webm</a></li></ul>`));
    }
    const raw = /^\/me\/private\/raw\/main\/(.+)$/.exec(url.pathname);
    if (raw) {
      const to = LFS.has(raw[1]) ? `https://media.githubusercontent.com/media/me/private/main/${raw[1]}` : `https://raw.githubusercontent.com/me/private/main/${raw[1]}`;
      res.writeHead(302, { location: `${to}?token=${TOKEN}` });
      return res.end();
    }
    const tree = /^\/me\/private\/tree\/main\/(media)$/.exec(url.pathname);
    if (tree) {
      const files = ['clip.mkv', 'clip.webm', 'hello.mp3', 'interview.mp3', 'notes.md', 'showcase.webm', 'tone.wav'];
      const cell = (f, size, span) => `<td class="react-directory-row-name-cell-${size}-screen" colspan="${span}"><div class="react-directory-filename-column"><span class="muted">▫</span><div class="overflow-hidden"><div class="react-directory-filename-cell"><div class="react-directory-truncate"><a class="Link--primary" title="${f}" aria-label="${f}, (File)" href="/me/private/blob/main/media/${f}">${f}</a></div></div></div></div></td>`;
      const rows = files.map((f, i) => `<tr class="react-directory-row" id="folder-row-${i}" data-file="${f}">${cell(f, 'small', 2)}${cell(f, 'large', 1)}<td class="commit">Add takes</td></tr>`).join('');
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'content-security-policy': CSP });
      return res.end(page(tree[1], `<table class="rp-dir" aria-labelledby="folders-and-files"><tbody>${rows}</tbody></table>`, THEMES[url.searchParams.get('theme')] ? url.searchParams.get('theme') : 'light'));
    }
    const blob = /^\/me\/private\/blob\/main\/(.+)$/.exec(url.pathname);
    if (blob) {
      const body = blob[1] === 'README.md'
        ? `<article><h1>Recordings to review</h1><p>New takes for this week. Play each one here before approving.</p><ul>
            <li><a id="l-mp3" href="/me/private/blob/main/audio/hello.mp3">hello.mp3</a></li>
            <li><a id="l-wav" href="https://github.com/me/private/raw/main/audio/tone.wav">tone.wav</a></li>
            <li><a id="l-webm" href="/me/private/blob/main/video/clip.webm">clip.webm</a></li>
            <li><a id="l-md" href="/me/private/blob/main/docs/notes.md">notes.md</a></li>
            <li><a id="l-gone" href="/me/private/blob/main/audio/missing.mp3">missing.mp3</a></li>
            <li><a id="l-mkv" href="/me/private/blob/main/video/clip.mkv">clip.mkv</a> (screen capture)</li>
            <li><a id="l-lfs" href="/me/private/blob/main/audio/lfs-take.mp3">lfs-take.mp3</a> (Git LFS)</li>
            <li><a id="l-rawhost" href="https://raw.githubusercontent.com/me/private/main/audio/tone.wav?token=${TOKEN}">raw link to tone.wav</a></li>
            <li><a id="l-expired" href="https://raw.githubusercontent.com/me/private/main/audio/tone.wav?token=OLD">expired raw link</a></li>
            <li><a id="l-rec" href="/me/private/blob/main/audio/recording">recording</a> (no extension)</li>
          </ul></article>`
        : `<p class="muted">View raw</p>`;
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'content-security-policy': CSP });
      return res.end(page(blob[1].split('/').pop(), body, THEMES[url.searchParams.get('theme')] ? url.searchParams.get('theme') : 'light'));
    }
    res.writeHead(404, { 'content-type': 'text/html', 'content-security-policy': CSP }); res.end(NOT_FOUND);
  });
  return new Promise((resolve) => server.listen(port, '127.0.0.1', () => resolve({ server, seen })));
}
