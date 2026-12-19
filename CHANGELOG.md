# Changelog

## 1.0.0

First public release.

- Plays audio and video from GitHub repositories, private ones included, on file pages and beside links in folders, READMEs, issues, pull requests and comments.
- Audio from a link plays in place: the Play button becomes pause, a red stop and the time, and turns back into Play when the sound ends or you press stop. Video opens below its line, or in a row below its file in a folder, never on top of the page; it starts at once, and its red stop (or the end of the video) closes it. One thing plays at a time.
- Formats: mp3, wav, ogg, oga, opus, flac, weba, m4a, m4b, aac, mp4, m4v, webm, ogv, mkv, 3gp, mov (as far as Chrome can play them).
- Direct `raw.githubusercontent.com` links, including private ones with a token, and Git LFS files on `media.githubusercontent.com`.
- Files attached to releases (private repositories included) and gist files.
- A raw audio or video link opened in its own tab plays in RepoPlay's player, with **Open the original** for the file itself.
- Files stream as they play, so big files start at once. If Chrome can't stream one, it is downloaded instead (up to 200 MB); if a stream breaks partway, the player gets a fresh link from GitHub and carries on.
- Files with no extension, or a generic one like `.bin`, are recognised from their first 64 bytes on their own page.
- A player that looks like GitHub, light or dark: play and pause, seek, speed, mute, full screen, keyboard control; download progress and plain error messages.
- If Chrome holds back sound until a click, the inline control says "Press ▶ to play" instead of sitting at 0:00.
- On a file page the player sits just below GitHub's file header (Raw, Copy, Download), clear of it.
- Permissions limited to GitHub's own hosts, plus one browser rule for raw links; no storage, nothing sent anywhere but GitHub.
