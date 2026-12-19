/**
 * A stand-in for github.com and raw.githubusercontent.com, for browser tests only.
 * It behaves like GitHub where it matters:
 * - github.com pages carry GitHub's real media and frame rules (Content-Security-Policy),
 *   which block players and frames from other hosts;
 * - files in the "private" repository need a sign-in cookie;
 * - /raw/ addresses redirect to raw.githubusercontent.com with a one-time token;
 * - raw files are served as text/plain with nosniff and access-control-allow-origin: *.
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
const FILES = { 'audio/hello.mp3': 'hello.mp3', 'audio/tone.wav': 'tone.wav', 'video/clip.webm': 'clip.webm', 'video/showcase.webm': 'showcase.webm' };
const TOKEN = 'T0KEN';

// Colour variables named like GitHub's own (RepoPlay reads these to match the theme).
const THEMES = {
  light: '--bgColor-default:#ffffff;--bgColor-muted:#f6f8fa;--bgColor-neutral-muted:#eff2f5;--fgColor-default:#1f2328;--fgColor-muted:#59636e;--fgColor-accent:#0969da;--fgColor-danger:#d1242f;--borderColor-default:#d1d9e0;--button-primary-bgColor-rest:#1f883d;--button-primary-fgColor-rest:#ffffff;--focus-outlineColor:#0969da;',
  dark: '--bgColor-default:#0d1117;--bgColor-muted:#151b23;--bgColor-neutral-muted:#262c36;--fgColor-default:#f0f6fc;--fgColor-muted:#9198a1;--fgColor-accent:#4493f8;--fgColor-danger:#f85149;--borderColor-default:#3d444d;--button-primary-bgColor-rest:#238636;--button-primary-fgColor-rest:#ffffff;--focus-outlineColor:#1f6feb;',
};
const STYLE = `
  body { margin: 0; font: 14px/1.5 -apple-system, BlinkMacSystemFont, "Segoe UI", "Noto Sans", Helvetica, Arial, sans-serif;
    background: var(--bgColor-default); color: var(--fgColor-default); }
  header { display: flex; align-items: center; gap: 8px; height: 56px; padding: 0 24px; background: var(--bgColor-muted);
    border-bottom: 1px solid var(--borderColor-default); }
  header a { color: var(--fgColor-default); font-weight: 600; text-decoration: none; }
  #repo-content-pjax-container { max-width: 1012px; margin: 24px auto; padding: 0 24px; }
  #repos-sticky-header { font-size: 16px; font-weight: 600; padding: 4px 0 4px; }
  #content { border: 1px solid var(--borderColor-default); border-radius: 6px; padding: 16px 32px; }
  #content h1 { font-size: 24px; margin: 8px 0 16px; padding-bottom: 8px; border-bottom: 1px solid var(--borderColor-default); }
  #content ul { padding-left: 2em; } #content li { margin: 4px 0; }
  a { color: var(--fgColor-accent); text-decoration: none; } a:hover { text-decoration: underline; }
  .muted { color: var(--fgColor-muted); }`;

const page = (title, body, theme = 'light') => `<!doctype html><html data-color-mode="${theme}" style="${THEMES[theme]}"><head><meta charset="utf-8"><title>${title}</title><style>${STYLE}</style></head>
<body><header><a href="/me/private">me / private</a><span class="muted">test repository</span></header><main id="js-repo-pjax-container"><div id="repo-content-pjax-container">
<div id="repos-sticky-header"><span data-testid="breadcrumbs-filename">${title}</span></div><div id="content">${body}</div></div></main>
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
      '-subj', '/CN=github.com', '-addext', 'subjectAltName=DNS:github.com,DNS:raw.githubusercontent.com'], { stdio: 'ignore' });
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
    if (host === 'raw.githubusercontent.com') {
      const m = /^\/me\/private\/main\/(.+)$/.exec(url.pathname);
      if (!m || !FILES[m[1]] || url.searchParams.get('token') !== TOKEN) { res.writeHead(404, { 'access-control-allow-origin': '*' }); return res.end('404: Not Found'); }
      res.writeHead(200, { 'content-type': 'text/plain; charset=utf-8', 'x-content-type-options': 'nosniff', 'access-control-allow-origin': '*' });
      return res.end(readFileSync(join(FIX, FILES[m[1]])));
    }
    if (host !== 'github.com') { res.writeHead(404); return res.end(); }
    if (url.pathname === '/login') { res.writeHead(200, { 'set-cookie': 'user_session=ok; Path=/; Secure; HttpOnly; SameSite=Lax', 'content-type': 'text/html' }); return res.end('signed in'); }
    // Like GitHub, a private repository looks like it does not exist unless you are signed in.
    if (!signedIn) { res.writeHead(404, { 'content-type': 'text/html', 'content-security-policy': CSP }); return res.end(NOT_FOUND); }
    const raw = /^\/me\/private\/raw\/main\/(.+)$/.exec(url.pathname);
    if (raw) { res.writeHead(302, { location: `https://raw.githubusercontent.com/me/private/main/${raw[1]}?token=${TOKEN}` }); return res.end(); }
    const blob = /^\/me\/private\/blob\/main\/(.+)$/.exec(url.pathname);
    if (blob) {
      const body = blob[1] === 'README.md'
        ? `<article><h1>Recordings to review</h1><p>New takes for this week. Play each one here before approving.</p><ul>
            <li><a id="l-mp3" href="/me/private/blob/main/audio/hello.mp3">hello.mp3</a></li>
            <li><a id="l-wav" href="https://github.com/me/private/raw/main/audio/tone.wav">tone.wav</a></li>
            <li><a id="l-webm" href="/me/private/blob/main/video/clip.webm">clip.webm</a></li>
            <li><a id="l-md" href="/me/private/blob/main/docs/notes.md">notes.md</a></li>
            <li><a id="l-gone" href="/me/private/blob/main/audio/missing.mp3">missing.mp3</a></li>
          </ul></article>`
        : `<p class="muted">View raw</p>`;
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'content-security-policy': CSP });
      return res.end(page(blob[1].split('/').pop(), body, url.searchParams.get('theme') === 'dark' ? 'dark' : 'light'));
    }
    res.writeHead(404, { 'content-type': 'text/html', 'content-security-policy': CSP }); res.end(NOT_FOUND);
  });
  return new Promise((resolve) => server.listen(port, '127.0.0.1', () => resolve({ server, seen })));
}
