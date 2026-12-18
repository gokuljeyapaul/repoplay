/* RepoPlay player. Runs in the extension's own frame inside a github.com page. It accepts the
 * file's bytes only from github.com and only with the one-time code in its own address, and
 * plays them with the browser's built-in audio or video player. */
(() => {
  'use strict';
  const nonce = location.hash.slice(1);
  const status = document.getElementById('status');
  const host = document.getElementById('media');
  let url = null;

  function say(text, isError) {
    status.textContent = text;
    status.hidden = !text;
    status.classList.toggle('error', !!isError);
  }

  window.addEventListener('message', (e) => {
    if (e.origin !== 'https://github.com') return;
    const d = e.data;
    if (!d || d.type !== 'repoplay' || !nonce || d.nonce !== nonce) return;
    if (d.state === 'loading') return say('Loading ' + d.name + '…');
    if (d.state === 'error') return say('Couldn’t load ' + d.name + ': ' + d.message + '.', true);
    if (d.state !== 'ready' || !(d.buffer instanceof ArrayBuffer)) return;
    if (url) URL.revokeObjectURL(url);
    url = URL.createObjectURL(new Blob([d.buffer], { type: d.mime }));
    const el = document.createElement(d.kind === 'video' ? 'video' : 'audio');
    el.controls = true;
    el.preload = 'metadata';
    el.setAttribute('aria-label', d.name);
    el.addEventListener('error', () => say('This browser can’t play ' + d.name + ' (' + d.mime + ').', true));
    el.src = url;
    host.replaceChildren(el);
    say('');
  });
  window.addEventListener('pagehide', () => { if (url) URL.revokeObjectURL(url); });
})();
