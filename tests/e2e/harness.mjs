// Starts the GitHub stand-in and a real Chromium with RepoPlay loaded.
// Shared by the browser tests, the demo video and the store images.
import { chromium } from '@playwright/test';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { startMock } from './mock-github.mjs';

export const EXT = new URL('../../extension/', import.meta.url).pathname;

export async function launch(port, options = {}) {
  const mock = await startMock(port, join(tmpdir(), 'repoplay-cert'));
  const context = await chromium.launchPersistentContext(mkdtempSync(join(tmpdir(), 'repoplay-')), {
    channel: 'chromium',
    args: [
      `--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`,
      `--host-rules=MAP github.com 127.0.0.1:${port}, MAP raw.githubusercontent.com 127.0.0.1:${port}`,
      '--ignore-certificate-errors', '--no-proxy-server', '--autoplay-policy=no-user-gesture-required',
    ],
    ...options,
  });
  const page = context.pages()[0] ?? (await context.newPage());
  const close = async () => { await context.close(); mock.server.close(); };
  return { mock, context, page, close };
}

// The stand-in pages are bare HTML. For the demo video and store images, give them
// plain readable styling (not GitHub's look) and an optional caption bar.
export async function dress(page, caption, { zoom = 1 } = {}) {
  await page.evaluate(([caption, zoom]) => {
    document.documentElement.style.zoom = zoom;
    const home = document.querySelector('header a');
    if (home) home.textContent = 'me / private  (test repository)';
    let s = document.getElementById('demo-style');
    if (!s) {
      s = document.createElement('style');
      s.id = 'demo-style';
      s.textContent = `
        body { font: 16px/1.5 system-ui, sans-serif; margin: 0; color: #1f2328; background: #fff; }
        header { padding: 14px 32px; background: #f6f8fa; border-bottom: 1px solid #d1d9e0; }
        header a { color: #1f2328; font-weight: 600; text-decoration: none; }
        #repo-content-pjax-container { max-width: 980px; margin: 24px auto; padding: 0 32px; }
        #repos-sticky-header { font-weight: 600; font-size: 18px; padding: 8px 0 12px; }
        #content { border: 1px solid #d1d9e0; border-radius: 6px; padding: 16px 24px; }
        a { color: #0969da; } li { margin: 6px 0; }
        main > h1 { text-align: center; margin-top: 120px; }
        main > p { text-align: center; }
        #demo-caption { position: fixed; left: 0; right: 0; bottom: 0; padding: 18px 32px; font-size: 22px;
          background: #0d1117; color: #fff; z-index: 99999; pointer-events: none; }
        body:has(#demo-caption:not(:empty)) { padding-bottom: 90px; }
        #demo-caption:empty { display: none; }`;
      document.head.append(s);
    }
    let c = document.getElementById('demo-caption');
    if (!c) { c = document.createElement('div'); c.id = 'demo-caption'; document.body.append(c); }
    c.textContent = caption || '';
  }, [caption, zoom]);
}
