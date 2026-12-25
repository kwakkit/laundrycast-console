// iOS 앱을 서명해 .ipa 로 만든다. build_release.mjs 가 쓴다.
// 팀과 API 키는 저장소가 아니라 ~/.config/kwakkit/app-store.json 에서 읽는다(docs/app-release.md).
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const ACCOUNT_FILE = path.join(os.homedir(), '.config/kwakkit/app-store.json');

export function iosSigningProblems() {
  if (process.platform !== 'darwin') return ['iOS 는 맥에서만 만들 수 있다'];
  if (!fs.existsSync(ACCOUNT_FILE)) return ['~/.config/kwakkit/app-store.json 이 없다 — docs/app-release.md 를 본다'];
  const account = JSON.parse(fs.readFileSync(ACCOUNT_FILE, 'utf8'));
  const unset = ['keyId', 'issuerId', 'keyFile', 'teamId'].filter((key) => !account[key]);
  if (unset.length > 0) return [`app-store.json 에 값이 없다: ${unset.join(', ')}`];
  return fs.existsSync(account.keyFile) ? [] : ['app-store.json 의 keyFile 이 가리키는 .p8 파일이 없다'];
}

/** container: ['-workspace', 경로] 또는 ['-project', 경로]. .ipa 는 outputDir/ipa 에 생긴다. */
export function archiveIos({ container, scheme, outputDir }) {
  const account = JSON.parse(fs.readFileSync(ACCOUNT_FILE, 'utf8'));
  const signing = [
    '-allowProvisioningUpdates',
    '-authenticationKeyPath', account.keyFile,
    '-authenticationKeyID', account.keyId,
    '-authenticationKeyIssuerID', account.issuerId,
  ];
  const archive = path.join(outputDir, 'App.xcarchive');
  const options = path.join(outputDir, 'ExportOptions.plist');
  fs.mkdirSync(outputDir, { recursive: true });
  fs.writeFileSync(
    options,
    `<?xml version="1.0" encoding="UTF-8"?>
<plist version="1.0"><dict>
<key>method</key><string>app-store-connect</string>
<key>signingStyle</key><string>automatic</string>
<key>teamID</key><string>${account.teamId}</string>
</dict></plist>
`,
  );
  xcodebuild('iOS 앱 만들기', [
    ...container, '-scheme', scheme, '-configuration', 'Release', '-destination', 'generic/platform=iOS',
    '-archivePath', archive, ...signing, `DEVELOPMENT_TEAM=${account.teamId}`, 'CODE_SIGN_STYLE=Automatic', 'archive',
  ]);
  xcodebuild('.ipa 로 내보내기', [
    '-exportArchive', '-archivePath', archive, '-exportOptionsPlist', options,
    '-exportPath', path.join(outputDir, 'ipa'), ...signing,
  ]);
}

function xcodebuild(title, args) {
  console.log(`\n$ xcodebuild — ${title}`);
  const { status } = spawnSync('xcodebuild', ['-quiet', ...args], { stdio: 'inherit' });
  if (status !== 0) process.exit(status ?? 1);
}
