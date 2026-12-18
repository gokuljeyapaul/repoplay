/* RepoPlay: recognising media files in GitHub repositories. Shared by the page script, the
 * player and the tests. No network, no storage. */
(function (root) {
  'use strict';
  // extension → [element kind, MIME type the browser needs to play it]
  const MEDIA = {
    mp3: ['audio', 'audio/mpeg'], wav: ['audio', 'audio/wav'], ogg: ['audio', 'audio/ogg'],
    oga: ['audio', 'audio/ogg'], opus: ['audio', 'audio/ogg'], m4a: ['audio', 'audio/mp4'],
    aac: ['audio', 'audio/aac'], flac: ['audio', 'audio/flac'], weba: ['audio', 'audio/webm'],
    mp4: ['video', 'video/mp4'], m4v: ['video', 'video/mp4'], webm: ['video', 'video/webm'],
    ogv: ['video', 'video/ogg'], mov: ['video', 'video/quicktime'],
  };

  /**
   * For a link to a media file in a GitHub repository (a /blob/ or /raw/ address), returns
   * where to fetch it and how to play it; otherwise null.
   */
  function mediaInfo(href, base) {
    let u;
    try { u = new URL(href, base); } catch (e) { return null; }
    if (u.origin !== 'https://github.com') return null;
    const parts = u.pathname.split('/'); // ['', owner, repo, 'blob' | 'raw', ref..., file]
    if (parts.length < 6 || (parts[3] !== 'blob' && parts[3] !== 'raw')) return null;
    let name;
    try { name = decodeURIComponent(parts[parts.length - 1]); } catch (e) { return null; }
    const dot = name.lastIndexOf('.');
    const ext = dot > 0 ? name.slice(dot + 1).toLowerCase() : '';
    const media = MEDIA[ext];
    if (!media) return null;
    parts[3] = 'raw';
    return { owner: parts[1], repo: parts[2], name, ext, kind: media[0], mime: media[1], rawUrl: 'https://github.com' + parts.join('/') };
  }

  const api = { mediaInfo, MEDIA };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.RepoPlay = api;
})(this);
