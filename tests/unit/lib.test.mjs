import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const { mediaInfo, fileInfo, sniff } = createRequire(import.meta.url)('../../extension/lib.js');

test('a file page for audio gives its raw address, kind and type', () => {
  assert.deepEqual(mediaInfo('https://github.com/me/studio/blob/main/packs/a/audio/hello.mp3'), {
    owner: 'me', repo: 'studio', name: 'hello.mp3', ext: 'mp3', kind: 'audio', mime: 'audio/mpeg',
    rawUrl: 'https://github.com/me/studio/raw/main/packs/a/audio/hello.mp3',
  });
});

test('video, upper-case extensions, raw links and relative links', () => {
  assert.equal(mediaInfo('https://github.com/me/r/blob/dev/clip.WEBM').kind, 'video');
  assert.equal(mediaInfo('https://github.com/me/r/raw/main/a.wav').rawUrl, 'https://github.com/me/r/raw/main/a.wav');
  assert.equal(mediaInfo('/me/r/blob/main/x/y.ogg', 'https://github.com/me/r').rawUrl, 'https://github.com/me/r/raw/main/x/y.ogg');
});

test('branch names with slashes and encoded names keep their path', () => {
  const m = mediaInfo('https://github.com/me/r/blob/feature/new-voice/audio/na%20maste.m4a?plain=1#L1');
  assert.equal(m.rawUrl, 'https://github.com/me/r/raw/feature/new-voice/audio/na%20maste.m4a');
  assert.equal(m.name, 'na maste.m4a');
  assert.equal(m.mime, 'audio/mp4');
});

test('ignores anything that is not a media file in a GitHub repository', () => {
  for (const href of [
    'https://github.com/me/r/blob/main/README.md',
    'https://github.com/me/r/tree/main/audio',
    'https://github.com/me/r/blob/main/noextension',
    'https://example.com/me/r/blob/main/a.mp3',
    'https://raw.githubusercontent.com/me/r/main/notes.txt',
    'https://media.githubusercontent.com/me/r/main/a.mp3',
    'https://evil.example/raw.githubusercontent.com/me/r/main/a.mp3',
    'http://raw.githubusercontent.com/me/r/main/a.mp3',
    'https://github.com/me/r',
    'not a url',
  ]) assert.equal(mediaInfo(href), null, href);
});

test('direct raw links keep their address, including a private file\'s token', () => {
  const m = mediaInfo('https://raw.githubusercontent.com/me/private/main/audio/take%201.wav?token=ABC#x');
  assert.equal(m.rawUrl, 'https://raw.githubusercontent.com/me/private/main/audio/take%201.wav?token=ABC');
  assert.equal(m.name, 'take 1.wav');
  assert.deepEqual([m.owner, m.repo, m.kind], ['me', 'private', 'audio']);
  assert.equal(mediaInfo('https://raw.githubusercontent.com/me/r/refs/heads/main/v.mp4').kind, 'video');
  assert.equal(mediaInfo('https://raw.githubusercontent.com/me/r/a.mp3'), null, 'too short to be a repository file');
});

test('Git LFS links on media.githubusercontent.com', () => {
  const m = mediaInfo('https://media.githubusercontent.com/media/me/r/main/big/film.mkv?token=T');
  assert.equal(m.rawUrl, 'https://media.githubusercontent.com/media/me/r/main/big/film.mkv?token=T');
  assert.deepEqual([m.owner, m.repo, m.kind, m.mime], ['me', 'r', 'video', 'video/x-matroska']);
});

test('Matroska, 3GP and audiobook files', () => {
  assert.equal(mediaInfo('https://github.com/me/r/blob/main/a.mkv').mime, 'video/x-matroska');
  assert.equal(mediaInfo('https://github.com/me/r/blob/main/a.3gp').mime, 'video/3gpp');
  assert.deepEqual([mediaInfo('https://github.com/me/r/blob/main/book.m4b').kind, mediaInfo('https://github.com/me/r/blob/main/book.m4b').mime], ['audio', 'audio/mp4']);
});

test('files worth sniffing: no extension, or a generic binary one', () => {
  const f = fileInfo('https://github.com/me/r/blob/main/takes/recording');
  assert.deepEqual(f, { owner: 'me', repo: 'r', name: 'recording', ext: '', rawUrl: 'https://github.com/me/r/raw/main/takes/recording', sniff: true });
  assert.equal(fileInfo('https://github.com/me/r/blob/main/take.bin').sniff, true);
  assert.equal(fileInfo('https://github.com/me/r/blob/main/app.js').sniff, false);
  assert.equal(fileInfo('https://github.com/me/r/blob/main/Makefile').sniff, false, 'well-known names without extensions are text');
  assert.equal(fileInfo('https://github.com/me/r/blob/main/.env').sniff, false, 'dot files are not media');
  assert.equal(fileInfo('https://github.com/me/r/tree/main/audio'), null);
});

const bytes = (...parts) => {
  const out = [];
  for (const p of parts) typeof p === 'string' ? out.push(...Buffer.from(p, 'latin1')) : out.push(...p);
  while (out.length < 64) out.push(0);
  return new Uint8Array(out);
};

test('recognises formats from their first bytes', () => {
  const cases = [
    [bytes('ID3', [4, 0, 0]), 'audio', 'audio/mpeg', 'MP3'],
    [bytes([0xff, 0xfb, 0x90, 0x44]), 'audio', 'audio/mpeg', 'MP3'],
    [bytes([0xff, 0xf1, 0x50, 0x80]), 'audio', 'audio/aac', 'AAC'],
    [bytes('RIFF', [0, 0, 0, 0], 'WAVE'), 'audio', 'audio/wav', 'WAV'],
    [bytes('OggS', [0], 'xxxxxxxxxxxxxxxxxxxxxxx', [1], 'vorbis'), 'audio', 'audio/ogg', 'OGG'],
    [bytes('OggS', [0], 'xxxxxxxxxxxxxxxxxxxxxxx', [0x80], 'theora'), 'video', 'video/ogg', 'OGV'],
    [bytes('fLaC'), 'audio', 'audio/flac', 'FLAC'],
    [bytes([0x1a, 0x45, 0xdf, 0xa3, 0x9f, 0x42, 0x86, 0x81, 1, 0x42, 0x82, 0x84], 'webm'), 'video', 'video/webm', 'WEBM'],
    [bytes([0x1a, 0x45, 0xdf, 0xa3, 0x9f, 0x42, 0x86, 0x81, 1, 0x42, 0x82, 0x88], 'matroska'), 'video', 'video/x-matroska', 'MKV'],
    [bytes([0, 0, 0, 0x20], 'ftypM4A '), 'audio', 'audio/mp4', 'M4A'],
    [bytes([0, 0, 0, 0x20], 'ftyp3gp4'), 'video', 'video/3gpp', '3GP'],
    [bytes([0, 0, 0, 0x14], 'ftypqt  '), 'video', 'video/quicktime', 'MOV'],
    [bytes([0, 0, 0, 0x20], 'ftypisom'), 'video', 'video/mp4', 'MP4'],
  ];
  for (const [b, kind, mime, label] of cases) assert.deepEqual(sniff(b), { kind, mime, label }, label);
});

test('does not mistake other files for media', () => {
  for (const b of [bytes('# Title\nSome text'), bytes('FORM', [0, 0, 0, 0], 'AIFF'), bytes([0x89], 'PNG'), bytes('PK', [3, 4]), new Uint8Array(3), bytes('RIFF', [0, 0, 0, 0], 'AVI ')])
    assert.equal(sniff(b), null);
});

// ---- Release downloads, gists, raw links opened in a tab, and where the player may stream from ----
const lib = createRequire(import.meta.url)('../../extension/lib.js');

test('release downloads: github.com/OWNER/REPO/releases/download/TAG/FILE', () => {
  const m = lib.mediaInfo('https://github.com/me/r/releases/download/v1.2/take%201.mp4');
  assert.equal(m.via, 'release');
  assert.equal(m.name, 'take 1.mp4');
  assert.equal(m.kind, 'video');
  assert.equal(m.rawUrl, 'https://github.com/me/r/releases/download/v1.2/take%201.mp4');
  assert.equal(lib.mediaInfo('/me/r/releases/download/v1/a.wav', 'https://github.com/me/r/releases').via, 'release');
  assert.equal(lib.mediaInfo('https://github.com/me/r/releases/tag/v1'), null);
  assert.equal(lib.mediaInfo('https://github.com/me/r/releases/download/v1/notes.txt'), null);
});

test('gists: raw files on gist.githubusercontent.com', () => {
  const m = lib.mediaInfo('https://gist.githubusercontent.com/me/0123abcd/raw/9f8e7d/song.ogg');
  assert.equal(m.via, 'gist');
  assert.equal(m.owner, 'me');
  assert.equal(m.name, 'song.ogg');
  assert.equal(m.rawUrl, 'https://gist.githubusercontent.com/me/0123abcd/raw/9f8e7d/song.ogg');
  assert.equal(lib.mediaInfo('https://gist.githubusercontent.com/me/0123abcd/raw/song.ogg').name, 'song.ogg');
  assert.equal(lib.mediaInfo('https://gist.githubusercontent.com/me/0123abcd/song.ogg'), null);
});

test('repository files keep their plain shape (no "via")', () => {
  assert.equal('via' in lib.mediaInfo('https://github.com/me/r/blob/main/a.mp3'), false);
});

test('which raw links opened in a tab RepoPlay plays: media files on the raw and LFS hosts only', () => {
  const re = new RegExp(lib.RAW_TAB_REGEX, 'i');
  for (const u of [
    'https://raw.githubusercontent.com/me/r/main/a/song.mp3',
    'https://raw.githubusercontent.com/me/r/main/a/clip.MP4?token=ABC',
    'https://media.githubusercontent.com/media/me/r/main/take.wav?token=x',
    'https://raw.githubusercontent.com/me/r/refs/heads/main/v.webm#t=3',
  ]) assert.ok(re.test(u), u);
  for (const u of [
    'https://raw.githubusercontent.com/me/r/main/README.md',
    'https://raw.githubusercontent.com/me/r/main/mp3',
    'https://raw.githubusercontent.com/me/r/main/song.mp3.txt',
    'https://github.com/me/r/raw/main/song.mp3',
    'https://example.com/raw.githubusercontent.com/song.mp3',
    'https://raw.githubusercontent.com/me/r/main/x.php?f=song.mp3',
  ]) assert.ok(!re.test(u), u);
});

test('the player streams only from GitHub\'s own file hosts, over https', () => {
  for (const u of [
    'https://raw.githubusercontent.com/me/r/main/a.mp3?token=x',
    'https://media.githubusercontent.com/media/me/r/main/a.mp3',
    'https://gist.githubusercontent.com/me/1/raw/a.mp3',
    'https://release-assets.githubusercontent.com/github-production-release-asset/1/2?sig=x',
    'https://objects.githubusercontent.com/github-production-release-asset-2e65be/1/2?X=y',
    'https://github.com/me/r/raw/main/a.mp3',
  ]) assert.equal(lib.allowedSource(u), true, u);
  for (const u of [
    'http://raw.githubusercontent.com/me/r/main/a.mp3',
    'https://evil.example/raw.githubusercontent.com/a.mp3',
    'https://raw.githubusercontent.com.evil.example/a.mp3',
    'javascript:alert(1)',
    'blob:https://github.com/1234',
    'not a url',
  ]) assert.equal(lib.allowedSource(u), false, u);
});
