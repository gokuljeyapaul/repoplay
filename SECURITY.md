# Security

RepoPlay runs on github.com with your GitHub session, so security reports matter.

To report a problem, use GitHub's private reporting: the **Security** tab of this repository, then **Report a vulnerability**. Please don't open a public issue for it.

What RepoPlay does, in short: a content script on `github.com` downloads media files with your session, exactly as GitHub's Raw button does, and passes the bytes to a player page inside the extension. The player accepts messages only from `https://github.com` carrying a one-time code from its own address, and only uses colour values that the browser confirms are colours. RepoPlay asks for no browser permissions and stores nothing.
