/* RepoPlay background worker. Three jobs, both limited to GitHub's own file hosts:
 *
 * 1. A raw audio or video link opened in a tab (raw.githubusercontent.com or, for Git LFS,
 *    media.githubusercontent.com) is shown in RepoPlay's player instead of Chrome's bare one.
 *    A declarativeNetRequest rule does this; Chrome applies it, and this worker never sees the
 *    page. The player's "Open the original" link adds ?repoplay=original, which a second rule
 *    lets through untouched.
 *
 * 2. GitHub's raw-file host does not let pages read a file's size, so the page asks this worker,
 *    which asks the raw-file host for one byte of the file (no sign-in needed: the page passes
 *    the short-lived address GitHub gave it).
 *
 * 3. Release files (github.com/…/releases/download/…) and gist files (gist.githubusercontent.com)
 *    come from hosts that do not let a GitHub page read them. For a Play button beside such a
 *    link, the page asks this worker where the file really is: it asks GitHub for the file's
 *    first 64 bytes, with your sign-in for private repositories, and answers with the address
 *    GitHub sent it to, the size and those bytes. It only does this for addresses that are a
 *    release file or a gist file with a media extension, asked by RepoPlay's own page script.
 */
importScripts('lib.js');
const { RAW_TAB_REGEX, mediaInfo, allowedSource } = self.RepoPlay;

const RULES = () => [
  {
    id: 1, priority: 1,
    action: { type: 'redirect', redirect: { regexSubstitution: chrome.runtime.getURL('player.html') + '#watch=\\0' } },
    condition: { regexFilter: RAW_TAB_REGEX, isUrlFilterCaseSensitive: false, resourceTypes: ['main_frame'] },
  },
  {
    id: 2, priority: 2,
    action: { type: 'allow' },
    condition: { urlFilter: 'repoplay=original', requestDomains: ['raw.githubusercontent.com', 'media.githubusercontent.com'], resourceTypes: ['main_frame'] },
  },
];
async function installRules() {
  const rules = RULES();
  await chrome.declarativeNetRequest.updateDynamicRules({ removeRuleIds: rules.map((r) => r.id), addRules: rules });
}
chrome.runtime.onInstalled.addListener(installRules);
chrome.runtime.onStartup.addListener(installRules);

const PAGES = ['https://github.com', 'https://gist.github.com'];
chrome.runtime.onMessage.addListener((msg, sender, reply) => {
  if (sender.id !== chrome.runtime.id || !sender.tab || !PAGES.includes(sender.origin)) return;
  if (!msg || typeof msg.url !== 'string') return;
  if (msg.type === 'size') {
    // The size of a file the page already found on GitHub's raw-file hosts (the page cannot read it).
    if (!allowedSource(msg.url) || !/^https:\/\/(raw|media)\.githubusercontent\.com\//.test(msg.url)) { reply(0); return; }
    fetch(msg.url, { credentials: 'omit', headers: { Range: 'bytes=0-0' } })
      .then((res) => { res.body && res.body.cancel(); const m = /\/(\d+)\s*$/.exec(res.headers.get('content-range') || ''); reply(m ? Number(m[1]) : 0); }, () => reply(0));
    return true;
  }
  if (msg.type !== 'resolve') return;
  const info = mediaInfo(msg.url);
  if (!info || (info.via !== 'release' && info.via !== 'gist') || info.rawUrl !== msg.url) { reply({ error: 'not a release or gist file' }); return; }
  resolve(msg.url).then(reply, () => reply({ error: 'the download failed; check your connection', network: true }));
  return true; // answering later
});

async function resolve(url) {
  const res = await fetch(url, { credentials: 'include', headers: { Range: 'bytes=0-63' } });
  const r = { ok: res.ok, status: res.status, url: res.url, total: 0, head: null };
  if (!res.ok) return r;
  const range = /\/(\d+)\s*$/.exec(res.headers.get('content-range') || '');
  r.total = range ? Number(range[1]) : Number(res.headers.get('content-length') || 0);
  const reader = res.body.getReader();
  const { value } = await reader.read();
  reader.cancel().catch(() => {});
  r.head = value ? Array.from(value.subarray(0, 64)) : null;
  return r;
}
