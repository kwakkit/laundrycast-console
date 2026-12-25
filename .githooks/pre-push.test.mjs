import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { diffRangeOf, parsePushRefs } from './pre-push.mjs';

const ZERO = '0'.repeat(40);
const LOCAL = 'a'.repeat(40);
const REMOTE = 'b'.repeat(40);
const mergeBase = () => 'main-base';

describe('parsePushRefs — git 이 push 할 ref 목록을 넘겼을 때', () => {
  test('줄마다 로컬·원격 ref 와 커밋을 나눠 읽고 빈 줄은 버린다', () => {
    assert.deepEqual(parsePushRefs(`refs/heads/feat/a ${LOCAL} refs/heads/feat/a ${REMOTE}\n\n`), [
      { localRef: 'refs/heads/feat/a', localSha: LOCAL, remoteRef: 'refs/heads/feat/a', remoteSha: REMOTE },
    ]);
  });
});

describe('diffRangeOf — 검사할 커밋 범위를 정할 때', () => {
  test('원격에 있는 브랜치면 원격 커밋부터 본다', () => {
    assert.deepEqual(diffRangeOf({ localSha: LOCAL, remoteSha: REMOTE }, { mergeBase }), { base: REMOTE, head: LOCAL });
  });
  test('처음 올리는 브랜치면 기본 브랜치와 갈라진 곳부터 본다', () => {
    assert.deepEqual(diffRangeOf({ localSha: LOCAL, remoteSha: ZERO }, { mergeBase }), { base: 'main-base', head: LOCAL });
  });
  test('원격 브랜치를 지우는 push 면 볼 것이 없다', () => {
    assert.equal(diffRangeOf({ localSha: ZERO, remoteSha: REMOTE }, { mergeBase }), null);
  });
});
