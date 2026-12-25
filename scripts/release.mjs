// 운영 서버용 앱을 만들어(build_release.mjs) 스토어에 올린다.
//   node <이 파일> android                     → Google Play 내부 테스트
//   node <이 파일> android --track alpha       → Google Play 비공개 테스트
//   node <이 파일> android --track production  → Google Play 프로덕션(구글 심사가 시작된다)
//   node <이 파일> ios                         → TestFlight (심사 제출은 App Store Connect 에서 사람이 한다)
//   node <이 파일> android --check             → 계정과 빌드 준비만 확인하고 아무것도 올리지 않는다
//   --draft  Play 에 초안으로 올린다. 아직 한 번도 출시하지 않은 앱은 초안만 받는다.
//
// 계정 파일은 저장소 밖에 둔다(README '앱 배포'). 값은 출력하지 않는다.
//   ~/.config/kwakkit/play-service-account.json   Google Cloud 서비스 계정 키
//   ~/.config/kwakkit/app-store.json              {"keyId": "...", "issuerId": "...", "teamId": "...", "keyFile": "/…/AuthKey_….p8"}
import { spawnSync } from 'node:child_process';
import { createSign } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..');
const accountDir = path.join(os.homedir(), '.config/kwakkit');
const PLAY = 'https://androidpublisher.googleapis.com';

function fail(message) {
  console.error(message);
  process.exit(1);
}

function readAccount(name) {
  const file = path.join(accountDir, name);
  if (!fs.existsSync(file)) fail(`계정 파일이 없다: ~/.config/kwakkit/${name} — README 의 "앱 배포"를 본다`);
  return JSON.parse(fs.readFileSync(file, 'utf8'));
}

const firstExisting = (...files) => files.map((file) => path.join(root, file)).find((file) => fs.existsSync(file));

function applicationId() {
  const gradle = firstExisting('android/app/build.gradle.kts', 'android/app/build.gradle');
  return /applicationId\s*=?\s*"([^"]+)"/.exec(fs.readFileSync(gradle, 'utf8'))[1];
}

async function playToken(account) {
  const now = Math.floor(Date.now() / 1000);
  const encode = (value) => Buffer.from(JSON.stringify(value)).toString('base64url');
  const unsigned = `${encode({ alg: 'RS256', typ: 'JWT' })}.${encode({
    iss: account.client_email,
    scope: 'https://www.googleapis.com/auth/androidpublisher',
    aud: 'https://oauth2.googleapis.com/token',
    iat: now,
    exp: now + 3600,
  })}`;
  const signature = createSign('RSA-SHA256').update(unsigned).sign(account.private_key, 'base64url');
  const response = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: `${unsigned}.${signature}` }),
  });
  if (!response.ok) fail(`Google 로그인 실패 (${response.status}) — 서비스 계정 키를 확인한다`);
  return (await response.json()).access_token;
}

async function openPlay() {
  const token = await playToken(readAccount('play-service-account.json'));
  const app = `/androidpublisher/v3/applications/${applicationId()}`;
  const call = async (method, url, body, contentType = 'application/json') => {
    const response = await fetch(url, {
      method,
      headers: { authorization: `Bearer ${token}`, ...(body && { 'content-type': contentType }) },
      body,
    });
    const text = await response.text();
    if (!response.ok) fail(`Google Play 가 거절했다 (${response.status}): ${text}`);
    return text ? JSON.parse(text) : {};
  };
  // edit 는 commit 하기 전까지 스토어에 아무 영향이 없다.
  const { id } = await call('POST', `${PLAY}${app}/edits`, '{}');
  return { call, edit: `${app}/edits/${id}` };
}

async function uploadAndroid({ track, draft }) {
  const bundle = firstExisting('build/app/outputs/bundle/release/app-release.aab', 'android/app/build/outputs/bundle/release/app-release.aab');
  if (!bundle) fail('만든 .aab 파일을 찾지 못했다');
  const { call, edit } = await openPlay();
  const { versionCode } = await call(
    'POST',
    `${PLAY}/upload${edit}/bundles?uploadType=media`,
    fs.readFileSync(bundle),
    'application/octet-stream',
  );
  const release = { versionCodes: [String(versionCode)], status: draft ? 'draft' : 'completed' };
  await call('PUT', `${PLAY}${edit}/tracks/${track}`, JSON.stringify({ track, releases: [release] }));
  await call('POST', `${PLAY}${edit}:commit`);
  console.log(`Google Play ${track} 에 올렸다: 버전 코드 ${versionCode}${draft ? ' (초안 — Play Console 에서 출시를 눌러야 나간다)' : ''}`);
}

function appStoreAccount() {
  const account = readAccount('app-store.json');
  if (!fs.existsSync(account.keyFile ?? '')) fail('app-store.json 의 keyFile 이 가리키는 .p8 파일이 없다');
  return account;
}

async function checkAppStore() {
  const { keyId, issuerId, keyFile } = appStoreAccount();
  const now = Math.floor(Date.now() / 1000);
  const encode = (value) => Buffer.from(JSON.stringify(value)).toString('base64url');
  const unsigned = `${encode({ alg: 'ES256', kid: keyId, typ: 'JWT' })}.${encode({ iss: issuerId, iat: now, exp: now + 300, aud: 'appstoreconnect-v1' })}`;
  const signature = createSign('SHA256').update(unsigned).sign({ key: fs.readFileSync(keyFile), dsaEncoding: 'ieee-p1363' }, 'base64url');
  const bundleId = applicationId();
  const response = await fetch(`https://api.appstoreconnect.apple.com/v1/apps?filter[bundleId]=${bundleId}&fields[apps]=bundleId`, {
    headers: { authorization: `Bearer ${unsigned}.${signature}` },
  });
  if (!response.ok) fail(`App Store Connect 로그인 실패 (${response.status}) — API 키를 확인한다`);
  const { data } = await response.json();
  if (!data.some((app) => app.attributes.bundleId === bundleId)) fail(`App Store Connect 에 ${bundleId} 앱이 없다 — docs/app-release.md 의 "App Store 앱"을 본다`);
}

function uploadIos() {
  const dir = firstExisting('build/ios/ipa', 'ios/App/build/ipa');
  const ipa = dir && fs.readdirSync(dir).find((name) => name.endsWith('.ipa'));
  if (!ipa) fail('만든 .ipa 파일을 찾지 못했다');
  const { keyId, issuerId, keyFile } = appStoreAccount();
  const { status } = spawnSync(
    'xcrun',
    ['altool', '--upload-app', '-f', path.join(dir, ipa), '--api-key', keyId, '--api-issuer', issuerId, '--p8-file-path', keyFile],
    { stdio: 'inherit' },
  );
  if (status !== 0) fail('App Store Connect 가 거절했다 — 위 메시지를 본다');
  console.log('App Store Connect 에 올렸다. 처리가 끝나면 TestFlight 에 보인다.');
}

function build(...args) {
  const { status } = spawnSync(process.execPath, [path.join(here, 'build_release.mjs'), ...args], { stdio: 'inherit' });
  if (status !== 0) process.exit(status ?? 1);
}

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    track: { type: 'string', default: 'internal' },
    draft: { type: 'boolean', default: false },
    check: { type: 'boolean', default: false },
  },
});
const [platform] = positionals;
if (!['android', 'ios'].includes(platform) || !['internal', 'alpha', 'production'].includes(values.track)) {
  console.error('사용법: release.mjs <android|ios> [--track internal|alpha|production] [--draft] [--check]');
  process.exit(2);
}

// 오래 걸리는 빌드보다 계정 확인을 먼저 한다.
if (platform === 'android') {
  const { call, edit } = await openPlay();
  await call('DELETE', `${PLAY}${edit}`);
} else {
  await checkAppStore();
}
console.log('스토어 계정 확인됨.');
if (values.check) {
  build(platform, '--check');
} else {
  build(platform);
  if (platform === 'android') await uploadAndroid(values);
  else uploadIos();
}
