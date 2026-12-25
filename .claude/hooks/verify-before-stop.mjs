// 편집 도구가 고친 파일을 세션마다 적어 두었다가(PostToolUse), 턴을 끝내려 할 때(Stop) checks.mjs 의 검사를 돌려
// 실패하면 한 번 되돌려 보낸다.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

import { checksFor, isRecorded } from './checks.mjs';
import { runChecks } from './run-checks.mjs';

const STATE_DIR = path.join(os.tmpdir(), 'agent-verify-before-stop');
const EDITING_TASK_TYPES = new Set(['subagent', 'workflow', 'teammate']);
const PATCH_FILE_LINE = /^\*\*\* (?:Add File|Update File|Move to): (?<file>.+)$/;
const FEEDBACK_LIMIT = 6000;
const CLIP_MARKER = '\n…(중간 줄임)…\n';
const SECTION_GAP = '\n\n';
const FEEDBACK_HEADER =
  '끝내기 전 검사에서 실패가 나왔다. 고친 뒤에는 각 제목의 명령으로 직접 다시 확인한다 — 이 검사는 한 번만 되돌려 보내고, 다음 턴부터는 새로 고친 파일이 있을 때만 돈다.';
const FEEDBACK_FOOTER =
  '내 변경이 만든 실패는 고친다. 원래 있던 실패인지는 git blame 으로 가르고, 원래 있던 것이면 고치지 말고 보고에 "기존 N건(내 변경 아님)"으로 적는다. 무시 주석이나 타입 단언으로 덮지 않는다.';

export function pathsToRecord(input, { projectDir, platform }) {
  const paths = platform === 'win32' ? path.win32 : path.posix;
  const toolInput = input.tool_input;
  const targets =
    input.tool_name === 'apply_patch'
      ? toolInput.command
          .split(/\r?\n/)
          .map((line) => PATCH_FILE_LINE.exec(line.trim())?.groups.file)
          .filter(Boolean)
      : [toolInput.file_path ?? toolInput.notebook_path];
  return targets
    .map((target) => recordablePath(paths.resolve(input.cwd, target), { projectDir, paths }))
    .filter((file) => file !== null);
}

function recordablePath(filePath, { projectDir, paths }) {
  const relative = paths.relative(projectDir, filePath);
  const parts = relative.split(paths.sep);
  if (paths.isAbsolute(relative) || parts[0] === '..' || parts[0] === '.claude') return null;
  const file = parts.join('/');
  return isRecorded(file) ? file : null;
}

export function planStop(input, { readRecordedFiles, exists }) {
  if ((input.background_tasks ?? []).some((task) => EDITING_TASK_TYPES.has(task.type))) return { action: 'skip' };
  if (input.stop_hook_active) return { action: 'clear' };
  const files = readRecordedFiles().filter(exists);
  return files.length === 0 ? { action: 'clear' } : { action: 'check', files };
}

export function buildStopFeedback(failures) {
  const fixedLength = FEEDBACK_HEADER.length + FEEDBACK_FOOTER.length + SECTION_GAP.length * (failures.length + 1);
  const sectionLimit = Math.floor((FEEDBACK_LIMIT - fixedLength) / failures.length);
  const sections = failures.map(({ title, detail }) => clip(`[${title}]\n${detail}`, sectionLimit));
  return [FEEDBACK_HEADER, ...sections, FEEDBACK_FOOTER].join(SECTION_GAP);
}

function clip(text, limit) {
  if (text.length <= limit) return text;
  const head = Math.ceil((limit - CLIP_MARKER.length) / 2);
  const tail = limit - CLIP_MARKER.length - head;
  return `${text.slice(0, head)}${CLIP_MARKER}${text.slice(text.length - tail)}`;
}

function stateFileOf(sessionId) {
  return path.join(STATE_DIR, `${sessionId}.jsonl`);
}

function recordEditedFiles(input, projectDir) {
  const files = pathsToRecord(input, { projectDir, platform: process.platform });
  if (files.length === 0) return;
  fs.mkdirSync(STATE_DIR, { recursive: true });
  fs.appendFileSync(stateFileOf(input.session_id), files.map((file) => `${JSON.stringify(file)}\n`).join(''));
}

function loadRecordedFiles(stateFile) {
  if (!fs.existsSync(stateFile)) return [];
  const lines = fs.readFileSync(stateFile, 'utf8').split('\n').filter((line) => line !== '');
  return [...new Set(lines.map((line) => JSON.parse(line)))];
}

async function verifyBeforeStop(input, projectDir) {
  const stateFile = stateFileOf(input.session_id);
  const plan = planStop(input, {
    readRecordedFiles: () => loadRecordedFiles(stateFile),
    exists: (file) => fs.existsSync(path.join(projectDir, file)),
  });
  if (plan.action === 'skip') return;
  const failures = plan.action === 'check' ? await runChecks(checksFor(plan.files, projectDir), projectDir) : [];
  if (failures.length === 0) fs.rmSync(stateFile, { force: true });
  else printContinueDecision(buildStopFeedback(failures));
}

function gitTopLevel(cwd) {
  return execFileSync('git', ['rev-parse', '--show-toplevel'], { cwd, encoding: 'utf8' }).trim();
}

function printContinueDecision(reason) {
  process.stdout.write(JSON.stringify({ decision: 'block', reason }));
}

async function main() {
  let raw = '';
  for await (const chunk of process.stdin) raw += chunk;
  let eventName;
  try {
    const input = JSON.parse(raw);
    eventName = input.hook_event_name;
    const projectDir = process.env.CLAUDE_PROJECT_DIR ?? gitTopLevel(input.cwd);
    if (eventName === 'PostToolUse') recordEditedFiles(input, projectDir);
    else await verifyBeforeStop(input, projectDir);
  } catch (error) {
    if (eventName === 'PostToolUse') return;
    printContinueDecision(
      `끝내기 전 검사기가 멈췄다(${error}). .claude/hooks/verify-before-stop.mjs 를 고치거나 사람에게 알린다.`,
    );
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main();
