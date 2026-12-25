import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

import { checksFor } from '../.claude/hooks/checks.mjs';
import { runChecks } from '../.claude/hooks/run-checks.mjs';

const ZERO_SHA = /^0+$/;
const FOOTER =
  '고친 뒤 다시 push 한다. 원래 있던 실패인지는 git blame 으로 가른다. 급하면 git push --no-verify 로 건너뛸 수 있지만, 검사 없이 올라간다.';

export function parsePushRefs(stdinText) {
  return stdinText
    .split(/\r?\n/)
    .filter((line) => line.trim() !== '')
    .map((line) => {
      const [localRef, localSha, remoteRef, remoteSha] = line.trim().split(/\s+/);
      return { localRef, localSha, remoteRef, remoteSha };
    });
}

export function diffRangeOf(ref, { mergeBase }) {
  if (ZERO_SHA.test(ref.localSha)) return null;
  const base = ZERO_SHA.test(ref.remoteSha) ? mergeBase(ref.localSha) : ref.remoteSha;
  return { base, head: ref.localSha };
}

function git(args, cwd) {
  return execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
}

function changedFilesOf(refs, projectDir) {
  const files = new Set();
  for (const ref of refs) {
    const range = diffRangeOf(ref, { mergeBase: (sha) => git(['merge-base', sha, 'origin/HEAD'], projectDir) });
    if (range === null) continue;
    // 지운 파일도 넣는다 — 지운 파일을 쓰던 곳이 깨지는지 봐야 한다
    const output = git(['-c', 'core.quotePath=false', 'diff', '--name-only', range.base, range.head], projectDir);
    for (const file of output.split('\n').filter(Boolean)) files.add(file);
  }
  return [...files];
}

async function main() {
  const projectDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
  let raw = '';
  for await (const chunk of process.stdin) raw += chunk;
  try {
    const checks = checksFor(changedFilesOf(parsePushRefs(raw), projectDir), projectDir);
    if (checks.length === 0) return;
    process.stderr.write(`push 전 검사 ${checks.length}개를 돌린다…\n`);
    const failures = await runChecks(checks, projectDir);
    if (failures.length === 0) return;
    const sections = failures.map(({ title, detail }) => `[${title}]\n${detail}`);
    process.stderr.write(`push 전 검사에서 실패가 나와 push 를 멈췄다.\n\n${sections.join('\n\n')}\n\n${FOOTER}\n`);
    process.exitCode = 1;
  } catch (error) {
    process.stderr.write(`push 전 검사기가 멈춰서 push 를 멈췄다(${error}). git fetch 뒤 다시 하거나 .githooks/pre-push.mjs 를 고친다.\n`);
    process.exitCode = 1;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main();
