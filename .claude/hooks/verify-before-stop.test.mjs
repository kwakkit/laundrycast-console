import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { checksFor, isRecorded } from './checks.mjs';
import { childEnv, judge, runChecks } from './run-checks.mjs';
import { buildStopFeedback, pathsToRecord, planStop } from './verify-before-stop.mjs';

const repoRoot = fileURLToPath(new URL('../../', import.meta.url));
const SOURCE = ['lib/a.dart', 'src/a.ts'].find(isRecorded);
const MAC = { projectDir: '/Users/dev/repo', platform: 'darwin' };
const WINDOWS = { projectDir: 'D:\\repo', platform: 'win32' };

describe('pathsToRecord — 편집 도구가 파일을 고친 뒤(PostToolUse)', () => {
  const edit = (cwd, filePath) => ({ tool_name: 'Edit', cwd, tool_input: { file_path: filePath } });
  const patch = (cwd, lines) => ({ tool_name: 'apply_patch', cwd, tool_input: { command: lines.join('\n') } });

  test('프로젝트 안 소스는 프로젝트 기준 상대경로로 기록한다', () => {
    assert.deepEqual(pathsToRecord(edit('/Users/dev/repo', `/Users/dev/repo/${SOURCE}`), MAC), [SOURCE]);
  });
  test('프로젝트 밖 파일·문서·워크트리 안 파일은 기록하지 않는다', () => {
    for (const file of [`/Users/dev/other/${SOURCE}`, '/Users/dev/repo/README.md', `/Users/dev/repo/.claude/worktrees/w1/${SOURCE}`]) {
      assert.deepEqual(pathsToRecord(edit('/Users/dev/repo', file), MAC), [], file);
    }
  });
  test('Windows 식 경로도 / 로 나눈 상대경로로 기록한다', () => {
    assert.deepEqual(pathsToRecord(edit('D:\\repo', `D:\\repo\\${SOURCE.replaceAll('/', '\\')}`), WINDOWS), [SOURCE]);
  });
  test('Codex 의 apply_patch 는 더하거나 고친 파일만 기록하고 지운 파일은 뺀다', () => {
    const input = patch('/Users/dev/repo', [`*** Update File: ${SOURCE}`, `*** Delete File: gone/${SOURCE}`]);
    assert.deepEqual(pathsToRecord(input, MAC), [SOURCE]);
  });
});

describe('planStop — 턴을 끝내려 할 때(Stop)', () => {
  const recorded = (files) => ({ readRecordedFiles: () => files, exists: (file) => file !== 'deleted' });

  test('Stop 훅으로 이미 한 번 되돌아온 턴이면 검사하지 않고 목록을 비운다', () => {
    assert.deepEqual(planStop({ stop_hook_active: true }, recorded(['a'])), { action: 'clear' });
  });
  test('서브에이전트·워크플로·팀원이 아직 돌고 있으면 목록을 남기고 넘긴다', () => {
    for (const type of ['subagent', 'workflow', 'teammate']) {
      assert.deepEqual(planStop({ stop_hook_active: true, background_tasks: [{ type }] }, recorded(['a'])), { action: 'skip' }, type);
    }
  });
  test('백그라운드 셸만 돌고 있으면 미루지 않고 검사한다', () => {
    assert.deepEqual(planStop({ background_tasks: [{ type: 'shell' }] }, recorded(['a'])), { action: 'check', files: ['a'] });
  });
  test('지금 없는 파일은 빼고, 남은 파일이 없으면 검사 없이 목록을 비운다', () => {
    assert.deepEqual(planStop({}, recorded(['a', 'deleted'])), { action: 'check', files: ['a'] });
    assert.deepEqual(planStop({}, recorded(['deleted'])), { action: 'clear' });
  });
});

describe('checksFor — 바뀐 파일로 돌릴 검사를 고를 때', () => {
  test('소스를 바꾸면 검사 세 개(포맷·타입, 분석·린트, 테스트)를 돌린다', () => {
    assert.equal(checksFor([SOURCE], repoRoot).length, 3);
  });
  test('문서만 바꾸면 아무 검사도 돌리지 않는다', () => {
    assert.deepEqual(checksFor(['README.md', 'docs/README.md'], repoRoot), []);
  });
  test('훅·스킬을 바꾸면 훅 테스트를 돌린다', () => {
    const [check, ...others] = checksFor(['.agents/skills/testing/SKILL.md'], repoRoot);
    assert.deepEqual(others, []);
    assert.ok(check.args.includes('.claude/hooks/verify-before-stop.test.mjs'));
    assert.ok(check.args.includes('.githooks/pre-push.test.mjs'));
  });
});

describe('runChecks — 검사 명령이 끝났을 때', () => {
  test('성공한 검사는 빼고 실패한 검사만 출력과 함께 돌려준다', async () => {
    const failures = await runChecks(
      [
        { title: '성공', command: 'node', args: ['-e', ''] },
        { title: '실패', command: 'node', args: ['-e', 'console.log("broken"); process.exit(3)'] },
      ],
      repoRoot,
    );
    assert.equal(failures.length, 1);
    assert.equal(failures[0].title, '실패');
    assert.match(failures[0].detail, /종료 코드 3[\s\S]*broken/);
  });
  test('명령을 찾지 못하면 통과시키지 않고 실패로 본다', async () => {
    const [failure] = await runChecks([{ title: '없는 명령', command: 'no-such-command-for-test', args: [] }], repoRoot);
    assert.match(failure.detail, /ENOENT/);
  });
  test('출력이 길면 끝부분만 남긴다', () => {
    const detail = judge({ code: 1, output: `${'x'.repeat(20000)}요약` });
    assert.ok(detail.length < 2000);
    assert.ok(detail.endsWith('요약'));
  });
  test('git 이 훅에 넘긴 GIT_ 환경 변수는 검사 명령에 넘기지 않는다', () => {
    assert.deepEqual(childEnv({ GIT_DIR: '.git', PATH: '/bin' }), { PATH: '/bin', NO_COLOR: '1' });
  });
});

describe('buildStopFeedback — 실패한 검사가 있을 때', () => {
  test('실패 내용이 길어도 6,000자 안으로 줄이고 검사마다 앞과 끝을 남긴다', () => {
    const failures = ['하나', '둘', '셋'].map((title) => ({ title, detail: `${title} 처음\n${'가'.repeat(20000)}\n${title} 마지막` }));
    const feedback = buildStopFeedback(failures);
    assert.ok(feedback.length <= 6000, `길이 ${feedback.length}`);
    for (const { title } of failures) {
      assert.ok(feedback.includes(`${title} 처음`));
      assert.ok(feedback.includes(`${title} 마지막`));
    }
  });
});

describe('verify-before-stop 실행 — 훅 입력을 받았을 때', () => {
  const hookPath = fileURLToPath(new URL('./verify-before-stop.mjs', import.meta.url));
  const leftovers = [];
  const stateFileOf = (sessionId) => path.join(os.tmpdir(), 'agent-verify-before-stop', `${sessionId}.jsonl`);
  const newSession = (name) => {
    const sessionId = `verify-before-stop-test-${name}-${process.pid}`;
    leftovers.push(stateFileOf(sessionId));
    return sessionId;
  };
  const newProject = () => {
    const projectDir = fs.mkdtempSync(path.join(os.tmpdir(), 'verify-before-stop-test-'));
    leftovers.push(projectDir);
    fs.mkdirSync(path.join(projectDir, path.dirname(SOURCE)));
    fs.writeFileSync(path.join(projectDir, SOURCE), '');
    return projectDir;
  };
  const runHook = (input, projectDir, env = {}) =>
    spawnSync(process.execPath, [hookPath], {
      input: typeof input === 'string' ? input : JSON.stringify(input),
      encoding: 'utf8',
      env: { ...process.env, CLAUDE_PROJECT_DIR: projectDir, ...env },
    });
  const recordEdit = (sessionId, projectDir) =>
    runHook(
      {
        hook_event_name: 'PostToolUse',
        session_id: sessionId,
        cwd: projectDir,
        tool_name: 'Edit',
        tool_input: { file_path: path.join(projectDir, SOURCE) },
      },
      projectDir,
    );

  after(() => {
    for (const leftover of leftovers) fs.rmSync(leftover, { recursive: true, force: true });
  });

  test('고친 소스를 세션 상태 파일에 덧붙인다', () => {
    const projectDir = newProject();
    const sessionId = newSession('record');
    recordEdit(sessionId, projectDir);
    const result = recordEdit(sessionId, projectDir);
    assert.equal(result.stdout, '');
    assert.equal(fs.readFileSync(stateFileOf(sessionId), 'utf8'), `"${SOURCE}"\n`.repeat(2));
  });
  test('검사 도구를 못 돌리면 통과시키지 않고 턴을 이어 가게 하며 목록을 남긴다', () => {
    const projectDir = newProject();
    const sessionId = newSession('no-tools');
    recordEdit(sessionId, projectDir);
    const result = runHook({ hook_event_name: 'Stop', session_id: sessionId, cwd: projectDir }, projectDir, { PATH: '/nonexistent' });
    assert.equal(JSON.parse(result.stdout).decision, 'block');
    assert.ok(fs.existsSync(stateFileOf(sessionId)));
  });
  test('이미 되돌아온 턴이면 출력 없이 끝내고 목록을 비운다', () => {
    const projectDir = newProject();
    const sessionId = newSession('active');
    recordEdit(sessionId, projectDir);
    const result = runHook({ hook_event_name: 'Stop', session_id: sessionId, cwd: projectDir, stop_hook_active: true }, projectDir);
    assert.equal(result.stdout, '');
    assert.equal(fs.existsSync(stateFileOf(sessionId)), false);
  });
  test('입력이 JSON 이 아니면 검사기가 멈췄다고 알린다', () => {
    const { decision, reason } = JSON.parse(runHook('not json', newProject()).stdout);
    assert.equal(decision, 'block');
    assert.match(reason, /검사기가 멈췄다/);
  });
});
