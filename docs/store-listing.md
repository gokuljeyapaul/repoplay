# Chrome Web Store listing

**Name:** RepoPlay

**Summary (132 characters max):** Play audio and video files from your GitHub repositories, private ones included, right on the page.

**Category:** Developer Tools

**Description:** (no lists of file formats or other keywords: the store rejected 1.0.0 for "excessive keywords" over a formats list)

Listen to and watch media files in your GitHub repositories without downloading them.

• Open an audio or video file on GitHub and a player appears above it.
• Links to media files in folders, READMEs, issues and pull requests get a small Play button. Audio plays right there, with pause and stop; video opens below, never on top of anything.
• Looks like GitHub, in light or dark: play, seek, speed, mute and full screen, and it works from the keyboard.
• Works with private repositories you can already see. It uses your existing GitHub sign-in, just like GitHub's Raw button.
• Direct raw.githubusercontent.com links, Git LFS files, gists and release downloads play too; files with no extension are recognised from their first bytes.
• Open a raw audio or video link in a tab and it plays in RepoPlay's player.
• Big files start at once: they stream as they play.
• Plays the common audio and video formats that Chrome supports.

Private by design: no server, no tracking, no storage, and access to GitHub's own hosts only. Files go straight from GitHub to your browser.

Open source: https://github.com/gokuljeyapaul/repoplay

## Privacy tab

**Single purpose:** Play audio and video files hosted in GitHub repositories inline on github.com pages.

**Permission justification:**

- *Host permissions* (github.com, raw.githubusercontent.com, media.githubusercontent.com, gist.githubusercontent.com, release-assets.githubusercontent.com, objects.githubusercontent.com): these are GitHub's own file hosts. RepoPlay streams the media file the user pressed Play on from them, follows release downloads to where GitHub stores them, and reads file sizes that these hosts do not expose to web pages. It uses the user's existing GitHub session, as GitHub's Raw button does. The content script runs on github.com and gist.github.com only.
- *declarativeNetRequestWithHostAccess*: when the user opens a raw audio or video link on raw.githubusercontent.com or media.githubusercontent.com in a tab, one redirect rule shows it in the extension's player page instead of a bare download. The rule matches only those two hosts and media file extensions; RepoPlay never sees browsing history.

**Remote code:** No. All code is in the package.

**Data use:** RepoPlay does not collect or use any user data. (Tick none of the data types.) Certify: not sold, not used for unrelated purposes, not used for creditworthiness.

**Privacy policy URL:** https://github.com/gokuljeyapaul/repoplay/blob/main/PRIVACY.md

## Assets

Made by `npm run store-assets` (and the **store images** job, attached to each draft release) from `store/logo.svg`:

- Store icon: `icon-128.png` (128×128, artwork 96×96).
- Small promo tile: `promo-small-440x280.png`. Marquee: `promo-marquee-1400x560.png`.
- Screenshots: `screenshot-1-1280x800.png`, `screenshot-2-1280x800.png`, captured from RepoPlay running on the test stand-in. Replace them with screenshots from real github.com when you have them.
