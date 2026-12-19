// Records a captioned walkthrough of RepoPlay in a real Chromium, for a person to watch
// and check before a release. Writes demo-output/repoplay-demo.webm and demo-steps.md.
// Fails (exit 1) if any step does not happen.
import { mkdirSync, rmSync, writeFileSync, readFileSync, renameSync } from 'node:fs';
import { join } from 'node:path';
import { launch, dress, playerReady, miniReady } from '../tests/e2e/harness.mjs';

const OUT = 'demo-output';
const SIZE = { width: 1280, height: 800 };
const { version } = JSON.parse(readFileSync('extension/manifest.json', 'utf8'));
rmSync(OUT, { recursive: true, force: true });
mkdirSync(join(OUT, 'raw'), { recursive: true });

const { page, close } = await launch(8600, { viewport: SIZE, recordVideo: { dir: join(OUT, 'raw'), size: SIZE } });
const t0 = Date.now();
const steps = [];
const pause = (ms) => page.waitForTimeout(ms);
const frames = () => page.frameLocator('iframe.repoplay-frame');

async function step(caption, expected, action) {
  const at = ((Date.now() - t0) / 1000).toFixed(1);
  await action();
  await dress(page, caption);
  steps.push({ at, caption, expected });
  console.log(`[${at}s] ${caption}`);
}
// Presses the player's own play button, looping the short test clips so the moving
// time stays visible while the caption is on screen.
async function playUntilMoving(nth) {
  const player = await playerReady(page, nth);
  const media = player.locator('audio, video');
  await media.evaluate((m) => { m.loop = true; });
  // A video opened from a link starts by itself; elsewhere, press the player's play button.
  await pause(300);
  if (await media.evaluate((m) => m.paused)) await player.locator('#play').click();
  for (let i = 0; i < 50; i++) {
    if ((await media.evaluate((m) => m.currentTime)) > 0) return;
    await pause(100);
  }
  throw new Error('media did not start playing');
}
// The inline audio control starts by itself (pressing Play asked for it); loop the short clip
// so the time keeps moving on screen.
async function miniMoving(nth) {
  const mini = await miniReady(page, nth);
  const media = mini.locator('audio');
  await media.evaluate((m) => { m.loop = true; if (m.paused) m.play(); });
  for (let i = 0; i < 50; i++) {
    if ((await media.evaluate((m) => m.currentTime)) > 0) return mini;
    await pause(100);
  }
  throw new Error('audio did not start playing');
}
const rowPlay = (file) => page.locator(`tr[data-file="${file}"] .react-directory-row-name-cell-large-screen .repoplay-play`);

try {
  await step('Signed out, a private file looks like it does not exist. RepoPlay adds nothing.',
    'A "404" page with no player and no Play buttons.', async () => {
      await page.goto('https://github.com/me/private/blob/main/audio/hello.mp3');
      if (await page.locator('.repoplay').count()) throw new Error('player shown while signed out');
    });
  await pause(3000);

  await step('Signed in, an audio file in a private repository gets a player above it.',
    'A player above the file; it starts and its time moves.', async () => {
      await page.goto('https://github.com/login');
      await page.goto('https://github.com/me/private/blob/main/audio/hello.mp3');
      await playUntilMoving(0);
    });
  await pause(4000);

  await step('In a README, links to audio and video get a Play button.',
    'Eight Play buttons: hello.mp3, tone.wav, clip.webm, missing.mp3, clip.mkv, lfs-take.mp3, and the two raw links. None next to notes.md or recording.', async () => {
      await page.goto('https://github.com/me/private/blob/main/README.md');
      await page.locator('.repoplay-play').nth(7).waitFor({ timeout: 15000 });
      if ((await page.locator('.repoplay-play').count()) !== 8) throw new Error('expected 8 play buttons');
    });
  await pause(3000);

  await step('Press Play next to tone.wav: it plays right there, and the button becomes pause, stop and time.',
    'Where the Play button was: a small control with pause (green), stop (square) and the time, moving.', async () => {
      await page.locator('#l-wav + .repoplay-play').click();
      await miniMoving(0);
    });
  await pause(3500);

  await step('A video opens below its line, sized to the video. Starting it pauses tone.wav: one at a time.',
    'A video player under clip.webm, no bigger than twice the small clip, playing; tone.wav’s control shows play (paused).', async () => {
      await page.locator('#l-webm + .repoplay-play').click();
      await playUntilMoving(0);
      const wav = page.frameLocator('iframe.repoplay-mini').nth(0).locator('audio');
      for (let i = 0; i < 30 && !(await wav.evaluate((a) => a.paused)); i++) await pause(100);
      if (!(await wav.evaluate((a) => a.paused))) throw new Error('tone.wav kept playing');
    });
  await pause(4000);

  await step('A file that is not there says so, instead of failing silently.',
    'Beside missing.mp3: a red warning sign and "Can’t load"; hovering shows "not found, or you don’t have access".', async () => {
      await page.locator('#l-gone + .repoplay-play').click();
      await page.frameLocator('iframe.repoplay-mini').nth(1).locator('#pill[data-state="error"]').waitFor({ timeout: 15000 });
    });
  await pause(3500);

  await step('Stop (the square) closes a control; the Close button closes a video.',
    'tone.wav and missing.mp3 get their Play buttons back; the video under clip.webm closes.', async () => {
      for (const n of [1, 0]) await page.frameLocator('iframe.repoplay-mini').nth(n).locator('#stop').click();
      await page.locator('#l-webm + .repoplay-play').click();
      if ((await page.locator('iframe.repoplay-mini, iframe.repoplay-frame').count()) !== 0) throw new Error('not all closed');
    });
  await pause(3000);

  await step('Git LFS files and direct raw links play too.',
    'Controls beside lfs-take.mp3 and "raw link to tone.wav"; the second one plays (starting it paused the first).', async () => {
      await page.locator('#l-lfs + .repoplay-play').click();
      await miniMoving(0);
      await page.locator('#l-rawhost + .repoplay-play').click();
      await miniMoving(1);
    });
  await pause(4000);

  await step('In a folder: audio plays in its own row, and a video opens in a row of its own below. Nothing is covered.',
    'The folder "media": hello.mp3’s row shows the control, playing; a video row under clip.webm, playing; every other row and Play button visible.', async () => {
      await page.goto('https://github.com/me/private/tree/main/media');
      await rowPlay('hello.mp3').click();
      await miniMoving(0);
      await rowPlay('clip.webm').click();
      await playUntilMoving(0);
    });
  await pause(4500);

  await step('A file with no extension: RepoPlay looks at its first bytes, and plays it if it is media.',
    'The page of "recording" (no extension) shows a player labelled MP3, and it plays.', async () => {
      await page.goto('https://github.com/me/private/blob/main/audio/recording');
      await playUntilMoving(0);
    });
  await pause(3500);

  await step('In GitHub’s dark theme, the player turns dark too.',
    'A video file page in the dark theme: the player is dark too, and plays.', async () => {
      await page.goto('https://github.com/me/private/blob/main/video/showcase.webm?theme=dark');
      await playUntilMoving(0);
    });
  await pause(4000);

  await step(`End of demo. RepoPlay ${version}.`, 'This caption.', async () => {});
  await pause(2000);
} catch (e) {
  console.error('demo failed:', e.message);
  await close();
  process.exit(1);
}

const video = page.video();
await close(); // the video file is complete once the browser closes
renameSync(await video.path(), join(OUT, 'repoplay-demo.webm'));
rmSync(join(OUT, 'raw'), { recursive: true, force: true });

writeFileSync(join(OUT, 'demo-steps.md'), [
  `# RepoPlay ${version} demo: what to check`,
  '',
  'Watch `repoplay-demo.webm`. At each time, the caption at the bottom says what is happening; check you see what the last column says.',
  'The pages are a local stand-in for github.com (plain styling), with a private repository behind a sign-in.',
  '',
  '| Time | Caption | You should see |',
  '|---|---|---|',
  ...steps.map((s) => `| ${s.at}s | ${s.caption} | ${s.expected} |`),
  '',
].join('\n'));
console.log(`saved ${OUT}/repoplay-demo.webm and ${OUT}/demo-steps.md`);
