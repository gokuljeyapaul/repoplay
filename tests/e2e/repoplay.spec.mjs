import { test as base, chromium, expect } from '@playwright/test';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { startMock } from './mock-github.mjs';

const EXT = new URL('../../extension/', import.meta.url).pathname;
const PORT = 8443 + Number(process.env.TEST_PARALLEL_INDEX ?? 0);

// A real Chromium with RepoPlay loaded, talking to the local stand-in for GitHub.
const test = base.extend({
  mock: async ({}, use) => {
    const m = await startMock(PORT, join(tmpdir(), 'repoplay-cert'));
    await use(m);
    m.server.close();
  },
  context: async ({ mock }, use) => {
    const ctx = await chromium.launchPersistentContext(mkdtempSync(join(tmpdir(), 'repoplay-')), {
      channel: 'chromium',
      args: [
        `--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`,
        `--host-rules=MAP github.com 127.0.0.1:${PORT}, MAP raw.githubusercontent.com 127.0.0.1:${PORT}`,
        '--ignore-certificate-errors', '--no-proxy-server', '--autoplay-policy=no-user-gesture-required',
      ],
    });
    const requests = [];
    ctx.on('request', (r) => requests.push(new URL(r.url())));
    ctx.requests = requests;
    await use(ctx);
    await ctx.close();
  },
  page: async ({ context }, use) => {
    const page = context.pages()[0] ?? (await context.newPage());
    await use(page);
  },
});

const signIn = (page) => page.goto('https://github.com/login');
const frame = (page, nth = 0) => page.frameLocator('iframe.repoplay-frame').nth(nth);

test('plays an audio file from a private repository on its file page', async ({ page }) => {
  await signIn(page);
  await page.goto('https://github.com/me/private/blob/main/audio/hello.mp3');
  const audio = frame(page).locator('audio');
  await expect(audio).toHaveAttribute('src', /^blob:chrome-extension:/);
  await expect.poll(() => audio.evaluate((a) => a.readyState)).toBeGreaterThanOrEqual(1);
  expect(await audio.evaluate((a) => a.duration)).toBeGreaterThan(0.5);
  await audio.evaluate((a) => a.play());
  await expect.poll(() => audio.evaluate((a) => a.currentTime)).toBeGreaterThan(0);
});

test('says why when the file cannot be loaded (not signed in)', async ({ page }) => {
  await page.goto('https://github.com/me/private/blob/main/audio/hello.mp3');
  // GitHub shows its own "not found" page here; RepoPlay must not pretend to play anything.
  await expect(page.locator('.repoplay')).toHaveCount(0);
});

test('adds a play button beside media links, and plays audio and video inline', async ({ page }) => {
  await signIn(page);
  await page.goto('https://github.com/me/private/blob/main/README.md');
  await expect(page.locator('.repoplay-play')).toHaveCount(4);
  await expect(page.locator('#l-md + .repoplay-play')).toHaveCount(0);

  await page.locator('#l-wav + .repoplay-play').click();
  const wav = frame(page).locator('audio');
  await expect.poll(() => wav.evaluate((a) => a.readyState)).toBeGreaterThanOrEqual(1);
  expect(await wav.evaluate((a) => a.duration)).toBeGreaterThan(0.9);

  await page.locator('#l-webm + .repoplay-play').click();
  const video = frame(page, 1).locator('video');
  await expect.poll(() => video.evaluate((v) => v.videoWidth)).toBe(64);

  // Pressing the button again closes that player.
  await page.locator('#l-wav + .repoplay-play').click();
  await expect(page.locator('iframe.repoplay-frame')).toHaveCount(1);
});

test('explains a missing file instead of failing silently', async ({ page }) => {
  await signIn(page);
  await page.goto('https://github.com/me/private/blob/main/README.md');
  await page.locator('#l-gone + .repoplay-play').click();
  await expect(frame(page).locator('[role=status]')).toContainText(/couldn.t load/i);
});

test('works after GitHub swaps the page without reloading it', async ({ page }) => {
  await signIn(page);
  await page.goto('https://github.com/me/private/blob/main/docs/notes.md');
  await expect(page.locator('iframe.repoplay-frame')).toHaveCount(0);
  await page.evaluate(() => window.softNavigate('/me/private/blob/main/audio/hello.mp3', 'hello.mp3', '<p>View raw</p>'));
  const audio = frame(page).locator('audio');
  await expect.poll(() => audio.evaluate((a) => a.readyState)).toBeGreaterThanOrEqual(1);
  // And it goes away when you move on to a file that is not media.
  await page.evaluate(() => window.softNavigate('/me/private/blob/main/docs/notes.md', 'notes.md', '<p>text</p>'));
  await expect(page.locator('iframe.repoplay-frame')).toHaveCount(0);
});

test('talks to GitHub only', async ({ page, context }) => {
  await signIn(page);
  await page.goto('https://github.com/me/private/blob/main/README.md');
  for (const id of ['#l-mp3', '#l-wav', '#l-webm']) await page.locator(`${id} + .repoplay-play`).click();
  await expect(page.locator('iframe.repoplay-frame')).toHaveCount(3);
  await page.waitForTimeout(500);
  const hosts = new Set(context.requests.filter((u) => u.protocol.startsWith('http')).map((u) => u.hostname));
  expect([...hosts].sort()).toEqual(['github.com', 'raw.githubusercontent.com']);
});

test('control: GitHub\'s page rules block a plain player, which is why RepoPlay uses its own frame', async ({ page }) => {
  await signIn(page);
  await page.goto('https://github.com/me/private/blob/main/docs/notes.md');
  const result = await page.evaluate(() => new Promise((resolve) => {
    const a = document.createElement('audio');
    a.onloadedmetadata = () => resolve('played');
    a.onerror = () => resolve('blocked');
    a.src = '/me/private/raw/main/audio/hello.mp3';
    document.body.append(a);
    setTimeout(() => resolve('timeout'), 5000);
  }));
  expect(result).toBe('blocked');
});
