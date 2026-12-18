/* RepoPlay page script. Runs on github.com only.
 *
 * - On the page of an audio or video file, shows a player above the file.
 * - Beside links to audio or video files in a repository, adds a small ▶ button that opens a
 *   player under the link.
 *
 * The file is fetched with your own GitHub sign-in, exactly as the page's "Raw" button would,
 * so private repositories work for you and for no one else. The bytes go straight to the
 * player, which runs in the extension's own frame because GitHub's page rules do not allow
 * players from other sources. Nothing is stored or sent anywhere else.
 */
(() => {
  'use strict';
  const { mediaInfo } = globalThis.RepoPlay;
  const EXT_ORIGIN = new URL(chrome.runtime.getURL('')).origin;
  const MAX_BYTES = 200 * 1024 * 1024;

  function makePlayer(info) {
    const box = document.createElement('div');
    box.className = 'repoplay';
    const nonce = crypto.randomUUID();
    const frame = document.createElement('iframe');
    frame.className = 'repoplay-frame repoplay-' + info.kind;
    frame.title = 'RepoPlay: ' + info.name;
    frame.allow = 'autoplay; fullscreen';
    frame.src = chrome.runtime.getURL('player.html') + '#' + nonce;
    frame.addEventListener('load', () => load(info, frame, nonce), { once: true });
    box.append(frame);
    return box;
  }

  async function load(info, frame, nonce) {
    const send = (msg, transfer) => frame.contentWindow &&
      frame.contentWindow.postMessage(Object.assign({ type: 'repoplay', nonce, name: info.name }, msg), EXT_ORIGIN, transfer || []);
    send({ state: 'loading' });
    try {
      // Same-origin request to github.com with your session; GitHub redirects to its raw-file
      // host with a short-lived token for private files.
      const res = await fetch(info.rawUrl, { credentials: 'same-origin' });
      if (!res.ok) throw new Error(res.status === 404 ? 'not found, or you do not have access' : 'GitHub answered ' + res.status);
      const size = Number(res.headers.get('content-length') || 0);
      if (size > MAX_BYTES) throw new Error('too large to play here (' + Math.round(size / 1048576) + ' MB)');
      const buffer = await res.arrayBuffer();
      if (buffer.byteLength > MAX_BYTES) throw new Error('too large to play here');
      send({ state: 'ready', kind: info.kind, mime: info.mime, buffer }, [buffer]);
    } catch (e) {
      send({ state: 'error', message: (e && e.message) || 'network error' });
    }
  }

  // The player above a media file's own page.
  let pageBox = null, pageKey = null;
  function syncPagePlayer() {
    const info = mediaInfo(location.href);
    const key = info ? info.rawUrl : null;
    if (key === pageKey && (!key || (pageBox && pageBox.isConnected))) return;
    if (pageBox) pageBox.remove();
    pageBox = null; pageKey = null;
    if (!info) return;
    // Only on a real file page: GitHub's "not found" page has no file header.
    const anchor = document.getElementById('repos-sticky-header');
    if (!anchor) return;
    pageBox = makePlayer(info);
    pageBox.classList.add('repoplay-page');
    anchor.after(pageBox);
    pageKey = key;
  }

  // ▶ buttons beside links to media files.
  function enhanceLinks(root) {
    for (const a of root.querySelectorAll('a[href]:not([data-repoplay])')) {
      a.dataset.repoplay = '';
      if (a.closest('.repoplay, header, nav, [role=navigation], [data-testid=breadcrumbs-filename]')) continue;
      if (!a.textContent.trim()) continue;
      const info = mediaInfo(a.href);
      if (!info || info.rawUrl === (mediaInfo(location.href) || {}).rawUrl) continue;
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'repoplay-play';
      btn.textContent = '▶';
      btn.title = 'Play ' + info.name + ' here (RepoPlay)';
      btn.setAttribute('aria-label', 'Play ' + info.name);
      btn.setAttribute('aria-expanded', 'false');
      btn.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        if (btn.repoplayBox && btn.repoplayBox.isConnected) {
          btn.repoplayBox.remove();
          btn.repoplayBox = null;
          btn.setAttribute('aria-expanded', 'false');
          return;
        }
        btn.repoplayBox = makePlayer(info);
        btn.repoplayBox.classList.add('repoplay-inline');
        btn.after(btn.repoplayBox);
        btn.setAttribute('aria-expanded', 'true');
      });
      a.after(btn);
    }
  }

  // GitHub replaces parts of the page without reloading it, so look again after changes.
  let queued = false;
  function scan() {
    queued = false;
    syncPagePlayer();
    enhanceLinks(document.querySelector('main') || document.body);
  }
  function queue() { if (!queued) { queued = true; requestAnimationFrame(scan); } }
  new MutationObserver(queue).observe(document.body, { childList: true, subtree: true });
  for (const ev of ['popstate', 'turbo:load', 'pjax:end']) window.addEventListener(ev, queue);
  document.addEventListener('turbo:load', queue);
  scan();
})();
