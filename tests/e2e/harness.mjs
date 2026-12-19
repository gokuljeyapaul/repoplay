// Starts the GitHub stand-in and a real Chromium with RepoPlay loaded.
// Shared by the browser tests, the demo video and the store images.
import { chromium } from '@playwright/test';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { startMock } from './mock-github.mjs';

export const EXT = new URL('../../extension/', import.meta.url).pathname;

export async function launch(port, options = {}) {
  const mock = await startMock(port, join(tmpdir(), 'repoplay-cert-2'));
  const context = await chromium.launchPersistentContext(mkdtempSync(join(tmpdir(), 'repoplay-')), {
    channel: 'chromium',
    args: [
      `--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`,
      `--host-rules=MAP github.com 127.0.0.1:${port}, MAP raw.githubusercontent.com 127.0.0.1:${port}, MAP media.githubusercontent.com 127.0.0.1:${port}`,
      '--ignore-certificate-errors', '--no-proxy-server',
      // Chrome's default rule for sound. (Automated Chromium still lets sound start without a
      // click, so the tests cannot prove that rule; see docs/evidence/1.0.0/summary.json.)
      '--autoplay-policy=document-user-activation-required',
    ],
    ...options,
  });
  const page = context.pages()[0] ?? (await context.newPage());
  const close = async () => { await context.close(); mock.server.close(); };
  return { mock, context, page, close };
}

// For the demo video and store images: a caption bar along the bottom, and optional zoom.
export async function dress(page, caption, { zoom = 1 } = {}) {
  await page.evaluate(([caption, zoom]) => {
    document.documentElement.style.zoom = zoom;
    if (!document.getElementById('demo-style')) {
      const s = document.createElement('style');
      s.id = 'demo-style';
      s.textContent = `
        #demo-caption { position: fixed; left: 0; right: 0; bottom: 0; padding: 18px 32px; font: 500 22px/1.4 system-ui, sans-serif;
          background: #0d1117; color: #fff; z-index: 99999; pointer-events: none; }
        #demo-caption:empty { display: none; }
        body:has(#demo-caption:not(:empty)) { padding-bottom: 90px; }`;
      document.head.append(s);
    }
    let c = document.getElementById('demo-caption');
    if (!c) { c = document.createElement('div'); c.id = 'demo-caption'; document.body.append(c); }
    c.textContent = caption || '';
  }, [caption, zoom]);
}

// Waits until the nth RepoPlay player is ready and its frame has stopped changing size.
export async function playerReady(page, nth = 0) {
  const player = page.frameLocator('iframe.repoplay-frame').nth(nth);
  await player.locator('#play:not([disabled])').waitFor({ timeout: 15000 });
  const frame = page.locator('iframe.repoplay-frame').nth(nth);
  let last = -1;
  for (let i = 0; i < 40; i++) {
    const h = await frame.evaluate((f) => f.getBoundingClientRect().height);
    if (h === last) break;
    last = h;
    await page.waitForTimeout(100);
  }
  return player;
}

// Waits until the nth inline audio control (the small one that replaces a Play button) has its sound.
export async function miniReady(page, nth = 0) {
  const mini = page.frameLocator('iframe.repoplay-mini').nth(nth);
  await mini.locator('#pill[data-state="ready"]').waitFor({ timeout: 15000 });
  return mini;
}
