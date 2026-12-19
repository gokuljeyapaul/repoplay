# RepoPlay

A Chrome extension that plays audio and video files from your GitHub repositories, private ones included, right on the page. No download, no server, no sign-in of its own.

- **On a file page** (`github.com/you/repo/blob/main/song.mp3`), a player appears above the file.
- **Next to links** to media files in folders, READMEs, issues and pull requests, a small **Play** button. For audio, the button turns into pause, a red stop and the time, right where it was; it turns back into Play when the sound ends or you press stop. A video opens below its line, or in a row of its own below its file in a folder, so it never covers anything; it starts at once, has the same red stop, and closes when it ends. One thing plays at a time. That includes direct `raw.githubusercontent.com` links, Git LFS files, gists and files attached to releases.
- **A raw audio or video link opened in its own tab** plays in RepoPlay's player, with a link to open the original file.
- **Files of any size** start at once: the player streams them from GitHub as they play.
- **Files with no extension** (or a generic one like `.bin`) are recognised from their first bytes when you open them.
- **It looks like GitHub**, light or dark: it takes its colours from your GitHub theme. Play and pause, seek, speed (1×, 1.5×, 2×, 0.75×), mute and full screen; keyboard too (Space or K, arrows, M).

![RepoPlay in a folder, light theme: audio playing in its row, a video open below its file](docs/images/light.png)
![RepoPlay on a video file page, dark theme](docs/images/dark.png)

*Captured from RepoPlay running in Chromium on a local test page. See [docs/DESIGN.md](docs/DESIGN.md) for the design rules.*

**Try it** on the sample files in [docs/samples](docs/samples/README.md).

## What it plays

| | Files | Notes |
|---|---|---|
| Audio | mp3, wav, ogg, oga, opus, flac, weba, m4a, m4b, aac | m4a, m4b and aac need Google Chrome's built-in AAC support (all desktop Chrome has it) |
| Video | mp4, m4v, webm, ogv, mkv, 3gp, mov | Plays when the video inside is H.264, VP8, VP9 or AV1. HEVC (H.265), common in iPhone `.mov` files, plays only on computers with hardware support |
| No extension | recognised from the first bytes: MP3, AAC, WAV, Ogg, FLAC, WebM, Matroska, MP4, M4A, 3GP, MOV | Only on the file's own page, so a list of files doesn't trigger downloads |

When Chrome can't play a file, the player says so and points you to GitHub's Raw button.

## Where it works

| | |
|---|---|
| ✅ Public and private repositories you can open | Uses your existing GitHub sign-in, so it can never reach anything you can't |
| ✅ File pages, READMEs, file lists, issues, pull requests, comments | Links to `/blob/` and `/raw/` addresses |
| ✅ Direct `raw.githubusercontent.com` links | Including private links with a `?token=`; an expired one says so |
| ✅ Git LFS files | GitHub serves these from `media.githubusercontent.com`, which RepoPlay handles |
| ✅ A raw media link opened on its own in a tab | `raw.githubusercontent.com` and `media.githubusercontent.com` links to audio or video open in RepoPlay's player; **Open the original** gets you the file itself |
| ✅ Files attached to releases | `github.com/…/releases/download/…` links, private repositories included |
| ✅ Gists | Play buttons beside links to gist files with a media extension |
| ✅ Big files | Streamed as they play, so size doesn't matter. If Chrome can't stream one, RepoPlay downloads it instead, up to 200 MB |
| ❌ GitHub Enterprise on a company domain | Different addresses; not handled |

## Install

From the Chrome Web Store: *link once published*.

Or load it yourself:

1. Download this repository (or the `repoplay-extension` zip from a CI run) and unzip it.
2. Open `chrome://extensions`, turn on **Developer mode**.
3. Click **Load unpacked** and choose the `extension` folder.
4. Open a GitHub page with an audio or video file you can see.

## How it works

1. A content script runs only on `https://github.com/*` and `https://gist.github.com/*`.
2. When you press Play, it asks for the file the same way GitHub's own **Raw** button does: from `github.com/OWNER/REPO/raw/REF/PATH`, with your existing GitHub session, but only its first 64 bytes. GitHub answers with a short-lived link to `raw.githubusercontent.com`, or `media.githubusercontent.com` for Git LFS files.
3. GitHub's page security rules don't allow pages to play media from those hosts. So that link goes to a small player page that is part of the extension, shown in a frame, which streams the file from GitHub as it plays, in colours taken from your GitHub theme. If Chrome can't stream a file, the content script downloads it (up to 200 MB) and hands the player the bytes instead. If a stream breaks partway (the short-lived link expired), the player gets a fresh link and carries on where it was.
4. Release files and gist files come from hosts that don't let a GitHub page read them, so for those, the extension's background worker asks GitHub where the file is (again only its first 64 bytes, with your session for private releases).
5. A raw audio or video link opened in a tab is sent to the same player page, full size, by a browser rule (declarativeNetRequest) limited to GitHub's two raw-file hosts. **Open the original** adds `?repoplay=original`, which the rule lets through.

Nothing is stored, and nothing is sent anywhere except to GitHub's own hosts: `github.com`, `gist.github.com`, `raw.githubusercontent.com`, `media.githubusercontent.com`, `gist.githubusercontent.com`, and `release-assets.githubusercontent.com` or `objects.githubusercontent.com` for release files.

## Permissions

| Permission | Why |
|---|---|
| Runs on `github.com` and `gist.github.com` | To add Play buttons and players to GitHub pages |
| Access to GitHub's file hosts: `github.com`, `raw.githubusercontent.com`, `media.githubusercontent.com`, `gist.githubusercontent.com`, `release-assets.githubusercontent.com`, `objects.githubusercontent.com` | To stream files from them, follow release downloads, and read file sizes that GitHub doesn't let pages read |
| `declarativeNetRequestWithHostAccess` | To open raw audio and video links in RepoPlay's player instead of downloading them; it acts only on the hosts above |

No storage, no access to any other site, no data sent anywhere. `npm run check` fails the build if the manifest asks for anything beyond this list.

## Privacy

RepoPlay collects nothing. See [PRIVACY.md](PRIVACY.md).

## Limitations

- **GitHub changes.** RepoPlay relies on GitHub's page layout, its Raw links and its colour variables. A live check runs RepoPlay on real github.com before every release (see Releasing), so a change on GitHub's side shows up there first.
- **Git LFS** is checked against a stand-in that copies GitHub's documented behaviour and the real `media.githubusercontent.com` headers, not yet against a real LFS file.
- **Gists and release files** are checked against a stand-in. The release stand-in copies the real release host's headers (no access for pages, so RepoPlay asks through its background worker). Gist hosts couldn't be checked, so the stand-in assumes the worst. The live check plays a release file once this repository has a published release with one.
- **Autoplay**: Chrome can hold back sound until a click in the player; the player then shows Play (inline: "Press ▶ to play"). Automated Chrome always allows sound, so the tests can't check this.

## Develop

```sh
npm ci
npx playwright install chromium
npm run verify   # everything below, in order
```

| Command | What it does |
|---|---|
| `npm run check` | Manifest: exactly the permissions and sites listed above, every file present, version matches `package.json` |
| `npm test` | Unit tests (JUnit report in `results/unit.xml`) |
| `npm run e2e` | Browser tests: the real extension in Chromium (report in `results/e2e.xml`) |
| `npm run build` | The Web Store zip, `dist/repoplay-<version>.zip` |
| `npm run demo` | A captioned demo video, `demo-output/repoplay-demo.webm`, plus `demo-steps.md` saying what to look for at each moment |
| `npm run store-assets` | Store images in `dist/store/` (add `-- --icons` to also redraw the extension icons from `store/logo.svg`) |
| `npm run gate` | The release gate: test results, demo video, store package rules, store image sizes |
| `npm run live` | The live check: RepoPlay on real github.com against `docs/samples` (needs internet) |

The browser tests, demo and screenshots run against a local HTTPS stand-in for github.com (`tests/e2e/mock-github.mjs`), including a private repository behind a sign-in cookie.

## Releasing

`.github/workflows/pipeline.yml` runs on every push and pull request:

1. **tests**: unit and browser tests.
2. **demo video**: records the demo, kept for 30 days as the `demo-video` artifact.
3. **live check (github.com)**: RepoPlay on real github.com, playing every file in `docs/samples`, checking it takes GitHub's real colours, with screenshots.
4. **release gate**: checks the test results (tests ran, none failed or skipped), that the demo video exists and that every live check passed, builds the zip and checks it against the Chrome Web Store package rules.
5. **store images**: logo, store icon, promo tiles and screenshots, checked against the store's sizes. Runs only while the version is unpublished.

When `version` in `package.json` and `extension/manifest.json` is new, a push to `main` makes a **draft** GitHub release `v<version>` with the zip, its checksum, the demo video, screenshots from real github.com and the store images. Nothing is public until a person:

1. watches the demo video with `demo-steps.md`, and looks at the real-github.com screenshots,
2. loads the zip in Chrome and tries it on real github.com,
3. publishes the draft, and uploads the zip and images in the Chrome Web Store dashboard.

To release a new version, raise the version in both `package.json` and `extension/manifest.json` (`npm run check` fails if they differ).

## Licence

Code: [Apache-2.0](LICENSE). The spoken clip in `tests/fixtures/hello.mp3` and its copies in `docs/samples` are CC BY 4.0, from Horizon Wanderer. Changes are listed in [CHANGELOG.md](CHANGELOG.md).
