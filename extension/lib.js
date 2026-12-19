/* RepoPlay: recognising media files in GitHub repositories. Shared by the page script and the
 * tests. No network, no storage. */
(function (root) {
  'use strict';
  // extension → [element kind, MIME type the browser needs to play it]
  const MEDIA = {
    mp3: ['audio', 'audio/mpeg'], wav: ['audio', 'audio/wav'], ogg: ['audio', 'audio/ogg'],
    oga: ['audio', 'audio/ogg'], opus: ['audio', 'audio/ogg'], m4a: ['audio', 'audio/mp4'],
    m4b: ['audio', 'audio/mp4'], aac: ['audio', 'audio/aac'], flac: ['audio', 'audio/flac'],
    weba: ['audio', 'audio/webm'],
    mp4: ['video', 'video/mp4'], m4v: ['video', 'video/mp4'], webm: ['video', 'video/webm'],
    ogv: ['video', 'video/ogg'], mov: ['video', 'video/quicktime'], mkv: ['video', 'video/x-matroska'],
    '3gp': ['video', 'video/3gpp'],
  };
  // Files with these extensions, or none, may be media under another name: worth a look at
  // their first bytes when opened on their own page.
  const SNIFF_EXT = new Set(['', 'bin', 'dat', 'data', 'raw', 'tmp']);
  // Names without an extension that are always text.
  const TEXT_NAMES = new Set(['makefile', 'dockerfile', 'license', 'licence', 'readme', 'changelog', 'authors',
    'contributors', 'copying', 'notice', 'codeowners', 'gemfile', 'rakefile', 'procfile', 'vagrantfile', 'jenkinsfile', 'brewfile']);

  const decode = (s) => { try { return decodeURIComponent(s); } catch (e) { return null; } };

  /**
   * Where a link to a file in a GitHub repository can be downloaded from, or null.
   *  - github.com/OWNER/REPO/blob|raw/REF/PATH  → github.com/OWNER/REPO/raw/REF/PATH (your session)
   *  - raw.githubusercontent.com/OWNER/REPO/REF/PATH[?token=…] → as given
   *  - media.githubusercontent.com/media/OWNER/REPO/REF/PATH[?token=…] (Git LFS) → as given
   *  - github.com/OWNER/REPO/releases/download/TAG/FILE (a release download) → as given, via 'release'
   *  - gist.githubusercontent.com/OWNER/GIST/raw/[SHA/]FILE (a gist's raw file) → as given, via 'gist'
   */
  function locate(href, base) {
    let u;
    try { u = new URL(href, base); } catch (e) { return null; }
    if (u.protocol !== 'https:') return null;
    const parts = u.pathname.split('/');
    let owner, repo, rawUrl, via;
    if (u.host === 'github.com' && parts[3] === 'releases') {
      // ['', owner, repo, 'releases', 'download', tag, file]
      if (parts.length !== 7 || parts[4] !== 'download' || !parts[5] || !parts[6]) return null;
      [owner, repo, via] = [parts[1], parts[2], 'release'];
      rawUrl = 'https://github.com' + u.pathname;
    } else if (u.host === 'gist.githubusercontent.com') {
      // ['', owner, gist, 'raw', (sha,) file]
      if ((parts.length !== 5 && parts.length !== 6) || parts[3] !== 'raw') return null;
      [owner, repo, via] = [parts[1], parts[2], 'gist'];
      rawUrl = u.origin + u.pathname;
    } else if (u.host === 'github.com') {
      // ['', owner, repo, 'blob' | 'raw', ref..., file]
      if (parts.length < 6 || (parts[3] !== 'blob' && parts[3] !== 'raw')) return null;
      [owner, repo] = [parts[1], parts[2]];
      parts[3] = 'raw';
      rawUrl = 'https://github.com' + parts.join('/');
    } else if (u.host === 'raw.githubusercontent.com') {
      // ['', owner, repo, ref..., file]
      if (parts.length < 5) return null;
      [owner, repo] = [parts[1], parts[2]];
      rawUrl = u.origin + u.pathname + u.search;
    } else if (u.host === 'media.githubusercontent.com') {
      // ['', 'media', owner, repo, ref..., file]
      if (parts.length < 6 || parts[1] !== 'media') return null;
      [owner, repo] = [parts[2], parts[3]];
      rawUrl = u.origin + u.pathname + u.search;
    } else return null;
    const name = decode(parts[parts.length - 1]);
    if (!name || !owner || !repo) return null;
    const dot = name.lastIndexOf('.');
    const ext = dot > 0 ? name.slice(dot + 1).toLowerCase() : '';
    return via ? { owner, repo, name, ext, rawUrl, via } : { owner, repo, name, ext, rawUrl };
  }

  /** For a link to a media file in a GitHub repository: where to fetch it and how to play it. */
  function mediaInfo(href, base) {
    const f = locate(href, base);
    const media = f && MEDIA[f.ext];
    if (!media) return null;
    const info = { owner: f.owner, repo: f.repo, name: f.name, ext: f.ext, kind: media[0], mime: media[1], rawUrl: f.rawUrl };
    if (f.via) info.via = f.via;
    return info;
  }

  /** Any file in a GitHub repository; sniff says whether its first bytes are worth a look. */
  function fileInfo(href, base) {
    const f = locate(href, base);
    if (!f) return null;
    const sniffable = !MEDIA[f.ext] && SNIFF_EXT.has(f.ext) && !f.name.startsWith('.') && !TEXT_NAMES.has(f.name.toLowerCase());
    return Object.assign(f, { sniff: sniffable });
  }

  /** What a file is from its first bytes (at least 12, ideally 64): {kind, mime, label} or null. */
  function sniff(b) {
    if (!b || b.length < 12) return null;
    const at = (i, s) => { for (let k = 0; k < s.length; k++) if (b[i + k] !== s.charCodeAt(k)) return false; return true; };
    const has = (s) => { for (let i = 0; i + s.length <= b.length; i++) if (at(i, s)) return true; return false; };
    const r = (kind, mime, label) => ({ kind, mime, label });
    if (at(0, 'ID3')) return r('audio', 'audio/mpeg', 'MP3');
    if (b[0] === 0xff && (b[1] & 0xe0) === 0xe0) {
      if ((b[1] & 0x06) === 0) return r('audio', 'audio/aac', 'AAC'); // ADTS: layer bits 00
      return r('audio', 'audio/mpeg', 'MP3'); // MPEG audio frame
    }
    if (at(0, 'RIFF') && at(8, 'WAVE')) return r('audio', 'audio/wav', 'WAV');
    if (at(0, 'OggS')) return has('theora') ? r('video', 'video/ogg', 'OGV') : r('audio', 'audio/ogg', 'OGG');
    if (at(0, 'fLaC')) return r('audio', 'audio/flac', 'FLAC');
    if (b[0] === 0x1a && b[1] === 0x45 && b[2] === 0xdf && b[3] === 0xa3) {
      return has('webm') ? r('video', 'video/webm', 'WEBM') : r('video', 'video/x-matroska', 'MKV');
    }
    if (at(4, 'ftyp')) {
      if (at(8, 'M4A ') || at(8, 'M4B ') || at(8, 'M4P ')) return r('audio', 'audio/mp4', 'M4A');
      if (at(8, '3gp') || at(8, '3g2')) return r('video', 'video/3gpp', '3GP');
      if (at(8, 'qt  ')) return r('video', 'video/quicktime', 'MOV');
      return r('video', 'video/mp4', 'MP4');
    }
    return null;
  }

  // Raw media links opened on their own in a tab, which RepoPlay opens in its player instead of
  // letting Chrome download them: a media file name on the raw or Git LFS host (RE2 syntax, for
  // Chrome's request rules; matched without regard to case).
  const RAW_TAB_REGEX = '^https://(?:raw|media)\\.githubusercontent\\.com/[^?#]+\\.(?:' +
    Object.keys(MEDIA).join('|') + ')(?:[?#].*)?$';

  // Hosts the player may stream from: GitHub's own file hosts, over https.
  const SOURCE_HOSTS = new Set(['github.com', 'raw.githubusercontent.com', 'media.githubusercontent.com',
    'gist.githubusercontent.com', 'release-assets.githubusercontent.com', 'objects.githubusercontent.com']);
  function allowedSource(href) {
    let u;
    try { u = new URL(href); } catch (e) { return false; }
    return u.protocol === 'https:' && SOURCE_HOSTS.has(u.host);
  }

  const api = { mediaInfo, fileInfo, sniff, MEDIA, RAW_TAB_REGEX, allowedSource };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.RepoPlay = api;
})(this);
