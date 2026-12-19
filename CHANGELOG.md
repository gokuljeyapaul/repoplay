# Changelog

## 1.0.0

First public release.

- Plays audio and video from GitHub repositories, private ones included, on file pages and beside links in READMEs, file lists, issues, pull requests and comments.
- Formats: mp3, wav, ogg, oga, opus, flac, weba, m4a, m4b, aac, mp4, m4v, webm, ogv, mkv, 3gp, mov (as far as Chrome can play them).
- Direct `raw.githubusercontent.com` links, including private ones with a token, and Git LFS files on `media.githubusercontent.com`.
- Files with no extension, or a generic one like `.bin`, are recognised from their first 64 bytes on their own page.
- A player that looks like GitHub, light or dark: play and pause, seek, speed, mute, full screen, keyboard control; download progress and plain error messages.
- On a file page the player sits just below GitHub's file header (Raw, Copy, Download), clear of it.
- No permissions, no background script, no storage, nothing sent anywhere but GitHub's own hosts.
