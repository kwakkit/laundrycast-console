// 이 저장소에서 돌릴 검사 명령. verify-before-stop.mjs(끝내기 전)와 .githooks/pre-push.mjs(push 전)가 같이 쓴다.
import fs from 'node:fs';
import path from 'node:path';

const AGENT_FILE = /^(?:\.claude|\.agents|\.codex|\.githooks)\//;
const CONFIG_FILE = /^(?:package(?:-lock)?\.json|tsconfig[\w.]*\.json|eslint\.config\.js|index\.html)$/;

const isTyped = (file) => /\.tsx?$/.test(file);
const isWebInput = (file) => isTyped(file) || CONFIG_FILE.test(file) || file.startsWith('src/');

export function isRecorded(file) {
  return isTyped(file);
}

export function checksFor(files, projectDir) {
  const checks = [];
  if (files.some(isWebInput)) {
    checks.push(
      { title: '타입 검사 — npx tsc -b', command: 'node', args: ['node_modules/typescript/bin/tsc', '-b', '--pretty', 'false'] },
      { title: '린트 — npx eslint .', command: 'node', args: ['node_modules/eslint/bin/eslint.js', '.'] },
      { title: '테스트 — npm test', command: 'node', args: ['node_modules/vitest/vitest.mjs', 'run'] },
    );
  }
  if (files.some((file) => AGENT_FILE.test(file))) checks.push(agentFilesCheck(projectDir));
  return checks;
}

function agentFilesCheck(projectDir) {
  const tests = ['.claude/hooks', '.githooks'].flatMap((dir) =>
    fs
      .readdirSync(path.join(projectDir, dir))
      .filter((name) => name.endsWith('.test.mjs'))
      .map((name) => `${dir}/${name}`),
  );
  return { title: '훅·스킬 사본 테스트 — node --test .claude/hooks/*.test.mjs .githooks/*.test.mjs', command: 'node', args: ['--test', ...tests] };
}
