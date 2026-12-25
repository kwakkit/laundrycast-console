import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';

const repoRoot = fileURLToPath(new URL('../../', import.meta.url));
const readJson = (relative) => JSON.parse(fs.readFileSync(path.join(repoRoot, relative), 'utf8'));
const EVENTS = ['PreToolUse', 'PostToolUse', 'Stop'];
const SCRIPT_PATH = /\.claude\/hooks\/[\w-]+\.mjs/;

// 저장소 스크립트를 부르는 훅만 본다. Claude 쪽에만 있는 dart format 훅은 대상이 아니다
function scriptsByEvent(hooks) {
  return Object.fromEntries(
    EVENTS.map((event) => [
      event,
      (hooks[event] ?? [])
        .flatMap((group) => group.hooks.map((hook) => SCRIPT_PATH.exec([hook.command, ...(hook.args ?? [])].join(' '))?.[0]))
        .filter(Boolean)
        .sort(),
    ]),
  );
}

describe('Claude Code·Codex 훅 설정 — 두 도구를 같은 조건으로 돌릴 때', () => {
  const claudeScripts = scriptsByEvent(readJson('.claude/settings.json').hooks);
  const codexScripts = scriptsByEvent(readJson('.codex/hooks.json').hooks);

  test('두 도구가 같은 이벤트에 같은 훅 스크립트를 건다', () => {
    assert.deepEqual(codexScripts, claudeScripts);
    for (const event of EVENTS) assert.equal(claudeScripts[event].length, 1, event);
  });
  test('건 스크립트는 모두 저장소에 있다', () => {
    for (const script of Object.values(claudeScripts).flat()) assert.ok(fs.existsSync(path.join(repoRoot, script)), script);
  });
  test('셸로 저장소 파일을 고치는 명령은 막는다', () => {
    const result = spawnSync(process.execPath, [path.join(repoRoot, '.claude/hooks/block-shell-file-write.mjs')], {
      input: JSON.stringify({ cwd: repoRoot, tool_name: 'Bash', tool_input: { command: "sed -i '' 's/a/b/' README.md" } }),
      encoding: 'utf8',
    });
    assert.equal(JSON.parse(result.stdout).hookSpecificOutput.permissionDecision, 'deny');
  });
});

describe('Codex 용 스킬 사본(.agents/skills)', () => {
  const skillNames = (dir) => fs.readdirSync(path.join(repoRoot, dir)).filter((name) => !name.startsWith('.')).sort();
  const names = skillNames('.claude/skills');

  test('두 폴더의 스킬 이름 목록이 같다', () => {
    assert.deepEqual(skillNames('.agents/skills'), names);
  });
  for (const name of names) {
    test(`${name} 스킬의 SKILL.md 가 .claude/skills 쪽과 글자까지 같다`, () => {
      const read = (dir) => fs.readFileSync(path.join(repoRoot, dir, name, 'SKILL.md'), 'utf8');
      assert.equal(read('.agents/skills'), read('.claude/skills'));
    });
  }
});
