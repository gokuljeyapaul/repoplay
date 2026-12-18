import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const { mediaInfo } = createRequire(import.meta.url)('../../extension/lib.js');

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
    'https://github.com/me/r',
    'not a url',
  ]) assert.equal(mediaInfo(href), null, href);
});
