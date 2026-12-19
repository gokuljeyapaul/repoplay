# RepoPlay

A Chrome extension that plays audio and video files from your GitHub repositories, private ones included, right on the page. No download, no server, no sign-in of its own.

- **On a file page** (`github.com/you/repo/blob/main/song.mp3`), a player appears above the file.
- **Next to links** to media files in READMEs, file lists, issues and pull requests, a small **Play** button opens a player inline.
- **It looks like GitHub**, light or dark: it takes its colours from your GitHub theme. Play and pause, seek, speed (1×, 1.5×, 2×, 0.75×), mute and full screen; keyboard too (Space or K, arrows, M).

![RepoPlay in a README, light theme](docs/images/light.png)
![RepoPlay on a video file page, dark theme](docs/images/dark.png)

*Captured from RepoPlay running in Chromium on a local test page. See [docs/DESIGN.md](docs/DESIGN.md) for the design rules.*

Formats: mp3, wav, ogg, oga, opus, m4a, aac, flac, weba, mp4, m4v, webm, ogv, mov. What actually plays is up to your browser (see Limitations).

## Install

From the Chrome Web Store: *link once published*.

Or load it yourself:

1. Download this repository (or the `repoplay-extension` zip from a CI run) and unzip it.
2. Open `chrome://extensions`, turn on **Developer mode**.
3. Click **Load unpacked** and choose the `extension` folder.
4. Open a GitHub page with an audio or video file you can see.

## How it works

1. A content script runs only on `https://github.com/*`.
2. When it sees a media file, it fetches the file the same way GitHub's own **Raw** button does: from `github.com/OWNER/REPO/raw/REF/PATH`, with your existing GitHub session. For a private repository, GitHub answers with a short-lived link to `raw.githubusercontent.com`.
3. GitHub's page security rules don't allow pages to play media from that link. So the bytes are handed to a small player page that is part of the extension, shown in a frame. It plays them from memory with the right file type.

Nothing is stored, and nothing is sent anywhere except to GitHub itself.

## Permissions

RepoPlay asks for **no permissions**. It has no background script, no storage, and no access to other sites. `npm run check` fails the build if any of that changes.

## Privacy

RepoPlay collects nothing. See [PRIVACY.md](PRIVACY.md).

## Limitations

- **Formats.** Chrome can't play some files, for example many `.mov` files and some H.264/AAC files in Chromium builds without those codecs. The player says so when that happens.
- **Size.** Files over 200 MB aren't played inline; open them with GitHub's Raw button instead.
- **Git LFS.** Files stored with Git LFS haven't been tested yet.
- **GitHub changes.** RepoPlay relies on GitHub's page layout and its Raw links. The tests run against a local stand-in for GitHub that copies its security rules and redirects; if GitHub changes, a player may stop showing until RepoPlay is updated.

## Develop

```sh
npm ci
npx playwright install chromium
npm run verify   # everything below, in order
```

| Command | What it does |
|---|---|
| `npm run check` | Manifest: no permissions, every file present, version matches `package.json` |
| `npm test` | Unit tests (JUnit report in `results/unit.xml`) |
| `npm run e2e` | Browser tests: the real extension in Chromium (report in `results/e2e.xml`) |
| `npm run build` | The Web Store zip, `dist/repoplay-<version>.zip` |
| `npm run demo` | A captioned demo video, `demo-output/repoplay-demo.webm`, plus `demo-steps.md` saying what to look for at each moment |
| `npm run store-assets` | Store images in `dist/store/` (add `-- --icons` to also redraw the extension icons from `store/logo.svg`) |
| `npm run gate` | The release gate: test results, demo video, store package rules, store image sizes |

The browser tests, demo and screenshots run against a local HTTPS stand-in for github.com (`tests/e2e/mock-github.mjs`), including a private repository behind a sign-in cookie.

## Releasing

`.github/workflows/pipeline.yml` runs on every push and pull request:

1. **tests**: unit and browser tests.
2. **demo video**: records the demo, kept for 30 days as the `demo-video` artifact.
3. **release gate**: checks the test results (tests ran, none failed or skipped) and that the demo video exists, builds the zip and checks it against the Chrome Web Store package rules.
4. **store images**: logo, store icon, promo tiles and screenshots, checked against the store's sizes. Runs only while the version is unpublished.

When `version` in `package.json` and `extension/manifest.json` is new, a push to `main` makes a **draft** GitHub release `v<version>` with the zip, its checksum, the demo video and the store images. Nothing is public until a person:

1. watches the demo video with `demo-steps.md`,
2. loads the zip in Chrome and tries it on real github.com,
3. publishes the draft, and uploads the zip and images in the Chrome Web Store dashboard.

To release a new version, raise the version in both `package.json` and `extension/manifest.json` (`npm run check` fails if they differ).

## Licence

Code: [Apache-2.0](LICENSE). The test clip `tests/fixtures/hello.mp3` is CC BY 4.0, from Horizon Wanderer.
