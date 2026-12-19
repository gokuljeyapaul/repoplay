/* RepoPlay page script. Runs on github.com only.
 *
 * - On the page of an audio or video file, shows a player above the file.
 * - Beside links to audio or video files in a repository (READMEs, folder lists, issues…), adds
 *   a small Play button. For audio, the button turns into a small control in its place: play or
 *   pause, stop, time. For video, a player opens below the line, or in a row of its own below a
 *   table row, so it never covers anything.
 *
 * The file is opened with your own GitHub sign-in, exactly as the page's "Raw" button would,
 * so private repositories work for you and for no one else: this script asks GitHub for the
 * file's first bytes, and GitHub answers with the file's short-lived address on its raw-file
 * host. The player streams from that address as it plays, so a file of any size starts at once.
 * The player runs in the extension's own frame because GitHub's page rules do not allow players
 * from other sources. If Chrome cannot stream a file, the file is downloaded here (up to 200 MB)
 * and handed to the player instead. Release files and gist files come from hosts that do not let
 * this page read them, so the extension's background worker asks GitHub for those.
 * Nothing is stored or sent anywhere else.
 */
(() => {
  'use strict';
  const { mediaInfo, fileInfo, sniff } = globalThis.RepoPlay;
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
    // Light or dark: from the page's actual background, ignoring transparent ones. With none,
    // the player follows the system setting.
    for (const el of [document.body, document.documentElement]) {
      const m = /rgba?\(([\d.]+),\s*([\d.]+),\s*([\d.]+)(?:,\s*([\d.]+))?/.exec(getComputedStyle(el).backgroundColor);
      if (!m || (m[4] !== undefined && Number(m[4]) < 0.5)) continue;
      theme.scheme = (0.2126 * m[1] + 0.7152 * m[2] + 0.0722 * m[3]) / 255 < 0.5 ? 'dark' : 'light';
      break;
    }
    return theme;
  }

  // nonce -> { frame, onStop, info, send, tries }: to size each frame to its content, close it,
  // pause the others, and answer it when its stream fails.
  const frames = new Map();
  window.addEventListener('message', (e) => {
    if (e.origin !== EXT_ORIGIN || !e.data || e.data.type !== 'repoplay-frame') return;
    const entry = frames.get(e.data.nonce);
    if (!entry || !entry.frame.isConnected) return frames.delete(e.data.nonce);
    const { frame } = entry;
    if (e.data.action === 'stop') return entry.onStop && entry.onStop(e.data.ended === true);
    // Chrome could not stream the file: download it and hand over the bytes instead.
    if (e.data.action === 'fallback' && entry.send && !entry.fellBack) { entry.fellBack = true; return download(entry.info, entry.send); }
    // The stream broke partway (most likely its short-lived address expired): get a fresh address.
    if (e.data.action === 'refresh' && entry.send) {
      entry.tries = (entry.tries || 0) + 1;
      return entry.tries <= 3 ? stream(entry.info, entry.send) : entry.send({ state: 'error', message: 'the connection to GitHub keeps dropping' });
    }
    if (e.data.action === 'playing') {
      // One sound at a time: starting one pauses every other.
      for (const [nonce, other] of frames) {
        if (other === entry) continue;
        if (!other.frame.isConnected) { frames.delete(nonce); continue; }
        other.frame.contentWindow.postMessage({ type: 'repoplay', nonce, command: 'pause' }, EXT_ORIGIN);
      }
      return;
    }
    const w = Number(e.data.width);
    if (w > 0 && w < 600) frame.style.width = w + 'px';
    const h = Number(e.data.height);
    if (!(h > 0 && h < 2000)) return;
    // Snap to the player's first size (a click must not land on a moving button); animate later changes.
    if (frame.style.height) frame.classList.add('repoplay-sized');
    frame.style.height = h + 'px';
  });

  // A frame showing the full player (page 'player') or the small inline control (page 'mini').
  function makeFrame(info, kind, onStop) {
    const nonce = crypto.randomUUID();
    const frame = document.createElement('iframe');
    frame.className = kind === 'mini' ? 'repoplay-mini' : 'repoplay-frame repoplay-' + info.kind;
    frame.title = 'RepoPlay: ' + info.name;
    frame.allow = 'autoplay; fullscreen';
    frame.src = chrome.runtime.getURL(kind + '.html') + '#' + nonce;
    frames.set(nonce, { frame, onStop, info });
    frame.addEventListener('load', () => load(info, frame, nonce), { once: true });
    return frame;
  }

  function makePlayer(info, onStop) {
    const box = document.createElement('div');
    box.className = 'repoplay';
    box.append(makeFrame(info, 'player', onStop));
    return box;
  }

  async function load(info, frame, nonce) {
    const theme = pageTheme();
    const send = (msg, transfer) => frame.contentWindow &&
      frame.contentWindow.postMessage(Object.assign({ type: 'repoplay', nonce, name: info.name, theme, link: !!info.link }, msg), EXT_ORIGIN, transfer || []);
    const entry = frames.get(nonce);
    if (entry) entry.send = send;
    send({ state: 'loading' });
    stream(info, send);
  }

  function failure(info, e) {
    if (e && e.status) {
      const viaLink = !info.rawUrl.startsWith('https://github.com/') || info.via === 'release';
      return e.status === 404 ? (viaLink ? 'not found, or the link has expired' : 'not found, or you don’t have access')
        : e.status === 429 ? 'GitHub is limiting downloads right now; try again in a minute'
        : 'GitHub answered ' + e.status;
    }
    // fetch() itself failing means the connection failed or was refused.
    return e instanceof TypeError || (e && e.network) ? 'the download failed; check your connection' : (e && e.message) || 'the download failed';
  }

  // Finds where the file really is, its size, and its first bytes, without downloading it.
  async function resolve(info) {
    if (info.via === 'release' || info.via === 'gist') {
      // These hosts do not let a page read them; the background worker may (see background.js).
      const r = await chrome.runtime.sendMessage({ type: 'resolve', url: info.rawUrl });
      if (!r || r.error) throw Object.assign(new Error(r ? r.error : 'the download failed'), { network: !!(r && r.network) });
      return r;
    }
    // Same-origin request to github.com with your session; GitHub redirects to its raw-file
    // host with a short-lived token for private files. Only the first 64 bytes are asked for.
    const res = await fetch(info.rawUrl, { credentials: 'same-origin', headers: { Range: 'bytes=0-63' } });
    const r = { ok: res.ok, status: res.status, url: res.url, total: 0, head: null };
    if (!res.ok) return r;
    const range = /\/(\d+)\s*$/.exec(res.headers.get('content-range') || '');
    // GitHub's raw host does not let pages read the size of a partial answer; the background worker may.
    if (range) r.total = Number(range[1]);
    else if (res.status === 206) r.total = await chrome.runtime.sendMessage({ type: 'size', url: r.url }).catch(() => 0) || 0;
    else r.total = Number(res.headers.get('content-length') || 0);
    const reader = res.body.getReader();
    const { value } = await reader.read();
    reader.cancel().catch(() => {});
    r.head = value ? Array.from(value.subarray(0, 64)) : null;
    return r;
  }

  async function stream(info, send) {
    try {
      const r = await resolve(info);
      if (!r.ok) throw { status: r.status };
      send({ state: 'ready', src: r.url, total: r.total, kind: info.kind, mime: info.mime, label: info.label });
    } catch (e) {
      send({ state: 'error', message: failure(info, e) });
    }
  }

  // The fallback: download the whole file (up to 200 MB) and hand the bytes to the player.
  async function download(info, send) {
    send({ state: 'loading' });
    try {
      const res = info.via ? null : await fetch(info.rawUrl, { credentials: 'same-origin' });
      if (!res) throw new Error('Chrome can’t play this file');
      if (!res.ok) throw { status: res.status };
      const total = Number(res.headers.get('content-length') || 0);
      if (total > MAX_BYTES) throw new Error('Chrome can’t stream it, and at ' + Math.round(total / 1048576) + ' MB it’s over the 200 MB RepoPlay downloads');
      // Read in pieces so the player can show progress.
      const reader = res.body.getReader();
      const chunks = [];
      let loaded = 0, last = 0;
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        chunks.push(value);
        loaded += value.byteLength;
        if (loaded > MAX_BYTES) { reader.cancel(); throw new Error('Chrome can’t stream it, and it’s over the 200 MB RepoPlay downloads'); }
        const now = performance.now();
        if (now - last > 100) { last = now; send({ state: 'loading', loaded, total }); }
      }
      const bytes = new Uint8Array(loaded);
      let at = 0;
      for (const c of chunks) { bytes.set(c, at); at += c.byteLength; }
      send({ state: 'ready', kind: info.kind, mime: info.mime, label: info.label, buffer: bytes.buffer }, [bytes.buffer]);
    } catch (e) {
      send({ state: 'error', message: failure(info, e) });
    }
  }

  // The player above a media file's own page.
  let pageBox = null, pageKey = null;
  function syncPagePlayer() {
    const info = mediaInfo(location.href);
    const file = info ? null : fileInfo(location.href);
    const key = info ? info.rawUrl : file && file.sniff ? 'sniff:' + file.rawUrl : null;
    if (key === pageKey && (!key || (pageBox && pageBox.isConnected) || sniffing === key)) return;
    if (pageBox) pageBox.remove();
    pageBox = null; pageKey = null; sniffing = null;
    if (!key) return;
    // Only on a real file page: GitHub's "not found" page has no file header.
    if (!document.getElementById('repos-sticky-header')) return;
    pageKey = key;
    if (info) return placePagePlayer(info);
    // No media extension: look at the file's first bytes.
    sniffing = key;
    sniffFile(file).then((found) => {
      if (sniffing !== key) return; // moved on meanwhile
      sniffing = null;
      if (found) placePagePlayer(Object.assign({}, file, found));
    });
  }
  let sniffing = null;
  function placePagePlayer(info) {
    const anchor = document.getElementById('repos-sticky-header');
    if (!anchor) return;
    pageBox = makePlayer(info);
    pageBox.classList.add('repoplay-page');
    // GitHub draws the file's header bar (Raw, Copy, Download) absolutely inside a zero-height
    // sticky element, and its content section keeps clear of the bar with a top margin. So the
    // player goes at the top of that section; right after the sticky element it would sit under the bar.
    let section = null;
    for (let n = anchor.nextElementSibling; n && !section; n = n.nextElementSibling) {
      if (/blobContentWrapper/.test(n.className)) section = n.querySelector(':scope > section') || n;
    }
    if (section) section.prepend(pageBox);
    else anchor.after(pageBox);
  }
  // Fetches only the first 64 bytes (a range request), and recognises the format from them.
  async function sniffFile(file) {
    try {
      const r = await resolve(file);
      return r.ok && r.head ? sniff(new Uint8Array(r.head)) : null;
    } catch (e) {
      return null;
    }
  }

  // Puts an inline player below the rest of the line the button is on, so it never splits a
  // sentence: after any text or inline elements that follow, before a nested list or block.
  const BLOCK = /^(UL|OL|DL|DIV|P|TABLE|BLOCKQUOTE|PRE|H[1-6]|DETAILS|SECTION|ARTICLE|FIGURE|HR)$/;
  function placeAfterLine(btn, box) {
    let at = btn;
    while (at.nextSibling) {
      const n = at.nextSibling;
      if (n.nodeType === 1 && (BLOCK.test(n.tagName) || n.classList.contains('repoplay') || n.tagName === 'BR')) break;
      at = n;
    }
    at.after(box);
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

  // Audio: the Play button turns into a small control in the same place (play or pause, stop,
  // time). Stop turns it back into the Play button.
  function openMini(btn, info) {
    const frame = makeFrame(info, 'mini', (ended) => {
      // Stop pressed: focus goes back to Play. Played to the end: focus moves only if it was in the control.
      const hadFocus = document.activeElement === frame;
      for (const [nonce, entry] of frames) if (entry.frame === frame) frames.delete(nonce);
      frame.remove();
      btn.hidden = false;
      if (!ended || hadFocus) btn.focus();
    });
    // From the keyboard, focus follows into the control; a mouse click leaves it where it is.
    if (btn.matches(':focus-visible')) {
      frame.addEventListener('load', () => {
        frame.focus();
        const nonce = new URL(frame.src).hash.slice(1);
        frame.contentWindow.postMessage({ type: 'repoplay', nonce, command: 'focus' }, EXT_ORIGIN);
      }, { once: true });
    }
    btn.hidden = true;
    btn.after(frame);
  }

  // Video: a player below the line the link is on. In a table (a folder list, or a table in a
  // README) it goes in a row of its own under the link's row, since rows there have a fixed height
  // and anything taller would spill over the rows below.
  function closeVideo(btn, ended) {
    const box = btn.repoplayBox;
    if (!box) return;
    const frame = box.querySelector('iframe');
    const hadFocus = !!frame && document.activeElement === frame;
    for (const [nonce, entry] of frames) if (entry.frame === frame) frames.delete(nonce);
    box.remove();
    btn.repoplayBox = null;
    btn.setAttribute('aria-expanded', 'false');
    btn.lastChild.textContent = 'Play';
    // Stop pressed: focus goes back to Play. Played to the end: focus moves only if it was in the player.
    if (!ended || hadFocus) btn.focus();
  }

  function placeVideo(btn, info, onStop) {
    const box = makePlayer(info, onStop);
    box.classList.add('repoplay-inline');
    const tr = btn.closest('tr');
    if (tr && tr.parentElement) {
      const row = document.createElement('tr');
      row.className = 'repoplay-row';
      const td = document.createElement('td');
      td.colSpan = 100;
      td.append(box);
      row.append(td);
      tr.after(row);
      return row;
    }
    placeAfterLine(btn, box);
    return box;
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
      if (info.kind === 'video') btn.setAttribute('aria-expanded', 'false');
      btn.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        if (info.kind === 'audio') return openMini(btn, info);
        if (btn.repoplayBox && btn.repoplayBox.isConnected) return closeVideo(btn, false);
        // Opened from a link: it starts at once, has a stop button, and closes when the video ends.
        btn.repoplayBox = placeVideo(btn, Object.assign({}, info, { link: true }), (ended) => closeVideo(btn, ended));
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
