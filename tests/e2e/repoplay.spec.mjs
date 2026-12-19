import { test as base, expect } from '@playwright/test';
import { launch, playerReady } from './harness.mjs';

const PORT = 8443 + Number(process.env.TEST_PARALLEL_INDEX ?? 0);

// A real Chromium with RepoPlay loaded, talking to the local stand-in for GitHub.
const test = base.extend({
  run: async ({}, use) => {
    const run = await launch(PORT);
    run.context.requests = [];
    run.context.on('request', (r) => run.context.requests.push(new URL(r.url())));
    await use(run);
    await run.close();
  },
  context: async ({ run }, use) => use(run.context),
  page: async ({ run }, use) => use(run.page),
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
  // mp3, wav, webm, missing, mkv, LFS, raw link, expired raw link; not notes.md, not the
  // extensionless file (that one is recognised only on its own page).
  await expect(page.locator('.repoplay-play')).toHaveCount(8);
  await expect(page.locator('#l-md + .repoplay-play')).toHaveCount(0);
  await expect(page.locator('#l-rec + .repoplay-play')).toHaveCount(0);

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
  for (const id of ['#l-mp3', '#l-wav', '#l-webm', '#l-lfs']) await page.locator(`${id} + .repoplay-play`).click();
  await expect(page.locator('iframe.repoplay-frame')).toHaveCount(4);
  await playerReady(page, 3);
  const hosts = new Set(context.requests.filter((u) => u.protocol.startsWith('http')).map((u) => u.hostname));
  expect([...hosts].sort()).toEqual(['github.com', 'media.githubusercontent.com', 'raw.githubusercontent.com']);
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

// ---- The player's own controls, theme and accessibility ----



test('its own controls play, pause, change speed, mute and seek', async ({ page }) => {
  await signIn(page);
  await page.goto('https://github.com/me/private/blob/main/README.md');
  await page.locator('#l-wav + .repoplay-play').click();
  const f = await playerReady(page);
  const audio = f.locator('audio');
  const play = f.locator('#play');
  await expect(f.locator('#name')).toHaveText('tone.wav');
  await expect(f.locator('#meta')).toHaveText(/WAV · \d+ KB/);
  await expect(f.locator('#time')).toHaveText('0:00.0 / 0:01.0');

  await play.click();
  await expect(play).toHaveAttribute('aria-pressed', 'true');
  await expect(play).toHaveAttribute('aria-label', 'Pause tone.wav');
  await expect.poll(() => audio.evaluate((a) => a.currentTime)).toBeGreaterThan(0);
  await play.click();
  await expect(play).toHaveAttribute('aria-label', 'Play tone.wav');
  expect(await audio.evaluate((a) => a.paused)).toBe(true);

  await f.locator('#speed').click();
  await expect(f.locator('#speed')).toHaveText('1.5×');
  expect(await audio.evaluate((a) => a.playbackRate)).toBe(1.5);
  await f.locator('#mute').click();
  await expect(f.locator('#mute')).toHaveAttribute('aria-label', 'Unmute');
  expect(await audio.evaluate((a) => a.muted)).toBe(true);

  await f.locator('#seek').focus();
  await page.keyboard.press('End');
  await expect.poll(() => audio.evaluate((a) => a.currentTime / a.duration)).toBeGreaterThan(0.95);
});

test('works from the keyboard', async ({ page }) => {
  await signIn(page);
  await page.goto('https://github.com/me/private/blob/main/README.md');
  const btn = page.locator('#l-wav + .repoplay-play');
  await btn.focus();
  await page.keyboard.press('Enter');
  await expect(btn).toHaveAttribute('aria-expanded', 'true');
  await expect(btn).toHaveText('Close');
  const f = await playerReady(page);
  await page.keyboard.press('Tab'); // from the button into its player
  await expect(f.locator('#play')).toBeFocused();
  expect(await f.locator('#play').evaluate((b) => getComputedStyle(b).outlineStyle)).toBe('solid');
  await page.keyboard.press('k');
  await expect(f.locator('#play')).toHaveAttribute('aria-pressed', 'true');
});

test('takes its colours from the GitHub theme, light or dark', async ({ page }) => {
  await signIn(page);
  for (const [theme, bg, fg] of [['light', 'rgb(246, 248, 250)', 'rgb(31, 35, 40)'], ['dark', 'rgb(21, 27, 35)', 'rgb(240, 246, 252)']]) {
    await page.goto(`https://github.com/me/private/blob/main/audio/hello.mp3?theme=${theme}`);
    const f = await playerReady(page);
    expect(await f.locator('#card').evaluate((c) => getComputedStyle(c).backgroundColor)).toBe(bg);
    expect(await f.locator('#name').evaluate((c) => getComputedStyle(c).color)).toBe(fg);
  }
});

test('each frame is sized to its player, and video keeps its shape', async ({ page }) => {
  await signIn(page);
  await page.goto('https://github.com/me/private/blob/main/README.md');
  await page.locator('#l-wav + .repoplay-play').click();
  await page.locator('#l-webm + .repoplay-play').click();
  await playerReady(page, 0); await playerReady(page, 1);
  const frames = page.locator('iframe.repoplay-frame');
  for (const i of [0, 1]) {
    const card = await frame(page, i).locator('#card').evaluate((c) => c.getBoundingClientRect().height);
    await expect.poll(() => frames.nth(i).evaluate((f) => f.getBoundingClientRect().height)).toBe(Math.ceil(card));
  }
  // The 64×64 test clip shows at most twice its size, not stretched to the page.
  const v = await frame(page, 1).locator('video').evaluate((v) => v.getBoundingClientRect().height);
  expect(v).toBeLessThanOrEqual(128);
});

// WCAG 2.2 AA: text contrast at least 4.5:1, click targets at least 24×24 px.
const AUDIT = () => {
  const rgb = (c) => (c.match(/[\d.]+/g) || []).slice(0, 3).map(Number);
  const lum = ([r, g, b]) => [r, g, b].map((v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; })
    .reduce((s, v, i) => s + v * [0.2126, 0.7152, 0.0722][i], 0);
  const ratio = (a, b) => { const [x, y] = [lum(rgb(a)), lum(rgb(b))].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
  const bgOf = (el) => { for (; el; el = el.parentElement) { const c = getComputedStyle(el).backgroundColor; if (!/rgba\(.*, 0\)|transparent/.test(c)) return c; } return 'rgb(255, 255, 255)'; };
  const problems = [];
  for (const el of document.querySelectorAll('.name, .meta, .time, .status, .tool, .repoplay-play')) {
    const box = el.getBoundingClientRect();
    if (!box.width || getComputedStyle(el).visibility === 'hidden' || !el.textContent.trim()) continue;
    const r = ratio(getComputedStyle(el).color, bgOf(el));
    if (r < 4.5) problems.push(`${el.className || el.id} "${el.textContent.trim()}" contrast ${r.toFixed(2)}`);
  }
  for (const el of document.querySelectorAll('button, input')) {
    const box = el.getBoundingClientRect();
    if (box.width && getComputedStyle(el).visibility !== 'hidden' && (box.width < 24 || box.height < 24))
      problems.push(`${el.id || el.className} target ${box.width}×${box.height}`);
  }
  return problems;
};

for (const theme of ['light', 'dark']) {
  test(`meets contrast and target sizes (${theme})`, async ({ page }) => {
    await signIn(page);
    await page.goto(`https://github.com/me/private/blob/main/README.md?theme=${theme}`);
    for (const id of ['#l-wav', '#l-webm', '#l-gone']) await page.locator(`${id} + .repoplay-play`).click();
    await playerReady(page, 0); await playerReady(page, 1);
    await expect(frame(page, 2).locator('[role=status]')).toContainText(/couldn.t load/i);
    expect(await page.evaluate(AUDIT)).toEqual([]);
    const players = page.frames().filter((x) => x.url().startsWith('chrome-extension:'));
    expect(players).toHaveLength(3);
    for (const f of players) expect(await f.evaluate(AUDIT)).toEqual([]);
  });
}

// ---- More places and formats ----

test('plays Git LFS files, which GitHub serves from another host', async ({ page }) => {
  await signIn(page);
  await page.goto('https://github.com/me/private/blob/main/README.md');
  await page.locator('#l-lfs + .repoplay-play').click();
  const f = await playerReady(page);
  await expect(f.locator('#meta')).toHaveText('MP3 · 6 KB');
  await page.goto('https://github.com/me/private/blob/main/audio/lfs-take.mp3');
  await expect((await playerReady(page)).locator('#name')).toHaveText('lfs-take.mp3');
});

test('plays direct raw.githubusercontent.com links, and says when one has expired', async ({ page }) => {
  await signIn(page);
  await page.goto('https://github.com/me/private/blob/main/README.md');
  await page.locator('#l-rawhost + .repoplay-play').click();
  await expect((await playerReady(page)).locator('#name')).toHaveText('tone.wav');
  await page.locator('#l-expired + .repoplay-play').click();
  await expect(frame(page, 1).locator('[role=status]')).toContainText(/not found, or the link has expired/);
});

test('plays Matroska video', async ({ page }) => {
  await signIn(page);
  await page.goto('https://github.com/me/private/blob/main/README.md');
  await page.locator('#l-mkv + .repoplay-play').click();
  const f = await playerReady(page);
  await expect.poll(() => f.locator('video').evaluate((v) => v.videoWidth)).toBe(64);
  await expect(f.locator('#meta')).toHaveText(/^MKV · /);
});

test('recognises a media file with no extension from its first bytes, on its own page', async ({ page }) => {
  await signIn(page);
  await page.goto('https://github.com/me/private/blob/main/audio/recording');
  const f = await playerReady(page);
  await expect(f.locator('#name')).toHaveText('recording');
  await expect(f.locator('#meta')).toHaveText('MP3 · 6 KB');
  // A non-media file under a generic name gets no player.
  await page.goto('https://github.com/me/private/blob/main/docs/data.bin');
  await page.waitForTimeout(800);
  await expect(page.locator('iframe.repoplay-frame')).toHaveCount(0);
});

test('turns dark on a dark GitHub page even if GitHub renamed its colour variables', async ({ page }) => {
  await signIn(page);
  await page.goto('https://github.com/me/private/blob/main/audio/hello.mp3?theme=dark-novars');
  const f = await playerReady(page);
  expect(await f.locator('#card').evaluate((c) => getComputedStyle(c).backgroundColor)).toBe('rgb(21, 27, 35)');
  expect(await page.evaluate(AUDIT)).toEqual([]);
  const player = page.frames().find((x) => x.url().startsWith('chrome-extension:'));
  expect(await player.evaluate(AUDIT)).toEqual([]);
});

test('stays light on a page with no background colour (found on real GitHub without its stylesheet)', async ({ page }) => {
  await signIn(page);
  await page.goto('https://github.com/me/private/blob/main/audio/hello.mp3?theme=unstyled');
  const f = await playerReady(page);
  expect(await f.locator('#card').evaluate((c) => getComputedStyle(c).backgroundColor)).toBe('rgb(246, 248, 250)');
});

test('an inline player goes below the rest of the line, not in the middle of it', async ({ page }) => {
  await signIn(page);
  await page.goto('https://github.com/me/private/blob/main/README.md');
  await page.locator('#l-lfs + .repoplay-play').click();
  const li = page.locator('li', { has: page.locator('#l-lfs') });
  const order = await li.evaluate((li) => [...li.childNodes].map((n) => n.nodeType === 3 ? n.textContent.trim() : n.className || n.tagName).filter(Boolean));
  expect(order.at(-1)).toBe('repoplay repoplay-inline');
  expect(order.slice(-2)).toEqual(['(Git LFS)', 'repoplay repoplay-inline']);
});

test('the file page player sits below GitHub\'s file header, with nothing over its Play button', async ({ page }) => {
  await signIn(page);
  await page.goto('https://github.com/me/private/blob/main/audio/hello.mp3');
  await playerReady(page, 0);
  await page.evaluate(() => window.scrollTo(0, 0));
  const r = await page.evaluate(() => {
    const bar = document.querySelector('#repos-sticky-header').lastElementChild.getBoundingClientRect();
    const frame = document.querySelector('.repoplay-page iframe').getBoundingClientRect();
    const hit = document.elementFromPoint(frame.x + 30, frame.y + frame.height / 2);
    return { barBottom: bar.bottom, frameTop: frame.top, hit: hit && hit.className };
  });
  expect(r.frameTop).toBeGreaterThanOrEqual(r.barBottom + 8);
  expect(r.hit).toContain('repoplay-frame');
});
