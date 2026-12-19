# Chrome Web Store listing

**Name:** RepoPlay

**Summary (132 characters max):** Play audio and video files from your GitHub repositories, private ones included, right on the page.

**Category:** Developer Tools

**Description:**

Listen to and watch media files in your GitHub repositories without downloading them.

• Open an audio or video file on GitHub and a player appears above it.
• Links to media files in folders, READMEs, issues and pull requests get a small Play button. Audio plays right there, with pause and stop; video opens below, never on top of anything.
• Looks like GitHub, in light or dark: play, seek, speed, mute and full screen, and it works from the keyboard.
• Works with private repositories you can already see. It uses your existing GitHub sign-in, just like GitHub's Raw button.
• Direct raw.githubusercontent.com links and Git LFS files play too; files with no extension are recognised from their first bytes.
• Formats: mp3, wav, ogg, opus, flac, m4a, aac, mp4, webm, mkv, 3gp, mov and more, as far as Chrome can play them.

Private by design: no permissions, no server, no tracking. Files go straight from GitHub to your browser and are played from memory.

Open source: https://github.com/gokuljeyapaul/repoplay

## Privacy tab

**Single purpose:** Play audio and video files hosted in GitHub repositories inline on github.com pages.

**Permission justification:** RepoPlay requests no permissions. Its content script runs on https://github.com/* only, to find media files and play them. It downloads those files from GitHub's own hosts (github.com, raw.githubusercontent.com, media.githubusercontent.com) with the user's existing session, as GitHub's Raw button does.

**Remote code:** No. All code is in the package.

**Data use:** RepoPlay does not collect or use any user data. (Tick none of the data types.) Certify: not sold, not used for unrelated purposes, not used for creditworthiness.

**Privacy policy URL:** https://github.com/gokuljeyapaul/repoplay/blob/main/PRIVACY.md

## Assets

Made by `npm run store-assets` (and the **store images** job, attached to each draft release) from `store/logo.svg`:

- Store icon: `icon-128.png` (128×128, artwork 96×96).
- Small promo tile: `promo-small-440x280.png`. Marquee: `promo-marquee-1400x560.png`.
- Screenshots: `screenshot-1-1280x800.png`, `screenshot-2-1280x800.png`, captured from RepoPlay running on the test stand-in. Replace them with screenshots from real github.com when you have them.
