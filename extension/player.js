/* RepoPlay player. Runs in the extension's own frame inside a GitHub page.
 * It accepts messages only from that page (github.com or gist.github.com) carrying the one-time
 * code in its own address. It streams the file from the GitHub address the page found for it (or,
 * if Chrome cannot stream it, plays the bytes the page downloaded), and takes its colours from
 * the page so it matches the GitHub theme in use.
 *
 * Opened on its own (address ending #watch=<raw file address>), it is the full-tab player for a
 * raw media link: background.js sends such links here. */
(() => {
  'use strict';
  const { allowedSource, mediaInfo } = globalThis.RepoPlay;
  const nonce = location.hash.slice(1);
  // The GitHub page this frame is in; messages to and from any other are ignored.
  const PARENTS = ['https://github.com', 'https://gist.github.com'];
  const parentOrigin = window.parent !== window && location.ancestorOrigins && PARENTS.includes(location.ancestorOrigins[0]) ? location.ancestorOrigins[0] : null;
  const $ = (id) => document.getElementById(id);
  const card = $('card'), screen = $('screen'), play = $('play'), seek = $('seek'), fill = $('fill');
  const nameEl = $('name'), meta = $('meta'), time = $('time'), status = $('status');
  const speed = $('speed'), mute = $('mute'), full = $('full'), stopBtn = $('stop');
  const now = document.createElement('span'), total = document.createElement('span');
  total.className = 'total';
  time.append(now, total);
  const SPEEDS = [1, 1.5, 2, 0.75];
  const THEME_KEYS = ['bg', 'surface', 'fg', 'muted', 'border', 'track', 'accent', 'on-accent', 'progress', 'danger', 'focus', 'hover'];
  let media = null, url = null, name = '', seeking = false, fromLink = false, streaming = false, metaLoaded = false, label = '';

  // Short clips show tenths, so a 0.8 s file reads 0:00.8 rather than 0:00.
  const fmtTime = (s, tenths) => {
    if (!isFinite(s)) return '0:00';
    if (tenths) return `0:${String(Math.floor(s)).padStart(2, '0')}.${Math.floor((s % 1) * 10)}`;
    s = Math.max(0, Math.floor(s));
    const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), sec = String(s % 60).padStart(2, '0');
    return h ? `${h}:${String(m).padStart(2, '0')}:${sec}` : `${m}:${sec}`;
  };
  const fmtSize = (b) => (b >= 1048576 ? (b / 1048576).toFixed(1) + ' MB' : Math.max(1, Math.round(b / 1024)) + ' KB');
  const ext = (n) => (n.split('.').pop() || '').toUpperCase();

  // Tell the page how tall to make this frame.
  const parentPost = (msg) => parentOrigin && window.parent.postMessage(Object.assign({ type: 'repoplay-frame', nonce }, msg), parentOrigin);
  new ResizeObserver(() => parentPost({ height: Math.ceil(card.getBoundingClientRect().height) })).observe(card);

  function applyTheme(theme) {
    if (!theme || typeof theme !== 'object') return;
    for (const k of THEME_KEYS) {
      const v = theme[k];
      if (typeof v === 'string' && v.length < 64 && CSS.supports('color', v)) document.documentElement.style.setProperty('--rp-' + k, v);
    }
    if (theme.scheme === 'dark' || theme.scheme === 'light') document.documentElement.dataset.theme = theme.scheme;
  }

  function setState(state, text) {
    card.dataset.state = state;
    status.textContent = text || '';
    const ready = state === 'ready';
    for (const el of [play, seek, speed, mute]) el.disabled = !ready;
  }

  function showTime() {
    if (!media) return;
    const d = media.duration, t = media.currentTime, short = isFinite(d) && d < 10;
    now.textContent = fmtTime(t, short);
    total.textContent = ` / ${fmtTime(d, short)}`;
    const frac = isFinite(d) && d > 0 ? t / d : 0;
    fill.style.width = (frac * 100).toFixed(2) + '%';
    if (!seeking) seek.value = String(Math.round(frac * 1000));
    seek.setAttribute('aria-valuetext', `${fmtTime(t, short)} of ${fmtTime(d, short)}`);
  }

  function showPlaying() {
    const on = media && !media.paused;
    play.setAttribute('aria-pressed', on ? 'true' : 'false');
    play.setAttribute('aria-label', (on ? 'Pause ' : 'Play ') + name);
  }

  function toggle() {
    if (!media || play.disabled) return;
    if (media.paused) {
      if (media.ended) media.currentTime = 0;
      media.play().catch(() => {});
    } else media.pause();
  }

  // Gives the player its file: a GitHub address to stream from, or downloaded bytes. A second call
  // swaps the source (a fresh address, or the downloaded fallback) and carries on where it was.
  function setSource(d) {
    const resume = media && metaLoaded ? { at: media.currentTime, playing: !media.paused } : null;
    if (url) { URL.revokeObjectURL(url); url = null; }
    streaming = typeof d.src === 'string';
    if (!media) create(d);
    const size = streaming ? Number(d.total) || 0 : d.buffer.byteLength;
    meta.textContent = size ? `${label} · ${fmtSize(size)}` : label;
    if (resume) {
      media.addEventListener('loadedmetadata', () => {
        media.currentTime = resume.at;
        if (resume.playing) media.play().catch(() => {});
      }, { once: true });
    }
    metaLoaded = false;
    media.src = streaming ? d.src : (url = URL.createObjectURL(new Blob([d.buffer], { type: d.mime })));
  }

  function create(d) {
    const isVideo = d.kind === 'video';
    media = document.createElement(isVideo ? 'video' : 'audio');
    media.preload = 'metadata';
    media.playsInline = true;
    media.setAttribute('aria-label', d.name);
    label = typeof d.label === 'string' && /^[A-Z0-9]{2,5}$/.test(d.label) ? d.label : ext(d.name) || (isVideo ? 'VIDEO' : 'AUDIO');
    media.addEventListener('loadedmetadata', () => {
      metaLoaded = true;
      // Never blow a small video up past twice its own size; a video file with only sound shows no screen.
      if (isVideo && media.videoHeight) media.style.maxHeight = Math.min(480, media.videoHeight * 2) + 'px';
      if (isVideo && !media.videoWidth) { screen.hidden = true; full.hidden = true; }
      setState('ready');
      showTime();
    });
    media.addEventListener('timeupdate', showTime);
    media.addEventListener('durationchange', showTime);
    for (const ev of ['play', 'pause', 'ended']) media.addEventListener(ev, showPlaying);
    media.addEventListener('play', () => parentPost({ action: 'playing' })); // so the page can pause any other
    // Opened from a link: pressing Play there was the request to play, and at the end it closes.
    if (fromLink) {
      media.addEventListener('ended', () => parentPost({ action: 'stop', ended: true }));
      media.addEventListener('loadedmetadata', () => media.play().catch(() => {}), { once: true });
    }
    media.addEventListener('volumechange', () => {
      mute.setAttribute('aria-pressed', String(media.muted));
      mute.setAttribute('aria-label', media.muted ? 'Unmute' : 'Mute');
    });
    media.addEventListener('error', () => {
      // A stream that never started: ask the page for the bytes instead. One that broke partway:
      // ask for a fresh address. Either way the page answers with a new source, or an error.
      if (streaming && parentOrigin) { setState('loading', 'Loading…'); return parentPost({ action: metaLoaded ? 'refresh' : 'fallback' }); }
      setState('error', `Chrome can’t play this ${label} file. Use GitHub’s Raw button to download it.`);
    });
    if (isVideo) {
      screen.replaceChildren(media);
      screen.hidden = false;
      full.hidden = false;
    } else {
      // Audio has no picture; keep the element in the page, out of sight.
      media.hidden = true;
      card.append(media);
    }
    showPlaying();
  }

  play.addEventListener('click', toggle);
  stopBtn.addEventListener('click', () => { if (media) media.pause(); parentPost({ action: 'stop' }); });
  screen.addEventListener('click', toggle);
  seek.addEventListener('input', () => {
    seeking = true;
    if (media && isFinite(media.duration)) {
      media.currentTime = (Number(seek.value) / 1000) * media.duration;
      fill.style.width = Number(seek.value) / 10 + '%';
    }
  });
  seek.addEventListener('change', () => { seeking = false; });
  speed.addEventListener('click', () => {
    if (!media) return;
    const next = SPEEDS[(SPEEDS.indexOf(media.playbackRate) + 1) % SPEEDS.length];
    media.playbackRate = next;
    speed.textContent = next + '×';
    speed.setAttribute('aria-label', `Playback speed ${next}×`);
  });
  mute.addEventListener('click', () => { if (media) media.muted = !media.muted; });
  full.addEventListener('click', () => {
    if (document.fullscreenElement) document.exitFullscreen();
    else screen.requestFullscreen().catch(() => {});
  });
  // Keyboard: space or K plays and pauses, arrows step 5 seconds, M mutes.
  document.addEventListener('keydown', (e) => {
    if (fromLink && e.key === 'Escape' && !document.fullscreenElement) { e.preventDefault(); if (media) media.pause(); return parentPost({ action: 'stop' }); }
    if (!media || card.dataset.state !== 'ready' || e.altKey || e.ctrlKey || e.metaKey) return;
    const onButton = e.target instanceof HTMLButtonElement;
    if ((e.key === ' ' && !onButton) || e.key === 'k') { e.preventDefault(); toggle(); }
    else if (e.key === 'm') media.muted = !media.muted;
    else if ((e.key === 'ArrowLeft' || e.key === 'ArrowRight') && e.target !== seek) {
      e.preventDefault();
      media.currentTime = Math.max(0, Math.min(media.duration || 0, media.currentTime + (e.key === 'ArrowLeft' ? -5 : 5)));
    }
  });

  window.addEventListener('message', (e) => {
    if (!parentOrigin || e.origin !== parentOrigin) return;
    const d = e.data;
    if (!d || d.type !== 'repoplay' || !nonce || d.nonce !== nonce) return;
    if (d.command === 'pause') { if (media) media.pause(); return; }
    applyTheme(d.theme);
    if (d.link === true && !fromLink) { fromLink = true; stopBtn.hidden = false; }
    if (typeof d.name === 'string' && d.name !== name) { name = d.name; nameEl.textContent = name; nameEl.title = name; }
    if (d.state === 'loading') {
      const total = Number(d.total) || 0, loaded = Number(d.loaded) || 0;
      if (total) fill.style.width = Math.min(100, (loaded / total) * 100).toFixed(1) + '%';
      return setState('loading', total ? `${Math.floor((loaded / total) * 100)}% · ${fmtSize(total)}` : loaded ? fmtSize(loaded) : 'Loading…');
    }
    if (d.state === 'error') { fill.style.width = '0'; return setState('error', `Couldn’t load this file: ${d.message}.`); }
    if (d.state === 'ready' && (d.buffer instanceof ArrayBuffer || (typeof d.src === 'string' && allowedSource(d.src)))) { fill.style.width = '0'; setSource(d); }
  });
  window.addEventListener('pagehide', () => { if (url) URL.revokeObjectURL(url); });
  setState('loading', 'Loading…');

  // On its own, for a raw media link opened in a tab.
  const watch = /^#watch=(.+)$/.exec(location.hash);
  const info = watch && !parentOrigin && allowedSource(watch[1]) && mediaInfo(watch[1]);
  if (info) {
    document.documentElement.classList.add('watch');
    document.title = info.name + ' · RepoPlay';
    name = info.name; nameEl.textContent = name; nameEl.title = name;
    // The way to the file itself: the same address, marked so that RepoPlay lets it through.
    const original = $('original');
    original.href = watch[1] + (watch[1].includes('?') ? '&' : '?') + 'repoplay=original';
    original.hidden = false;
    setSource({ src: watch[1], kind: info.kind, mime: info.mime, label: info.label, name: info.name });
    // Opening the link was the request to play; Chrome may still wait for a click.
    media.addEventListener('loadedmetadata', () => media.play().catch(() => {}), { once: true });
    media.addEventListener('error', () => setState('error', 'Couldn’t play this file: the link may have expired. Open it again from GitHub.'));
    // Its size: one byte asked of the same address (this page may read GitHub's answer, a page on GitHub may not).
    fetch(watch[1], { credentials: 'omit', headers: { Range: 'bytes=0-0' } }).then((res) => {
      if (res.body) res.body.cancel();
      const m = /\/(\d+)\s*$/.exec(res.headers.get('content-range') || '');
      if (m) meta.textContent = `${label} · ${fmtSize(Number(m[1]))}`;
    }, () => {});
  }
})();
