// Makes the Chrome Web Store images for the current version, from store/logo.svg and
// from real captures of RepoPlay running in Chromium. Writes dist/store/.
//   npm run store-assets           -> store images
//   npm run store-assets -- --icons -> also rewrites extension/icons/*.png from the logo
import { chromium } from '@playwright/test';
import { mkdirSync, readFileSync, rmSync, writeFileSync, copyFileSync } from 'node:fs';
import { join } from 'node:path';
import { launch, dress } from '../tests/e2e/harness.mjs';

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

const tile = (w, h, { logo, pad, gap, title, sub, subWidth }) => `
  <div style="width:${w}px;height:${h}px;box-sizing:border-box;display:flex;align-items:center;gap:${gap}px;
    padding:0 ${pad}px;background:linear-gradient(135deg,#0d1117,#16351f);color:#fff">
    <img src="${logoUri}" style="width:${logo}px;height:${logo}px;flex:none">
    <div style="min-width:0"><div style="font-size:${title}px;font-weight:700;letter-spacing:-0.02em;line-height:1.1">RepoPlay</div>
    <div style="font-size:${sub}px;line-height:1.35;opacity:.85;margin-top:${sub * 0.5}px;max-width:${subWidth}px">${sub > 30
      ? 'Play audio and video from your GitHub repositories, private ones included, right on the page.'
      : 'Play GitHub audio and video right on the page'}</div></div>
  </div>`;
await render('promo-small-440x280.png', 440, 280, tile(440, 280, { logo: 88, pad: 36, gap: 24, title: 44, sub: 18, subWidth: 220 }));
await render('promo-marquee-1400x560.png', 1400, 560, tile(1400, 560, { logo: 240, pad: 120, gap: 80, title: 120, sub: 38, subWidth: 760 }));
await browser.close();

// Screenshots: RepoPlay itself, running in Chromium on the GitHub stand-in.
const { page, close } = await launch(8700, { viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1 });
await page.goto('https://github.com/login');
await page.goto('https://github.com/me/private/blob/main/audio/hello.mp3');
async function ready(media, test) {
  await media.waitFor({ state: 'attached' });
  for (let i = 0; i < 100; i++) { if (await media.evaluate(test)) return; await page.waitForTimeout(100); }
  throw new Error('player did not load');
}
await ready(page.frameLocator('iframe.repoplay-frame').locator('audio'), (a) => a.readyState >= 1);
await dress(page, 'Open an audio or video file in your repository: a player appears above it.', { zoom: 1.5 });
await page.waitForTimeout(500);
writeFileSync(join(OUT, 'screenshot-1-1280x800.png'), await page.screenshot());

await page.goto('https://github.com/me/private/blob/main/README.md');
await page.locator('#l-wav + .repoplay-play').click();
await page.locator('#l-webm + .repoplay-play').click();
const video = page.frameLocator('iframe.repoplay-frame').nth(1).locator('video');
await ready(video, (v) => v.readyState >= 2);
await video.evaluate((v) => { v.currentTime = 0.5; });
await ready(page.frameLocator('iframe.repoplay-frame').nth(0).locator('audio'), (a) => a.readyState >= 1);
await dress(page, 'Links to media get a ▶ button that plays them inline. Private repositories too.', { zoom: 1.25 });
await page.evaluate(() => window.scrollTo(0, 0));
await page.waitForTimeout(500);
writeFileSync(join(OUT, 'screenshot-2-1280x800.png'), await page.screenshot());
await close();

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
