/* RepoPlay page script. Runs on github.com only.
 *
 * - On the page of an audio or video file, shows a player above the file.
 * - Beside links to audio or video files in a repository, adds a small Play button that opens a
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

  // GitHub's own colour variables, so the player matches whichever GitHub theme is in use.
  const THEME_VARS = {
    bg: '--bgColor-default', surface: '--bgColor-muted', fg: '--fgColor-default', muted: '--fgColor-muted',
    border: '--borderColor-default', track: '--borderColor-default', accent: '--button-primary-bgColor-rest',
    'on-accent': '--button-primary-fgColor-rest', progress: '--fgColor-accent', danger: '--fgColor-danger',
    focus: '--focus-outlineColor', hover: '--bgColor-neutral-muted',
  };
  function pageTheme() {
    const css = getComputedStyle(document.documentElement);
    const theme = {};
    for (const [k, v] of Object.entries(THEME_VARS)) { const val = css.getPropertyValue(v).trim(); if (val) theme[k] = val; }
    // Light or dark: from the page's actual background.
    const m = /rgba?\(([\d.]+),\s*([\d.]+),\s*([\d.]+)/.exec(getComputedStyle(document.body).backgroundColor);
    if (m) theme.scheme = (0.2126 * m[1] + 0.7152 * m[2] + 0.0722 * m[3]) / 255 < 0.5 ? 'dark' : 'light';
    return theme;
  }

  const frames = new Map(); // nonce -> iframe, to size each frame to its player
  window.addEventListener('message', (e) => {
    if (e.origin !== EXT_ORIGIN || !e.data || e.data.type !== 'repoplay-frame') return;
    const frame = frames.get(e.data.nonce);
    const h = Number(e.data.height);
    if (!frame || !frame.isConnected) return frames.delete(e.data.nonce);
    if (!(h > 0 && h < 2000)) return;
    // Snap to the player's first size (a click must not land on a moving button); animate later changes.
    if (frame.style.height) frame.classList.add('repoplay-sized');
    frame.style.height = h + 'px';
  });

  function makePlayer(info) {
    const box = document.createElement('div');
    box.className = 'repoplay';
    const nonce = crypto.randomUUID();
    const frame = document.createElement('iframe');
    frame.className = 'repoplay-frame repoplay-' + info.kind;
    frame.title = 'RepoPlay: ' + info.name;
    frame.allow = 'autoplay; fullscreen';
    frame.src = chrome.runtime.getURL('player.html') + '#' + nonce;
    frames.set(nonce, frame);
    frame.addEventListener('load', () => load(info, frame, nonce), { once: true });
    box.append(frame);
    return box;
  }

  async function load(info, frame, nonce) {
    const theme = pageTheme();
    const send = (msg, transfer) => frame.contentWindow &&
      frame.contentWindow.postMessage(Object.assign({ type: 'repoplay', nonce, name: info.name, theme }, msg), EXT_ORIGIN, transfer || []);
    send({ state: 'loading' });
    try {
      // Same-origin request to github.com with your session; GitHub redirects to its raw-file
      // host with a short-lived token for private files.
      const res = await fetch(info.rawUrl, { credentials: 'same-origin' });
      if (!res.ok) throw new Error(res.status === 404 ? 'not found, or you don’t have access' : 'GitHub answered ' + res.status);
      const total = Number(res.headers.get('content-length') || 0);
      if (total > MAX_BYTES) throw new Error('it’s ' + Math.round(total / 1048576) + ' MB, over the 200 MB RepoPlay plays inline');
      // Read in pieces so the player can show progress.
      const reader = res.body.getReader();
      const chunks = [];
      let loaded = 0, last = 0;
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        chunks.push(value);
        loaded += value.byteLength;
        if (loaded > MAX_BYTES) { reader.cancel(); throw new Error('it’s over the 200 MB RepoPlay plays inline'); }
        const now = performance.now();
        if (now - last > 100) { last = now; send({ state: 'loading', loaded, total }); }
      }
      const bytes = new Uint8Array(loaded);
      let at = 0;
      for (const c of chunks) { bytes.set(c, at); at += c.byteLength; }
      send({ state: 'ready', kind: info.kind, mime: info.mime, buffer: bytes.buffer }, [bytes.buffer]);
    } catch (e) {
      send({ state: 'error', message: (e && e.message) || 'the network failed' });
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

  // The button's icon: a play triangle, and a cross shown while its player is open.
  const SVG = 'http://www.w3.org/2000/svg';
  function icon() {
    const svg = document.createElementNS(SVG, 'svg');
    svg.setAttribute('viewBox', '0 0 16 16');
    svg.setAttribute('aria-hidden', 'true');
    for (const [cls, d] of [['rp-p', 'M5 3.2v9.6a.6.6 0 0 0 .9.5l7.6-4.8a.6.6 0 0 0 0-1L5.9 2.7a.6.6 0 0 0-.9.5Z'], ['rp-x', 'M4.2 4.2l7.6 7.6m0-7.6-7.6 7.6']]) {
      const path = document.createElementNS(SVG, 'path');
      path.setAttribute('class', cls);
      path.setAttribute('d', d);
      svg.append(path);
    }
    return svg;
  }

  // Play buttons beside links to media files.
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
      btn.append(icon(), Object.assign(document.createElement('span'), { textContent: 'Play' }));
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
          btn.lastChild.textContent = 'Play';
          return;
        }
        btn.repoplayBox = makePlayer(info);
        btn.repoplayBox.classList.add('repoplay-inline');
        btn.after(btn.repoplayBox);
        btn.setAttribute('aria-expanded', 'true');
        btn.lastChild.textContent = 'Close';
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
