import { test as base, expect } from '@playwright/test';
import { statSync } from 'node:fs';
import { launch, playerReady, miniReady, PEAK } from './harness.mjs';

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
const miniFrame = (page, nth = 0) => page.frameLocator('iframe.repoplay-mini').nth(nth);

test('plays an audio file from a private repository on its file page', async ({ page }) => {
  await signIn(page);
  await page.goto('https://github.com/me/private/blob/main/audio/hello.mp3');
  const audio = frame(page).locator('audio');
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
  const wav = miniFrame(page).locator('audio');
  await expect.poll(() => wav.evaluate((a) => a.readyState)).toBeGreaterThanOrEqual(1);
  expect(await wav.evaluate((a) => a.duration)).toBeGreaterThan(0.9);

  await page.locator('#l-webm + .repoplay-play').click();
  const video = frame(page, 0).locator('video');
  await expect.poll(() => video.evaluate((v) => v.videoWidth)).toBe(64);

  // Stop closes the audio control; pressing a video's button again closes its player.
  await miniFrame(page).locator('#stop').click();
  await expect(page.locator('iframe.repoplay-mini')).toHaveCount(0);
  await page.locator('#l-webm + .repoplay-play').click();
  await expect(page.locator('iframe.repoplay-frame')).toHaveCount(0);
});

test('explains a missing file instead of failing silently', async ({ page }) => {
  await signIn(page);
  await page.goto('https://github.com/me/private/blob/main/README.md');
  await page.locator('#l-gone + .repoplay-play').click();
  await expect(miniFrame(page).locator('[role=status]')).toContainText(/couldn.t load missing\.mp3: not found, or you don.t have access/i);
  await expect(miniFrame(page).locator('#time')).toHaveText('Can’t load');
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
  await expect(page.locator('iframe.repoplay-mini')).toHaveCount(3);
  await expect(page.locator('iframe.repoplay-frame')).toHaveCount(1);
  await playerReady(page, 0); await miniReady(page, 2);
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
  await page.goto('https://github.com/me/private/blob/main/audio/tone.wav');
  const f = await playerReady(page);
  const audio = f.locator('audio');
  const play = f.locator('#play');
  await expect(f.locator('#name')).toHaveText('tone.wav');
  await expect(f.locator('#meta')).toHaveText(/WAV · \d+ KB/);
  await expect(f.locator('#time')).toHaveText('0:00.0 / 0:06.0');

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
  // Audio: Enter on Play opens the inline control and moves focus into it; Escape stops it and
  // puts focus back on Play.
  const wav = page.locator('#l-wav + .repoplay-play');
  await wav.focus();
  await page.keyboard.press('Enter');
  const mini = await miniReady(page);
  await expect.poll(() => mini.locator('#toggle, #stop').evaluateAll((b) => b.some((x) => x === document.activeElement))).toBe(true);
  await page.keyboard.press('Escape');
  await expect(page.locator('iframe.repoplay-mini')).toHaveCount(0);
  await expect(wav).toBeFocused();
  // Video: Enter opens the player below; Tab goes from the button into it.
  const btn = page.locator('#l-webm + .repoplay-play');
  await btn.focus();
  await page.keyboard.press('Enter');
  await expect(btn).toHaveAttribute('aria-expanded', 'true');
  await expect(btn).toHaveText('Close');
  const f = await playerReady(page);
  await expect(f.locator('#play')).toHaveAttribute('aria-pressed', 'true'); // it started by itself
  await page.keyboard.press('Tab');
  await expect(f.locator('#play')).toBeFocused();
  expect(await f.locator('#play').evaluate((b) => getComputedStyle(b).outlineStyle)).toBe('solid');
  await page.keyboard.press('k');
  await expect(f.locator('#play')).toHaveAttribute('aria-pressed', 'false');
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
  await page.locator('#l-webm + .repoplay-play').click();
  await page.locator('#l-mkv + .repoplay-play').click();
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
    await playerReady(page, 0); await miniReady(page, 0);
    await expect(miniFrame(page, 1).locator('[role=status]')).toContainText(/couldn.t load/i);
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
  const mini = await miniReady(page);
  await expect.poll(() => mini.locator('audio').evaluate((a) => a.duration)).toBeGreaterThan(0.5);
  await page.goto('https://github.com/me/private/blob/main/audio/lfs-take.mp3');
  await expect((await playerReady(page)).locator('#name')).toHaveText('lfs-take.mp3');
});

test('plays direct raw.githubusercontent.com links, and says when one has expired', async ({ page }) => {
  await signIn(page);
  await page.goto('https://github.com/me/private/blob/main/README.md');
  await page.locator('#l-rawhost + .repoplay-play').click();
  await expect((await miniReady(page)).locator('#toggle')).toHaveAttribute('aria-label', /tone\.wav$/);
  await page.locator('#l-expired + .repoplay-play').click();
  await expect(miniFrame(page, 1).locator('[role=status]')).toContainText(/not found, or the link has expired/);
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
  await expect(f.locator('#meta')).toHaveText(`MP3 · ${Math.round(statSync(new URL('../fixtures/hello.mp3', import.meta.url)).size / 1024)} KB`);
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

test('a video player goes below the rest of the line, not in the middle of it', async ({ page }) => {
  await signIn(page);
  await page.goto('https://github.com/me/private/blob/main/README.md');
  await page.locator('#l-mkv + .repoplay-play').click();
  const li = page.locator('li', { has: page.locator('#l-mkv') });
  const order = await li.evaluate((li) => [...li.childNodes].map((n) => n.nodeType === 3 ? n.textContent.trim() : n.className || n.tagName).filter(Boolean));
  expect(order.slice(-2)).toEqual(['(screen capture)', 'repoplay repoplay-inline']);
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

// ---- Folder lists and inline controls: nothing may cover anything ----

const FOLDER = 'https://github.com/me/private/tree/main/media';
const rowButton = (page, file) => page.locator(`tr[data-file="${file}"] .react-directory-row-name-cell-large-screen .repoplay-play`);
// What is under the middle of an element: true when it is the element itself (nothing covers it).
const uncovered = (loc) => loc.evaluate((el) => { const r = el.getBoundingClientRect(); const hit = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2); return hit === el || el.contains(hit); });

test('in a folder list, Play turns into pause and stop controls in the same row, covering nothing', async ({ page }) => {
  await signIn(page);
  await page.goto(FOLDER);
  const heights = () => page.locator('tr.react-directory-row').evaluateAll((rows) => rows.map((r) => r.getBoundingClientRect().height));
  const before = await heights();
  await rowButton(page, 'hello.mp3').click();
  const row = page.locator('tr[data-file="hello.mp3"]');
  await expect(row.locator('iframe.repoplay-mini')).toHaveCount(1);
  await expect(rowButton(page, 'hello.mp3')).toBeHidden();
  const mini = await miniReady(page);
  // It starts playing straight away: the click on Play was the request to play.
  const audio = mini.locator('audio');
  await expect.poll(() => audio.evaluate((a) => a.currentTime)).toBeGreaterThan(0);
  // And it makes sound: the playing element's output is not silent.
  await audio.evaluate((a) => { a.loop = true; });
  expect(await audio.evaluate(PEAK)).toBeGreaterThan(0.02);
  expect(await heights()).toEqual(before);
  expect(await uncovered(page.locator('iframe.repoplay-mini'))).toBe(true);
  expect(await uncovered(rowButton(page, 'tone.wav'))).toBe(true);

  await mini.locator('#toggle').click();
  await expect(mini.locator('#toggle')).toHaveAttribute('aria-label', 'Play hello.mp3');
  expect(await audio.evaluate((a) => a.paused)).toBe(true);
  await mini.locator('#stop').click();
  await expect(page.locator('iframe.repoplay-mini')).toHaveCount(0);
  await expect(rowButton(page, 'hello.mp3')).toBeVisible();
  await expect(rowButton(page, 'hello.mp3')).toBeFocused();
});

test('in a folder list, a video opens in a row of its own below its file', async ({ page }) => {
  await signIn(page);
  await page.goto(FOLDER);
  await rowButton(page, 'clip.webm').click();
  const added = page.locator('tr[data-file="clip.webm"] + tr.repoplay-row iframe.repoplay-frame');
  await expect(added).toHaveCount(1);
  const f = await playerReady(page);
  await expect.poll(() => f.locator('video').evaluate((v) => v.videoWidth)).toBe(64);
  for (const file of ['clip.webm', 'hello.mp3', 'tone.wav']) expect(await uncovered(rowButton(page, file)), file).toBe(true);
  expect(await uncovered(added)).toBe(true);
  await expect(rowButton(page, 'clip.webm')).toHaveText('Close');
  await rowButton(page, 'clip.webm').click();
  await expect(page.locator('tr.repoplay-row')).toHaveCount(0);
});

test('only one thing plays at a time', async ({ page }) => {
  await signIn(page);
  await page.goto(FOLDER);
  await rowButton(page, 'hello.mp3').click();
  const first = await miniReady(page, 0);
  await expect.poll(() => first.locator('audio').evaluate((a) => a.currentTime)).toBeGreaterThan(0);
  await rowButton(page, 'tone.wav').click();
  const second = await miniReady(page, 1);
  await expect.poll(() => second.locator('audio').evaluate((a) => a.currentTime)).toBeGreaterThan(0);
  await expect.poll(() => first.locator('audio').evaluate((a) => a.paused)).toBe(true);
});

test('in a README, audio plays in place on the link\'s line; video opens below the line', async ({ page }) => {
  await signIn(page);
  await page.goto('https://github.com/me/private/blob/main/README.md');
  await page.locator('#l-mp3 + .repoplay-play').click();
  const mini = page.locator('#l-mp3 ~ iframe.repoplay-mini');
  await expect(mini).toHaveCount(1);
  const [link, box] = [await page.locator('#l-mp3').boundingBox(), await mini.boundingBox()];
  expect(Math.abs((box.y + box.height / 2) - (link.y + link.height / 2))).toBeLessThan(6);
  await page.locator('#l-webm + .repoplay-play').click();
  await expect(page.locator('li:has(#l-webm) > .repoplay-inline iframe.repoplay-frame')).toHaveCount(1);
});

test('when the sound ends, the control turns back into the Play button; its stop button is red', async ({ page }) => {
  await signIn(page);
  await page.goto(FOLDER);
  await rowButton(page, 'tone.wav').click();
  const mini = await miniReady(page);
  await mini.locator('audio').evaluate((a) => { a.currentTime = a.duration - 0.3; }); // skip to the last moment
  const red = await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--fgColor-danger').trim());
  expect(red).toBe('#d1242f');
  expect(await mini.locator('#stop').evaluate((b) => getComputedStyle(b).color)).toBe('rgb(209, 36, 47)');
  await expect(page.locator('iframe.repoplay-mini')).toHaveCount(0, { timeout: 5000 });
  await expect(rowButton(page, 'tone.wav')).toBeVisible();
  await expect(rowButton(page, 'tone.wav')).toHaveText('Play');
});

test('a video from a link starts at once, has a red stop that closes it, and closes itself at the end', async ({ page }) => {
  await signIn(page);
  await page.goto('https://github.com/me/private/blob/main/README.md');
  const btn = page.locator('#l-webm + .repoplay-play');
  await btn.click();
  const f = await playerReady(page);
  const video = f.locator('video');
  await expect.poll(() => video.evaluate((v) => v.currentTime)).toBeGreaterThan(0); // no second click
  const stop = f.locator('#stop');
  await expect(stop).toBeVisible();
  expect(await stop.evaluate((b) => getComputedStyle(b).color)).toBe('rgb(209, 36, 47)');
  await stop.click();
  await expect(page.locator('iframe.repoplay-frame')).toHaveCount(0);
  await expect(btn).toHaveText('Play');
  await expect(btn).toBeFocused();
  // Played to the end: it closes by itself.
  await btn.click();
  const again = await playerReady(page);
  await again.locator('video').evaluate((v) => { v.currentTime = v.duration - 0.3; });
  await expect(page.locator('iframe.repoplay-frame')).toHaveCount(0, { timeout: 5000 });
  await expect(btn).toHaveText('Play');
});

test('the player on a file\'s own page waits for play and has no stop', async ({ page }) => {
  await signIn(page);
  await page.goto('https://github.com/me/private/blob/main/audio/hello.mp3');
  const f = await playerReady(page);
  await expect(f.locator('#stop')).toBeHidden();
  await page.waitForTimeout(500);
  expect(await f.locator('audio').evaluate((a) => a.paused)).toBe(true);
});

// Reach: big files stream, raw links opened in a tab, gists, release downloads.

test('streams a file as it plays instead of downloading it all first', async ({ page, context }) => {
  await signIn(page);
  await page.goto('https://github.com/me/private/blob/main/audio/hello.mp3');
  const f = await playerReady(page);
  const audio = f.locator('audio');
  // The player reads the file straight from GitHub's raw host, with the short-lived address GitHub gave.
  await expect(audio).toHaveAttribute('src', /^https:\/\/raw\.githubusercontent\.com\/me\/private\/main\/audio\/hello\.mp3\?token=/);
  // The size, though GitHub's raw host does not let the page read it (the background worker can).
  const kb = Math.round(statSync(new URL('../fixtures/hello.mp3', import.meta.url)).size / 1024);
  await expect(f.locator('#meta')).toHaveText(`MP3 · ${kb} KB`);
  await audio.evaluate((a) => a.play());
  expect(await audio.evaluate(PEAK)).toBeGreaterThan(0.02);
  // The page asked GitHub only for the first bytes; the rest came to the player as it played.
  const pageGets = context.requests.filter((u) => u.pathname === '/me/private/raw/main/audio/hello.mp3');
  expect(pageGets.length).toBe(1);
});

test('falls back to downloading a file when its stream is refused', async ({ page }) => {
  await signIn(page);
  await page.goto('https://github.com/me/private/blob/main/audio/nostream.wav');
  const f = await playerReady(page);
  await expect(f.locator('audio')).toHaveAttribute('src', /^blob:chrome-extension:/);
  await expect(f.locator('#meta')).toHaveText(/^WAV · \d+ KB$/);
  await f.locator('#play').click();
  expect(await f.locator('audio').evaluate(PEAK)).toBeGreaterThan(0.02);
});

test('a raw media link opened in its own tab plays in RepoPlay\'s player, with a way to the original', async ({ page }) => {
  await signIn(page);
  const raw = 'https://raw.githubusercontent.com/me/private/main/audio/tone.wav?token=';
  await page.goto('https://github.com/me/private/blob/main/README.md');
  const href = await page.locator('#l-rawhost').getAttribute('href');
  expect(href.startsWith(raw)).toBe(true);
  await page.goto(href).catch(() => {}); // the navigation is redirected to the extension
  await expect(page).toHaveURL(/^chrome-extension:\/\/[a-p]{32}\/player\.html#watch=/);
  await expect(page.locator('#name')).toHaveText('tone.wav');
  await expect(page.locator('#play:not([disabled])')).toBeVisible();
  await expect(page).toHaveTitle('tone.wav · RepoPlay');
  const kb = Math.round(statSync(new URL('../fixtures/tone.wav', import.meta.url)).size / 1024);
  await expect(page.locator('#meta')).toHaveText(`WAV · ${kb} KB`);
  const media = page.locator('audio');
  await expect(media).toHaveAttribute('src', href);
  await expect.poll(() => media.evaluate((a) => (a.play(), a.currentTime)), { timeout: 5000 }).toBeGreaterThan(0);
  // "Open the original" goes to the file itself, and is not redirected again.
  const original = page.locator('#original');
  await expect(original).toHaveAttribute('href', href + '&repoplay=original');
  await page.goto(href + '&repoplay=original');
  expect(page.url()).toBe(href + '&repoplay=original');
});

test('does not take over raw links that are not media', async ({ page }) => {
  await signIn(page);
  await page.goto('https://raw.githubusercontent.com/me/private/main/docs/notes.md?token=x').catch(() => {});
  expect(page.url()).toMatch(/^https:\/\/raw\.githubusercontent\.com\//);
});

test('plays media files linked from a gist', async ({ page }) => {
  await page.goto('https://gist.github.com/me/0123abcd');
  await page.locator('#g-song + .repoplay-play').click();
  const mini = await miniReady(page);
  await expect(mini.locator('audio')).toHaveAttribute('src', /^https:\/\/gist\.githubusercontent\.com\/me\/0123abcd\/raw\/9f8e7d\/song\.mp3$/);
  expect(await mini.locator('audio').evaluate(PEAK)).toBeGreaterThan(0.02);
});

test('plays audio and video attached to a private repository\'s release', async ({ page }) => {
  await signIn(page);
  await page.goto('https://github.com/me/private/releases');
  await page.locator('#r-mp3 + .repoplay-play').click();
  const mini = await miniReady(page);
  await expect(mini.locator('audio')).toHaveAttribute('src', /^https:\/\/release-assets\.githubusercontent\.com\/.+sig=OK$/);
  expect(await mini.locator('audio').evaluate(PEAK)).toBeGreaterThan(0.02);
  await page.locator('#r-webm + .repoplay-play').click();
  const f = await playerReady(page);
  await expect.poll(() => f.locator('video').evaluate((v) => v.videoWidth)).toBe(64);
  await expect(f.locator('#meta')).toHaveText(/^WEBM · /);
});

test('if a stream breaks partway, it gets a fresh address from GitHub and carries on where it was', async ({ page, context }) => {
  await signIn(page);
  await page.goto('https://github.com/me/private/blob/main/README.md');
  await page.locator('#l-wav + .repoplay-play').click();
  const audio = (await miniReady(page)).locator('audio');
  await expect.poll(() => audio.evaluate((a) => a.currentTime)).toBeGreaterThan(0.5);
  const before = context.requests.filter((u) => u.pathname === '/me/private/raw/main/audio/tone.wav').length;
  // Stands in for the stream failing (Chrome reports a failed stream with this same event).
  const at = await audio.evaluate((a) => { a.dispatchEvent(new Event('error')); return a.currentTime; });
  await expect.poll(() => context.requests.filter((u) => u.pathname === '/me/private/raw/main/audio/tone.wav').length).toBe(before + 1);
  await expect.poll(() => audio.evaluate((a) => !a.paused && a.currentTime)).toBeGreaterThan(at - 0.01);
  await expect(audio).toHaveAttribute('src', /^https:\/\/raw\.githubusercontent\.com\//);
});
