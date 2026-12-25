// 스토어에 올릴 파일을 만든다. 올리는 것은 release.mjs 가 한다.
//   node scripts/build_release.mjs android          → android/app/build/outputs/bundle/release/app-release.aab
//   node scripts/build_release.mjs ios              → ios/App/build/ipa/*.ipa
//   node scripts/build_release.mjs android --check  → 준비가 됐는지만 본다
// 개발 서버에 붙은 앱이나 서명 없는 앱이 스토어로 나가지 않게, 준비가 안 됐으면 만들지 않는다.
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadEnv } from 'vite';

const PRODUCTION_URL = 'https://xsbdwhbrrvmdmpgzjdnm.supabase.co';
const IOS_PROJECT = 'ios/App/App.xcodeproj';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');
const exists = (file) => fs.existsSync(path.join(root, file));
const git = (...args) => execFileSync('git', args, { cwd: root, encoding: 'utf8' }).trim();
const iosTeam = () => /DEVELOPMENT_TEAM = (\w+);/.exec(read(`${IOS_PROJECT}/project.pbxproj`))?.[1];

function serverProblems() {
  const env = loadEnv('production', root);
  const problems = [];
  if (env.VITE_SUPABASE_URL?.replace(/\/$/, '') !== PRODUCTION_URL) problems.push('.env.local 의 VITE_SUPABASE_URL 이 운영 서버가 아니다');
  if (!env.VITE_SUPABASE_PUBLISHABLE_KEY) problems.push('.env.local 에 VITE_SUPABASE_PUBLISHABLE_KEY 가 없다');
  return problems;
}

function signingProblems(platform) {
  if (platform === 'ios') {
    if (process.platform !== 'darwin') return ['iOS 는 맥에서만 만들 수 있다'];
    return iosTeam() ? [] : ['iOS 서명 팀이 없다 — Xcode 에서 App → Signing & Capabilities → Team 을 고른다(Apple Developer 유료 계정)'];
  }
  if (!exists('android/key.properties')) return ['android/key.properties 가 없다 — README 의 "앱 배포"를 보고 업로드 키를 만든다'];
  const storeFile = /^storeFile\s*=\s*(.+)$/m.exec(read('android/key.properties'))?.[1].trim();
  const found = storeFile && fs.existsSync(path.resolve(root, 'android/app', storeFile));
  return found ? [] : ['android/key.properties 의 storeFile 이 가리키는 키 파일이 없다'];
}

function sourceProblems() {
  git('fetch', '--quiet', 'origin', 'main');
  const problems = [];
  if (git('status', '--porcelain') !== '') problems.push('커밋하지 않은 변경이 있다');
  if (git('rev-parse', 'HEAD') !== git('rev-parse', 'origin/main')) problems.push('지금 코드가 origin/main 과 다르다 — 스토어에는 main 만 올린다');
  return problems;
}

function version(platform) {
  if (platform === 'android') {
    const gradle = read('android/app/build.gradle');
    return `${/versionName "([^"]+)"/.exec(gradle)[1]}+${/versionCode (\d+)/.exec(gradle)[1]}`;
  }
  const project = read(`${IOS_PROJECT}/project.pbxproj`);
  return `${/MARKETING_VERSION = ([^;]+);/.exec(project)[1]}+${/CURRENT_PROJECT_VERSION = ([^;]+);/.exec(project)[1]}`;
}

function run(command, args, cwd = root) {
  console.log(`\n$ ${command} ${args.join(' ')}`);
  const { status } = spawnSync(command, args, { cwd, stdio: 'inherit' });
  if (status !== 0) process.exit(status ?? 1);
}

function buildIos() {
  const output = path.join(root, 'ios/App/build');
  const options = path.join(output, 'ExportOptions.plist');
  fs.mkdirSync(output, { recursive: true });
  fs.writeFileSync(
    options,
    `<?xml version="1.0" encoding="UTF-8"?>
<plist version="1.0"><dict>
<key>method</key><string>app-store-connect</string>
<key>teamID</key><string>${iosTeam()}</string>
</dict></plist>
`,
  );
  const archive = path.join(output, 'App.xcarchive');
  run('xcodebuild', ['-project', IOS_PROJECT, '-scheme', 'App', '-destination', 'generic/platform=iOS', '-archivePath', archive, '-allowProvisioningUpdates', 'archive']);
  run('xcodebuild', ['-exportArchive', '-archivePath', archive, '-exportOptionsPlist', options, '-exportPath', path.join(output, 'ipa'), '-allowProvisioningUpdates']);
}

const [platform, option] = process.argv.slice(2);
if (!['android', 'ios'].includes(platform) || (option !== undefined && option !== '--check')) {
  console.error('사용법: node scripts/build_release.mjs <android|ios> [--check]');
  process.exit(2);
}

const problems = [...serverProblems(), ...signingProblems(platform), ...sourceProblems()];
console.log(`버전 ${version(platform)} (${platform}, 운영 서버)`);
if (problems.length > 0) {
  console.error(`아직 만들 수 없다:\n${problems.map((problem) => `- ${problem}`).join('\n')}`);
  process.exit(1);
}
if (option === '--check') {
  console.log('준비됐다.');
  process.exit(0);
}
run('npm', ['run', 'check']);
run('npm', ['run', 'app:prod']);
if (platform === 'android') run('./gradlew', ['bundleRelease'], path.join(root, 'android'));
else buildIos();
