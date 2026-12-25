import { spawn } from 'node:child_process';

const OUTPUT_TAIL_LENGTH = 1500;

export async function runChecks(checks, projectDir) {
  const results = await Promise.all(checks.map((check) => runCommand(check, projectDir)));
  return checks
    .map(({ title }, index) => ({ title, detail: judge(results[index]) }))
    .filter((failure) => failure.detail !== null);
}

export function judge({ code, output }) {
  if (code === 0) return null;
  return `종료 코드 ${code}. 출력 끝부분:\n${output.slice(-OUTPUT_TAIL_LENGTH)}`;
}

// git 이 훅에 넘기는 GIT_DIR 등이 남으면 flutter 가 자기 SDK 저장소 대신 이 저장소를 읽어 버전 확인에 실패한다
export function childEnv(env) {
  return { ...Object.fromEntries(Object.entries(env).filter(([name]) => !name.startsWith('GIT_'))), NO_COLOR: '1' };
}

function runCommand({ command, args }, cwd) {
  return new Promise((resolve) => {
    let output = '';
    const collect = (chunk) => {
      output += chunk;
    };
    const child = spawn(command === 'node' ? process.execPath : command, args, {
      cwd,
      env: childEnv(process.env),
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    child.stdout.setEncoding('utf8').on('data', collect);
    child.stderr.setEncoding('utf8').on('data', collect);
    // 명령이 없으면(PATH 에 flutter 없음) 통과가 아니라 그 검사의 실패로 본다
    child.on('error', (error) => resolve({ code: -1, output: String(error) }));
    child.on('close', (code) => resolve({ code, output }));
  });
}
