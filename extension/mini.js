/* RepoPlay's inline control. Runs in the extension's own frame, in place of a Play button.
 * Like the player, it accepts messages only from github.com carrying the one-time code in its
 * own address, and plays the file's bytes from memory. It starts playing as soon as the file is
 * in, since pressing Play is what opened it. */
(() => {
  'use strict';
  const nonce = location.hash.slice(1);
  const $ = (id) => document.getElementById(id);
  const pill = $('pill'), toggleBtn = $('toggle'), stopBtn = $('stop'), time = $('time'), status = $('status'), fill = $('fill');
  const THEME_KEYS = ['bg', 'surface', 'fg', 'muted', 'border', 'track', 'accent', 'on-accent', 'progress', 'danger', 'focus', 'hover'];
  let media = null, url = null, name = '', held = false;

  const fmtTime = (s, tenths) => {
    if (!isFinite(s)) return '0:00';
    if (tenths) return `0:${String(Math.floor(s)).padStart(2, '0')}.${Math.floor((s % 1) * 10)}`;
    s = Math.max(0, Math.floor(s));
    const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), sec = String(s % 60).padStart(2, '0');
    return h ? `${h}:${String(m).padStart(2, '0')}:${sec}` : `${m}:${sec}`;
  };
  const fmtSize = (b) => (b >= 1048576 ? (b / 1048576).toFixed(1) + ' MB' : Math.max(1, Math.round(b / 1024)) + ' KB');

  const post = (msg) => window.parent.postMessage(Object.assign({ type: 'repoplay-frame', nonce }, msg), 'https://github.com');
  // The page sizes this frame to the control, which grows a little for long files.
  new ResizeObserver(() => post({ width: Math.ceil(pill.getBoundingClientRect().width) })).observe(pill);

  function applyTheme(theme) {
    if (!theme || typeof theme !== 'object') return;
    for (const k of THEME_KEYS) {
      const v = theme[k];
      if (typeof v === 'string' && v.length < 64 && CSS.supports('color', v)) document.documentElement.style.setProperty('--rp-' + k, v);
    }
    if (theme.scheme === 'dark' || theme.scheme === 'light') document.documentElement.dataset.theme = theme.scheme;
  }

  function setState(state, text, said) {
    pill.dataset.state = state;
    time.textContent = text;
    status.textContent = said || '';
    toggleBtn.disabled = state !== 'ready';
    if (state === 'loading') toggleBtn.setAttribute('aria-label', 'Loading ' + name);
    if (state === 'error') toggleBtn.setAttribute('aria-label', said);
  }

  function showTime() {
    const d = media.duration, t = media.currentTime, short = isFinite(d) && d < 10;
    // If Chrome held back the sound until a click in here, say so rather than sit at 0:00.
    time.textContent = held && media.paused && !t ? 'Press ▶ to play' : `${fmtTime(t, short)} / ${fmtTime(d, short)}`;
    fill.style.width = (isFinite(d) && d > 0 ? (t / d) * 100 : 0).toFixed(2) + '%';
  }
  function showPlaying() {
    const on = !media.paused;
    toggleBtn.setAttribute('aria-pressed', String(on));
    toggleBtn.setAttribute('aria-label', (on ? 'Pause ' : 'Play ') + name);
  }
  function toggle() {
    if (!media || toggleBtn.disabled) return;
    if (media.paused) { if (media.ended) media.currentTime = 0; media.play().catch(showPlaying); } else media.pause();
  }
  function stop() {
    if (media) media.pause();
    post({ action: 'stop' });
  }

  function start(d) {
    url = URL.createObjectURL(new Blob([d.buffer], { type: d.mime }));
    media = document.createElement('audio');
    media.preload = 'auto';
    media.hidden = true;
    media.setAttribute('aria-label', name);
    const label = typeof d.label === 'string' && /^[A-Z0-9]{2,5}$/.test(d.label) ? d.label : (name.split('.').pop() || 'audio').toUpperCase();
    media.addEventListener('loadedmetadata', () => { setState('ready', ''); showTime(); showPlaying(); });
    media.addEventListener('timeupdate', showTime);
    media.addEventListener('durationchange', showTime);
    media.addEventListener('play', () => { held = false; showPlaying(); post({ action: 'playing' }); });
    media.addEventListener('pause', showPlaying);
    // Played to the end: turn back into the Play button.
    media.addEventListener('ended', () => post({ action: 'stop', ended: true }));
    media.addEventListener('error', () => {
      const why = `Chrome can’t play this ${label} file (${fmtSize(d.buffer.byteLength)}). Use GitHub’s Raw button to download it.`;
      pill.title = why;
      setState('error', 'Can’t play', why);
    });
    media.src = url;
    pill.append(media);
    // Pressing Play opened this control, so play. If Chrome holds it back, the button shows Play.
    media.play().catch(() => { held = true; if (pill.dataset.state === 'ready') showTime(); });
  }

  toggleBtn.addEventListener('click', toggle);
  stopBtn.addEventListener('click', stop);
  // Keyboard: space or K plays and pauses, arrows step 5 seconds, Escape stops.
  document.addEventListener('keydown', (e) => {
    if (e.altKey || e.ctrlKey || e.metaKey) return;
    if (e.key === 'Escape') { e.preventDefault(); return stop(); }
    if (!media || pill.dataset.state !== 'ready') return;
    if ((e.key === ' ' && !(e.target instanceof HTMLButtonElement)) || e.key === 'k') { e.preventDefault(); toggle(); }
    else if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
      e.preventDefault();
      media.currentTime = Math.max(0, Math.min(media.duration || 0, media.currentTime + (e.key === 'ArrowLeft' ? -5 : 5)));
    }
  });
  // When the page moves focus into this frame, put it on the first control.
  window.addEventListener('focus', () => { if (document.activeElement === document.body) (toggleBtn.disabled ? stopBtn : toggleBtn).focus(); });

  window.addEventListener('message', (e) => {
    if (e.origin !== 'https://github.com') return;
    const d = e.data;
    if (!d || d.type !== 'repoplay' || !nonce || d.nonce !== nonce) return;
    if (d.command === 'pause') { if (media) media.pause(); return; }
    if (d.command === 'focus') return (toggleBtn.disabled ? stopBtn : toggleBtn).focus();
    applyTheme(d.theme);
    if (typeof d.name === 'string') name = d.name;
    if (d.state === 'loading') {
      const total = Number(d.total) || 0, loaded = Number(d.loaded) || 0;
      if (total) fill.style.width = Math.min(100, (loaded / total) * 100).toFixed(1) + '%';
      return setState('loading', total ? `${Math.floor((loaded / total) * 100)}%` : 'Loading…', total ? `Loading ${name}, ${Math.floor((loaded / total) * 100)}%` : `Loading ${name}`);
    }
    if (d.state === 'error') {
      const why = `Couldn’t load ${name}: ${d.message}.`;
      pill.title = why;
      fill.style.width = '0';
      return setState('error', 'Can’t load', why);
    }
    if (d.state === 'ready' && d.buffer instanceof ArrayBuffer && !media) { fill.style.width = '0'; start(d); }
  });
  window.addEventListener('pagehide', () => { if (url) URL.revokeObjectURL(url); });
})();
