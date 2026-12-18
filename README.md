# RepoPlay

A Chrome extension that plays audio and video files from your GitHub repositories, private ones included, right on the page. No download, no server, no sign-in of its own.

- **On a file page** (`github.com/you/repo/blob/main/song.mp3`), a player appears above the file.
- **Next to links** to media files in READMEs, file lists, issues and pull requests, a small ▶ button opens a player inline.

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
npm run verify   # manifest check, unit tests, browser tests, zip in dist/
```

The browser tests load the real extension in Chromium against a local HTTPS stand-in for github.com (`tests/e2e/mock-github.mjs`), including a private repository behind a sign-in cookie.

## Licence

Code: [Apache-2.0](LICENSE). The test clip `tests/fixtures/hello.mp3` is CC BY 4.0, from Horizon Wanderer.
