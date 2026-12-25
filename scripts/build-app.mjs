// 앱(Capacitor)에 넣을 화면을 dist-app 에 만들고 android/·ios/ 에 복사한다.
//   npm run app:prod → 운영 서버(.env.local)
//   npm run app:dev  → 개발 서버(.env.development.local)
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SERVERS = {
  prod: { mode: 'production', envFile: '.env.local' },
  dev: { mode: 'development', envFile: '.env.development.local' },
};

const server = SERVERS[process.argv[2]];
if (!server) {
  console.error('사용법: node scripts/build-app.mjs <dev|prod>');
  process.exit(2);
}
// Vite 는 파일이 없으면 말없이 .env.local(운영) 값을 쓴다. 개발용으로 알고 운영 앱을 만들지 않게 멈춘다.
if (!fs.existsSync(path.join(root, server.envFile))) {
  console.error(`${server.envFile} 이 없다 — README 의 "앱 (Android·iOS)"를 본다`);
  process.exit(1);
}

function run(script, args) {
  const { status } = spawnSync(process.execPath, [path.join(root, 'node_modules', script), ...args], { cwd: root, stdio: 'inherit' });
  if (status !== 0) process.exit(status ?? 1);
}

run('typescript/bin/tsc', ['-b']);
run('vite/bin/vite.js', ['build', '--mode', server.mode, '--base=/', '--outDir', 'dist-app']);
run('@capacitor/cli/bin/capacitor', ['sync']);
