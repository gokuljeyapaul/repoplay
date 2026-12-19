// Makes the Chrome Web Store images for the current version, from store/logo.svg and
// from real captures of RepoPlay running in Chromium. Writes dist/store/.
//   npm run store-assets           -> store images
//   npm run store-assets -- --icons -> also rewrites extension/icons/*.png from the logo
import { chromium } from '@playwright/test';
import { mkdirSync, readFileSync, rmSync, writeFileSync, copyFileSync } from 'node:fs';
import { join } from 'node:path';
import { launch, playerReady } from '../tests/e2e/harness.mjs';

const OUT = 'dist/store';
const { version, description } = JSON.parse(readFileSync('extension/manifest.json', 'utf8'));
const logo = readFileSync('store/logo.svg', 'utf8');
const logoUri = 'data:image/svg+xml;base64,' + Buffer.from(logo).toString('base64');
rmSync(OUT, { recursive: true, force: true });
mkdirSync(OUT, { recursive: true });

const browser = await chromium.launch();
async function render(file, width, height, html, { transparent = false } = {}) {
  const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: 1 });
  await page.setContent(`<!doctype html><html><head><style>
    html,body{margin:0;width:${width}px;height:${height}px;overflow:hidden;font-family:system-ui,sans-serif;${transparent ? 'background:transparent' : ''}}
  </style></head><body>${html}</body></html>`);
  await page.evaluate(() => document.fonts.ready);
  const buf = await page.screenshot({ omitBackground: transparent });
  await page.close();
  writeFileSync(join(OUT, file), buf);
  return buf;
}
const icon = (size, pad = 0) => render(`icon-${size}.png`, size, size,
  `<img src="${logoUri}" style="display:block;margin:${pad}px;width:${size - 2 * pad}px;height:${size - 2 * pad}px">`, { transparent: true });

// Store icon: 128×128 with the artwork in the middle 96×96, as the store asks.
await icon(128, 16);
copyFileSync('store/logo.svg', join(OUT, 'logo.svg'));
await render('logo-512.png', 512, 512, `<img src="${logoUri}" style="display:block;width:512px;height:512px">`, { transparent: true });

if (process.argv.includes('--icons')) {
  for (const s of [16, 32, 48, 128]) {
    const buf = await render(`tmp-${s}.png`, s, s, `<img src="${logoUri}" style="display:block;width:${s}px;height:${s}px">`, { transparent: true });
    writeFileSync(`extension/icons/${s}.png`, buf);
    rmSync(join(OUT, `tmp-${s}.png`));
  }
}

await browser.close();

// Real captures of RepoPlay at 2×, used inside the composed images below.
const { page, close } = await launch(8700, { viewport: { width: 820, height: 900 }, deviceScaleFactor: 2 });
const players = () => page.frameLocator('iframe.repoplay-frame');
const ready = (i) => playerReady(page, i);
async function capture(selectorFrom, selectorTo, pad = 24, bottom = 6) {
  await page.mouse.move(0, 0);
  await page.waitForTimeout(200);
  const a = await page.locator(selectorFrom).boundingBox();
  const b = await page.locator(selectorTo).boundingBox();
  const x = Math.max(0, Math.min(a.x, b.x) - pad), y = Math.max(0, a.y - pad);
  const clip = { x, y, width: Math.max(a.x + a.width, b.x + b.width) - x + pad, height: b.y + b.height - y + bottom };
  return 'data:image/png;base64,' + (await page.screenshot({ clip })).toString('base64');
}
await page.goto('https://github.com/login');

// Light: a folder, with one recording playing in its row and a video open below its row.
await page.goto('https://github.com/me/private/tree/main/media');
const rowPlay = (file) => page.locator(`tr[data-file="${file}"] .react-directory-row-name-cell-large-screen .repoplay-play`);
await rowPlay('showcase.webm').click();
await ready(0);
await players().nth(0).locator('video').evaluate((v) => { v.currentTime = 2.2; });
await rowPlay('interview.mp3').click();
const mini = page.frameLocator('iframe.repoplay-mini').nth(0);
await mini.locator('#pill[data-state="ready"]').waitFor();
await mini.locator('audio').evaluate((a) => { a.loop = true; if (a.paused) a.play(); });
await page.waitForTimeout(500); // playing, so the time and the progress line have moved
const shotReadme = await capture('.rp-dir', 'tr[data-file="tone.wav"]');

// For the marquee: the player on an audio file's page, playing.
await page.goto('https://github.com/me/private/blob/main/audio/tone.wav');
await ready(0);
await players().nth(0).locator('audio').evaluate((a) => { a.loop = true; a.currentTime = 0.35; });
await players().nth(0).locator('#play').click();
await page.waitForTimeout(250);
await page.mouse.move(0, 0);
const cardOnly = 'data:image/png;base64,' + (await page.locator('iframe.repoplay-frame').nth(0).screenshot()).toString('base64');

// Dark: a video file page, part way through.
await page.goto('https://github.com/me/private/blob/main/video/showcase.webm?theme=dark');
await ready(0);
await players().nth(0).locator('video').evaluate((v) => { v.currentTime = 1.6; });
const shotDark = await capture('#repos-sticky-header', 'iframe.repoplay-video');
await close();

const BG = 'background: radial-gradient(1200px 600px at 85% 110%, #1f883d55, transparent 60%), linear-gradient(160deg, #0d1117, #111a14);';
const slide = (title, sub, img, light) => `
  <div style="width:1280px;height:800px;box-sizing:border-box;padding:64px 88px 0;${BG}color:#fff;display:flex;flex-direction:column;overflow:hidden">
    <div style="display:flex;align-items:center;gap:14px;margin-bottom:22px;opacity:.9">
      <img src="${logoUri}" style="width:32px;height:32px"><span style="font-size:20px;font-weight:600">RepoPlay</span>
    </div>
    <div style="font-size:46px;font-weight:700;letter-spacing:-0.02em;line-height:1.1">${title}</div>
    <div style="font-size:22px;opacity:.75;margin-top:14px">${sub}</div>
    <div style="margin-top:40px;flex:1;display:flex;justify-content:center;align-items:flex-start">
      <div style="border-radius:14px;overflow:hidden;box-shadow:0 24px 64px #0009, 0 0 0 1px ${light ? '#ffffff22' : '#ffffff1f'};background:${light ? '#fff' : '#0d1117'}">
        <img src="${img}" style="display:block;max-width:1100px;max-height:540px;width:auto;height:auto">
      </div>
    </div>
  </div>`;

const browser2 = await chromium.launch();
async function compose(file, width, height, html) {
  const p = await browser2.newPage({ viewport: { width, height }, deviceScaleFactor: 1 });
  await p.setContent(`<!doctype html><html><head><style>html,body{margin:0;font-family:system-ui,sans-serif}</style></head><body>${html}</body></html>`);
  await p.evaluate(() => Promise.all([...document.images].map((i) => i.decode())));
  writeFileSync(join(OUT, file), await p.screenshot());
  await p.close();
}
await compose('screenshot-1-1280x800.png', 1280, 800, slide('Press play. Right there on GitHub.',
  'In folders and READMEs, private repositories included. Nothing to download.', shotReadme, true));
await compose('screenshot-2-1280x800.png', 1280, 800, slide('Looks like GitHub. Light or dark.',
  'RepoPlay takes its colours from your GitHub theme, with speed, seek and full screen built in.', shotDark, false));

const tile = (w, h, { logo, pad, gap, title, sub, subWidth, card }) => `
  <div style="width:${w}px;height:${h}px;box-sizing:border-box;display:flex;align-items:center;gap:${gap}px;
    padding:0 ${pad}px;${BG}color:#fff">
    <img src="${logoUri}" style="width:${logo}px;height:${logo}px;flex:none">
    <div style="min-width:0;flex:1"><div style="font-size:${title}px;font-weight:700;letter-spacing:-0.02em;line-height:1.1">RepoPlay</div>
    <div style="font-size:${sub}px;line-height:1.35;opacity:.85;margin-top:${sub * 0.5}px;max-width:${subWidth}px">${card
      ? 'Play audio and video from your GitHub repositories, private ones included.'
      : 'Play GitHub audio and video right on the page'}</div>
    ${card ? `<img src="${cardOnly}" style="display:block;width:${card}px;margin-top:40px;border-radius:8px;box-shadow:0 16px 40px #0008">` : ''}</div>
  </div>`;
await compose('promo-small-440x280.png', 440, 280, tile(440, 280, { logo: 88, pad: 36, gap: 24, title: 44, sub: 18, subWidth: 220 }));
await compose('promo-marquee-1400x560.png', 1400, 560, tile(1400, 560, { logo: 200, pad: 110, gap: 72, title: 96, sub: 30, subWidth: 820, card: 820 }));
await browser2.close();

writeFileSync(join(OUT, 'README.md'), `# RepoPlay ${version}: Chrome Web Store images

| File | Store field |
|---|---|
| icon-128.png | Store icon (128×128, artwork 96×96) |
| promo-small-440x280.png | Small promo tile (required) |
| promo-marquee-1400x560.png | Marquee promo tile (optional) |
| screenshot-1-1280x800.png, screenshot-2-1280x800.png | Screenshots |
| logo.svg, logo-512.png | Logo, for anywhere else |

Screenshots are captured from RepoPlay running in Chromium on a local stand-in for github.com.
Swap in screenshots taken on real github.com when you have them.

Short description: ${description}
`);
console.log(`store images for ${version} in ${OUT}`);
