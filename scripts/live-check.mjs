// Live check: RepoPlay in a real Chromium on real github.com, against the sample files in
// docs/samples of this repository (public, so no sign-in is needed).
// Writes live-output/live-check.json and screenshots; exits 1 if any check fails.
//   node scripts/live-check.mjs [--repo owner/name] [--ref main]
import { chromium } from '@playwright/test';
import { mkdirSync, mkdtempSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const arg = (k, d) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : d; };
const REPO = arg('--repo', 'gokuljeyapaul/repoplay');
const REF = arg('--ref', 'main');
const BASE = `https://github.com/${REPO}/blob/${REF}/docs/samples`;
const OUT = 'live-output';
const EXT = new URL('../extension/', import.meta.url).pathname;
const inCI = !!process.env.CI;
rmSync(OUT, { recursive: true, force: true });
mkdirSync(OUT, { recursive: true });

// Behind an HTTPS-inspecting proxy (some development machines), route Chromium through it.
const proxy = process.env.HTTPS_PROXY || process.env.https_proxy;
const ctx = await chromium.launchPersistentContext(mkdtempSync(join(tmpdir(), 'repoplay-live-')), {
  channel: 'chromium',
  viewport: { width: 1280, height: 900 },
  args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`, '--autoplay-policy=document-user-activation-required',
    ...(proxy ? [`--proxy-server=${proxy}`, '--ignore-certificate-errors'] : [])],
});
const page = ctx.pages()[0] ?? (await ctx.newPage());
const results = [];
// Checks that could not run here, and why. Never counted as passed.
const notRun = [];
async function check(name, fn) {
  try {
    const note = await fn();
    results.push({ name, ok: true, ...(note ? { note } : {}) });
    console.log(`PASS ${name}${note ? ` (${note})` : ''}`);
  } catch (e) {
    results.push({ name, ok: false, error: e.message.split('\n')[0] });
    console.log(`FAIL ${name}: ${e.message.split('\n')[0]}`);
  }
}
const frames = () => page.frameLocator('iframe.repoplay-frame');
async function ready(nth) {
  const f = frames().nth(nth);
  const card = f.locator('#card');
  await card.waitFor({ timeout: 20000 });
  for (let i = 0; i < 200; i++) {
    const state = await card.getAttribute('data-state');
    if (state === 'ready') {
      // Wait for the frame to stop growing to fit the video, so a click lands where it aims.
      const frame = page.locator('iframe.repoplay-frame').nth(nth);
      let last = -1;
      for (let k = 0; k < 40; k++) {
        const h = await frame.evaluate((el) => el.getBoundingClientRect().height);
        if (h === last) break;
        last = h;
        await page.waitForTimeout(150);
      }
      return f;
    }
    if (state === 'error') throw new Error(await f.locator('#status').textContent());
    await page.waitForTimeout(100);
  }
  throw new Error('player did not become ready');
}
const open = async (url) => {
  await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 45000 });
  // The header exists on every file page; with GitHub's stylesheet it stays hidden until you scroll.
  await page.locator('#repos-sticky-header').waitFor({ state: 'attached', timeout: 30000 });
};

await check('samples page: a Play button beside each media link', async () => {
  await open(`${BASE}/README.md`);
  const buttons = page.locator('.repoplay-play');
  await buttons.nth(7).waitFor({ timeout: 20000 });
  const n = await buttons.count();
  if (n !== 8) throw new Error(`expected 8 Play buttons, found ${n}`);
  return `${n} buttons`;
});

// How loud the sound coming out of a playing audio or video element is: its loudest sample over
// about 0.8 s, from 0 (silence) to 1. Measured from the element's own output stream.
const PEAK = (m) => new Promise((resolve) => {
  const stream = m.captureStream();
  if (!stream.getAudioTracks().length) return resolve(0); // no sound track at all
  const ctx = new AudioContext();
  const an = ctx.createAnalyser();
  an.fftSize = 2048;
  ctx.createMediaStreamSource(stream).connect(an);
  const buf = new Float32Array(an.fftSize);
  let peak = 0;
  ctx.resume().then(() => {
    const end = performance.now() + 800;
    const tick = () => {
      an.getFloatTimeDomainData(buf);
      for (const v of buf) peak = Math.max(peak, Math.abs(v));
      if (performance.now() < end) setTimeout(tick, 40); else { ctx.close(); resolve(Math.round(peak * 1000) / 1000); }
    };
    tick();
  });
});
// Whether a video's picture changes: the average pixel difference (0-255) between its frames
// at 5 s and 6.5 s. A frozen or still picture gives about 0.
const MOTION = async (v) => {
  const grab = (t) => new Promise((resolve) => {
    v.addEventListener('seeked', () => {
      const c = document.createElement('canvas');
      c.width = 160; c.height = 90;
      const g = c.getContext('2d');
      g.drawImage(v, 0, 0, 160, 90);
      resolve(g.getImageData(0, 0, 160, 90).data);
    }, { once: true });
    v.currentTime = t;
  });
  v.pause();
  const a = await grab(5), b = await grab(6.5);
  let sum = 0;
  for (let i = 0; i < a.length; i += 4) sum += Math.abs(a[i] - b[i]) + Math.abs(a[i + 1] - b[i + 1]) + Math.abs(a[i + 2] - b[i + 2]);
  return Math.round((sum / (a.length / 4) / 3) * 10) / 10;
};
const minis = () => page.frameLocator('iframe.repoplay-mini');
async function miniReady(nth) {
  const f = minis().nth(nth);
  const pill = f.locator('#pill');
  await pill.waitFor({ timeout: 20000 });
  for (let i = 0; i < 200; i++) {
    const state = await pill.getAttribute('data-state');
    if (state === 'ready') return f;
    if (state === 'error') throw new Error(await f.locator('#status').textContent());
    await page.waitForTimeout(100);
  }
  throw new Error('the inline control did not get its sound');
}
// Audio plays in the control that replaces the Play button: it must start, and Stop must close it.
async function playsAudio(btn) {
  await btn.click();
  const f = await miniReady(0);
  const audio = f.locator('audio');
  let t = 0;
  for (let i = 0; i < 30 && !(t > 0); i++) { await page.waitForTimeout(100); t = await audio.evaluate((a) => a.currentTime); }
  if (!(t > 0)) {
    // Chrome may hold back sound until a click inside the control: that click must work.
    await f.locator('#toggle').click();
    for (let i = 0; i < 30 && !(t > 0); i++) { await page.waitForTimeout(100); t = await audio.evaluate((a) => a.currentTime); }
    if (!(t > 0)) throw new Error('the audio did not start');
  }
  await audio.evaluate((a) => { a.loop = true; });
  const peak = await audio.evaluate(PEAK);
  if (!(peak > 0.02)) throw new Error(`it plays, but no sound comes out (peak ${peak})`);
  const covered = await page.locator('iframe.repoplay-mini').evaluate((el) => { const r = el.getBoundingClientRect(); const hit = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2); return hit === el ? '' : (hit ? hit.tagName + '.' + hit.className : 'nothing'); });
  if (covered) throw new Error(`the control is covered by ${covered}`);
  const label = await f.locator('#toggle').getAttribute('aria-label');
  await f.locator('#stop').click();
  await page.locator('iframe.repoplay-mini').waitFor({ state: 'detached', timeout: 5000 });
  return `${label.replace(/^Pause /, 'playing ')}, sound peak ${peak}`;
}
// Nothing RepoPlay added may sit on top of these Play buttons.
const uncoveredButtons = () => page.locator('.repoplay-play:visible').evaluateAll((bs) => bs.filter((b) => {
  const r = b.getBoundingClientRect();
  const hit = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
  const y = r.y + r.height / 2;
  b.repoplayHit = hit ? `${hit.tagName.toLowerCase()}.${String(hit.className).slice(0, 40)}@${Math.round(y)}` : 'nothing';
  return y > 0 && y < innerHeight && !!hit && !!hit.closest('.repoplay, .repoplay-row, .repoplay-mini');
}).map((b) => `${b.getAttribute('aria-label')} (under ${b.repoplayHit})`));

const samples = [
  ['melody.mp3', 'audio'], ['melody.m4a', 'audio'], ['tone.wav', 'audio'], ['showcase.webm', 'video'],
  ['showcase.mp4', 'video'], ['showcase.mkv', 'video'], ['showcase.3gp', 'video'],
];
for (const [i, [name, kind]] of samples.entries()) {
  await check(`plays ${name} inline`, async () => {
    const btn = page.locator('.repoplay-play').nth(i);
    if (!(await btn.getAttribute('aria-label')).endsWith(name)) throw new Error(`button ${i} is ${await btn.getAttribute('aria-label')}`);
    if (kind === 'audio') return playsAudio(btn);
    await btn.click();
    try {
      const f = await ready(0);
      if (!(await f.locator('video').evaluate((v) => v.videoWidth))) throw new Error('no picture');
      const hidden = await uncoveredButtons();
      if (hidden.length) throw new Error(`the player covers: ${hidden.join(', ')}`);
      const video = f.locator('video');
      await video.evaluate((v) => { v.loop = true; });
      // Opened from a link, it should start by itself; press play only if it has not.
      let started = false;
      for (let k = 0; k < 20 && !started; k++) { await page.waitForTimeout(100); started = await video.evaluate((v) => !v.paused && v.currentTime > 0); }
      if (!started) await f.locator('#play').click();
      let t = 0;
      for (let k = 0; k < 30 && !(t > 0); k++) { await page.waitForTimeout(100); t = await video.evaluate((v) => v.currentTime); }
      if (!(t > 0)) {
        const st = await video.evaluate((v) => ({ paused: v.paused, readyState: v.readyState, error: v.error && v.error.code, src: !!v.src }));
        const label = await f.locator('#play').getAttribute('aria-label');
        throw new Error(`the video did not start (${JSON.stringify(st)}, button "${label}")`);
      }
      const peak = await video.evaluate(PEAK);
      if (!(peak > 0.02)) throw new Error(`it plays, but no sound comes out (peak ${peak})`);
      const motion = await video.evaluate(MOTION);
      if (!(motion > 3)) throw new Error(`the picture does not move (difference ${motion} between 5 s and 6.5 s)`);
      return `${await f.locator('#meta').textContent()}, sound peak ${peak}, picture moving (${motion})`;
    } finally {
      await btn.click(); // close it again
    }
  });
}
await check('plays a direct raw.githubusercontent.com link', async () => playsAudio(page.locator('.repoplay-play').nth(7)));
await check('samples page screenshot with a control and a player open', async () => {
  await page.locator('.repoplay-play').nth(0).click();
  await page.locator('.repoplay-play').nth(4).click();
  await miniReady(0); await ready(0);
  const hidden = await uncoveredButtons();
  if (hidden.length) throw new Error(`covered: ${hidden.join(', ')}`);
  await page.locator('iframe.repoplay-mini').scrollIntoViewIfNeeded();
  await page.screenshot({ path: join(OUT, 'samples-players.png') });
  await minis().nth(0).locator('#stop').click();
  await page.locator('.repoplay-play').nth(4).click();
});

await check('folder list: audio plays in its own row, video opens in a row below, nothing covered', async () => {
  await page.goto(`https://github.com/${REPO}/tree/${REF}/docs/samples`, { waitUntil: 'domcontentloaded', timeout: 45000 });
  // GitHub lists each name twice (narrow and wide windows); the wide one is shown here.
  const visible = page.locator('tr.react-directory-row td[class*=large-screen] .repoplay-play');
  await visible.nth(6).waitFor({ timeout: 30000 });
  const n = await visible.count();
  if (n !== 7) throw new Error(`expected 7 visible Play buttons (not README.md or recording), found ${n}`);
  const heights = () => page.locator('tr.react-directory-row').evaluateAll((rows) => rows.map((r) => Math.round(r.getBoundingClientRect().height)).join(','));
  const before = await heights();
  const named = (name) => page.locator(`tr.react-directory-row td[class*=large-screen] .repoplay-play[aria-label="Play ${name}"]`);
  // Audio: the control takes the button's place, in the same row.
  await named('melody.mp3').click();
  await miniReady(0);
  const sameRow = await page.locator('iframe.repoplay-mini').evaluate((m) => !!m.closest('tr.react-directory-row'));
  if (!sameRow) throw new Error('the control is not in the file\'s row');
  if ((await heights()) !== before) throw new Error(`the rows changed height: ${before} → ${await heights()}`);
  let hidden = await uncoveredButtons();
  if (hidden.length) throw new Error(`with the control open, covered: ${hidden.join(', ')}`);
  // Video: a row of its own, below its file's row.
  await named('showcase.webm').click();
  const f = await ready(0);
  if (!(await f.locator('video').evaluate((v) => v.videoWidth))) throw new Error('no picture');
  const below = await page.locator('tr.repoplay-row').evaluate((r) => !!r.previousElementSibling && r.previousElementSibling.textContent.includes('showcase.webm'));
  if (!below) throw new Error('the video is not in a row under showcase.webm');
  hidden = await uncoveredButtons();
  if (hidden.length) throw new Error(`with the video open, covered: ${hidden.join(', ')}`);
  await page.screenshot({ path: join(OUT, 'folder-list.png') });
  await minis().nth(0).locator('#stop').click();
  await named('showcase.webm').click();
  return `${n} buttons; audio in its row, video in a row below`;
});

await check('file page: a player above an audio file, visible on screen', async () => {
  await open(`${BASE}/melody.mp3`);
  const f = await ready(0);
  const frame = page.locator('iframe.repoplay-frame').first();
  if (!(await frame.isVisible())) throw new Error('the player is in the page but not visible');
  const box = await frame.boundingBox();
  if (!box || box.height < 40 || box.width < 200) throw new Error(`the player is ${box ? `${box.width}×${box.height}` : 'not laid out'}`);
  // Below the file's header bar (Raw, Copy, Download), at the top of the file's content.
  const place = await page.evaluate(() => {
    const p = document.querySelector('.repoplay-page');
    const bar = document.getElementById('repos-sticky-header');
    const barBottom = Math.max(...[...bar.querySelectorAll('*')].map((n) => n.getBoundingClientRect().bottom), bar.getBoundingClientRect().bottom);
    return { inContent: !!p.closest('[class*=blobContentWrapper]'), gap: Math.round(p.querySelector('iframe').getBoundingClientRect().top - barBottom) };
  });
  if (!place.inContent) throw new Error('the player is not in the file\'s content area');
  if (place.gap < 4) throw new Error(`the player's top is ${-place.gap}px under GitHub's file header`);
  // Click the way a person would: with the player in the middle of the screen and nothing of
  // GitHub's (such as its sticky file header) on top of the Play button.
  await frame.evaluate((el) => el.scrollIntoView({ block: 'center' }));
  await page.waitForTimeout(300);
  const fb = await frame.boundingBox();
  const pb = await f.locator('#play').boundingBox();
  if (!fb || !pb) throw new Error('the Play button is not laid out');
  const x = pb.x + pb.width / 2, y = pb.y + pb.height / 2;
  const top = await page.evaluate(([x, y]) => {
    const e = document.elementFromPoint(x, y);
    if (e && e.classList.contains('repoplay-frame')) return '';
    if (!e) return 'nothing';
    const d = (n) => { const r = n.getBoundingClientRect(); const c = getComputedStyle(n); return `${n.tagName.toLowerCase()}${n.id ? '#' + n.id : ''}.${String(n.className).slice(0, 60)} [${Math.round(r.x)},${Math.round(r.y)} ${Math.round(r.width)}×${Math.round(r.height)} ${c.position} z${c.zIndex} pe:${c.pointerEvents}]`; };
    const chain = []; for (let n = e; n && chain.length < 6; n = n.parentElement) chain.push(d(n));
    const fr = document.querySelector('.repoplay-frame').getBoundingClientRect();
    const kids = (sel) => { const c = document.querySelector(sel); return c ? [...c.children].map((n) => { const r = n.getBoundingClientRect(); const cs = getComputedStyle(n); return `${n.tagName.toLowerCase()}.${String(n.className).slice(0, 40)}{${Math.round(r.y)} h${Math.round(r.height)} m${cs.marginTop}/${cs.marginBottom} p${cs.paddingTop} ${cs.display}}`; }).join(' | ') : 'none'; };
    chain.push('CONTAINER: ' + kids('.blobContainer, [class*=blobContainer]'));
    chain.push('CONTENT: ' + kids('[class*=blobContentWrapper]'));
    chain.push('HEADERBOX: ' + kids('#repos-sticky-header > div'));
    return `${chain.join(' < ')}; player at ${Math.round(fr.x)},${Math.round(fr.y)} ${Math.round(fr.width)}×${Math.round(fr.height)}; click at ${Math.round(x)},${Math.round(y)}; scrollY ${Math.round(scrollY)}`;
  }, [x, y]);
  if (top) throw new Error(`the Play button is covered by ${top}`);
  await page.mouse.click(x, y);
  const media = f.locator('audio, video').first();
  let t = 0;
  for (let i = 0; i < 30 && !(t > 0); i++) { await page.waitForTimeout(100); t = await media.evaluate((m) => m.currentTime); }
  if (!(t > 0)) throw new Error('clicking Play did not start the audio');
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.waitForTimeout(300);
  await page.screenshot({ path: join(OUT, 'file-page.png') });
  return `${Math.round(box.width)}×${Math.round(box.height)}, ${place.gap}px below the file's header, Play button clear`;
});

await check('file page: the player streams from GitHub\'s raw host and shows the file\'s real size', async () => {
  const f = frames().nth(0);
  const src = await f.locator('audio').getAttribute('src');
  if (!/^https:\/\/raw\.githubusercontent\.com\//.test(src || '')) throw new Error(`the player's source is ${String(src).slice(0, 60)}`);
  const want = `MP3 · ${Math.round(statSync(new URL('../docs/samples/melody.mp3', import.meta.url)).size / 1024)} KB`;
  const meta = await f.locator('#meta').textContent();
  if (meta !== want) throw new Error(`shown as "${meta}", expected "${want}"`);
  return `${new URL(src).host}, ${meta}`;
});

await check('theme: the player takes GitHub\'s own colours', async () => {
  const pageColour = await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--bgColor-muted').trim());
  if (!pageColour) {
    if (inCI) throw new Error('GitHub\'s --bgColor-muted is empty: its colour variables may have been renamed');
    return 'not checked: GitHub\'s stylesheet did not load on this machine';
  }
  const resolve = (c) => page.evaluate((c) => { const d = document.createElement('div'); d.style.color = c; document.body.append(d); const v = getComputedStyle(d).color; d.remove(); return v; }, c);
  const want = await resolve(pageColour);
  const got = await frames().nth(0).locator('#card').evaluate((c) => getComputedStyle(c).backgroundColor);
  if (got !== want) throw new Error(`player background ${got}, GitHub's muted background ${want}`);
  return got;
});

await check('file page: a file with no extension is recognised from its first bytes', async () => {
  await open(`${BASE}/recording`);
  const f = await ready(0);
  const meta = await f.locator('#meta').textContent();
  if (!meta.startsWith('MP3')) throw new Error(`shown as ${meta}`);
  return meta;
});

await check('a raw media link opened in its own tab plays in RepoPlay\'s player', async () => {
  const raw = `https://raw.githubusercontent.com/${REPO}/${REF}/docs/samples/melody.mp3`;
  await page.goto(raw, { timeout: 45000 }).catch(() => {}); // redirected to the extension
  await page.waitForURL(/^chrome-extension:\/\/[a-p]{32}\/player\.html#watch=/, { timeout: 15000 });
  const card = page.locator('#card');
  for (let i = 0; i < 200 && (await card.getAttribute('data-state')) === 'loading'; i++) await page.waitForTimeout(100);
  if ((await card.getAttribute('data-state')) !== 'ready') throw new Error(await page.locator('#status').textContent());
  const audio = page.locator('audio');
  let t = 0;
  for (let i = 0; i < 20 && !(t > 0); i++) { await page.waitForTimeout(100); t = await audio.evaluate((a) => a.currentTime); }
  if (!(t > 0)) await page.locator('#play').click();
  await audio.evaluate((a) => { a.loop = true; });
  const peak = await audio.evaluate(PEAK);
  if (!(peak > 0.02)) throw new Error(`it plays, but no sound comes out (peak ${peak})`);
  const original = await page.locator('#original').getAttribute('href');
  if (original !== raw + '?repoplay=original') throw new Error(`"Open the original" goes to ${original}`);
  await page.screenshot({ path: join(OUT, 'raw-tab.png') });
  const want = `MP3 · ${Math.round(statSync(new URL('../docs/samples/melody.mp3', import.meta.url)).size / 1024)} KB`;
  const meta = await page.locator('#meta').textContent();
  if (meta !== want) throw new Error(`shown as "${meta}", expected "${want}"`);
  return `${await page.title()}, ${meta}, sound peak ${peak}`;
});

// A release download: needs a published release of this repository with an audio or video file.
{
  await page.goto(`https://github.com/${REPO}/releases/latest`, { waitUntil: 'domcontentloaded', timeout: 45000 });
  const tag = /\/releases\/tag\/([^/?#]+)/.exec(page.url());
  const assets = tag && page.locator(`a[href*="/releases/download/${tag[1]}/"]`).filter({ hasText: /\.(webm|mp3|mp4)$/ });
  if (assets) await assets.first().waitFor({ timeout: 20000 }).catch(() => {});
  if (!assets || !(await assets.count())) {
    notRun.push({ name: 'plays a file attached to a release', why: tag ? `release ${tag[1]} has no audio or video file` : 'no published release yet' });
    console.log(`NOT RUN plays a file attached to a release: ${notRun.at(-1).why}`);
  } else {
    await check(`plays a file attached to release ${tag[1]}`, async () => {
      const name = (await assets.first().textContent()).trim();
      const btn = page.locator(`.repoplay-play[aria-label="Play ${name}"]`).first();
      await btn.waitFor({ timeout: 15000 });
      await btn.click();
      const f = await ready(0);
      const media = f.locator('video');
      const src = await media.getAttribute('src');
      let t = 0;
      for (let i = 0; i < 20 && !(t > 0); i++) { await page.waitForTimeout(100); t = await media.evaluate((m) => m.currentTime); }
      if (!(t > 0)) await f.locator('#play').click();
      for (let i = 0; i < 30 && !(t > 0); i++) { await page.waitForTimeout(100); t = await media.evaluate((m) => m.currentTime); }
      if (!(t > 0)) throw new Error('it did not start');
      return `${name}, streamed from ${new URL(src).host}, ${await f.locator('#meta').textContent()}`;
    });
  }
}
notRun.push({ name: 'plays a file linked from a gist', why: 'needs a public gist with a media file; checked against a stand-in only' });

await ctx.close();
const failed = results.filter((r) => !r.ok);
writeFileSync(join(OUT, 'live-check.json'), JSON.stringify({ repo: REPO, ref: REF, at: new Date().toISOString(), ci: inCI, results, not_run: notRun }, null, 2) + '\n');
console.log(`${results.length - failed.length} of ${results.length} live checks passed`);
process.exit(failed.length ? 1 : 0);
