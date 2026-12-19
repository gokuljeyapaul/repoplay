# Security

RepoPlay runs on github.com with your GitHub session, so security reports matter.

To report a problem, use GitHub's private reporting: the **Security** tab of this repository, then **Report a vulnerability**. Please don't open a public issue for it.

What RepoPlay does, in short: a content script on `github.com` and `gist.github.com` asks GitHub for media files with your session, exactly as GitHub's Raw button does, and passes the file's short-lived GitHub address (or, as a fallback, its bytes) to a player page inside the extension. The player accepts messages only from the GitHub page it is in, carrying a one-time code from its own address; it streams only from GitHub's own hosts, and only uses colour values that the browser confirms are colours. A background worker answers RepoPlay's own content script only, and only for release and gist files with a media extension. A browser rule sends raw audio and video links on GitHub's two raw-file hosts to the player. RepoPlay's permissions are limited to GitHub's hosts (checked by `npm run check`), and it stores nothing.
