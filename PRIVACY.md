# RepoPlay privacy policy

RepoPlay does not collect, store, or send any data.

- It runs only on pages at `https://github.com` and `https://gist.github.com`.
- To play a file, it asks GitHub for it using your existing GitHub session, exactly like GitHub's own **Raw** button, and streams it as it plays. The file comes straight from GitHub's own hosts to your browser: `github.com`, `raw.githubusercontent.com`, `media.githubusercontent.com` (Git LFS files), `gist.githubusercontent.com` (gists), and `release-assets.githubusercontent.com` or `objects.githubusercontent.com` (release files).
- For a file with no extension, it reads only the first 64 bytes, to tell whether it is audio or video.
- If Chrome cannot stream a file, RepoPlay downloads it into your browser's memory (up to 200 MB); it is gone when you close the player or leave the page.
- When you open a raw audio or video link from GitHub in a tab, a browser rule shows it in RepoPlay's player instead. The rule acts only on `raw.githubusercontent.com` and `media.githubusercontent.com`, and RepoPlay never sees which pages you visit.
- RepoPlay has no server, no analytics, no tracking, and no storage. Its browser permissions are access to the GitHub hosts above, and the rule for raw links.

Questions: open an issue at https://github.com/gokuljeyapaul/repoplay/issues.
