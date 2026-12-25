# 앱 배포 (Android·iOS)

Claude 에게 "안드로이드 배포해", "ios 배포해"라고 하면 `app-release` 스킬이 준비 확인 → 버전 올리기 PR → 빌드 → 업로드를 한다. 직접 할 때는 버전을 올려 `main` 에 합친 뒤 Node 24 이상에서 돌린다.

```bash
node scripts/release.mjs android --check              # 계정·서명 키 확인만
node scripts/release.mjs android                      # Google Play 내부 테스트
node scripts/release.mjs android --track alpha        # Google Play 비공개 테스트
node scripts/release.mjs android --track production   # 정식 출시(구글 심사)
node scripts/release.mjs ios                          # TestFlight. 심사 제출은 App Store Connect 에서
```

스크립트는 `main` 이 아니거나, 운영 서버 값이 아니거나, 서명 키가 없으면 만들지 않고 멈춘다.
관리자만 쓰는 앱이라 정식 출시보다 내부 테스트·TestFlight 가 맞다. 정식 출시하면 누구나 로그인 화면을 받는다.

## 버전

- Android — `android/app/build.gradle` 의 `versionCode`·`versionName`
- iOS — `ios/App/App.xcodeproj/project.pbxproj` 의 `CURRENT_PROJECT_VERSION`·`MARKETING_VERSION`(두 곳씩)

## 처음 한 번 준비할 것 (사람이 한다)

공개 저장소다. 키와 계정 파일은 절대 넣지 않는다. 업로드 키와 비밀번호는 다른 곳에도 보관한다.

1. **Android 업로드 키** — 아래로 만들고 `android/key.properties` 에 `storeFile`(절대 경로)·`storePassword`·`keyAlias`·`keyPassword` 를 적는다.

   ```bash
   keytool -genkeypair -v -keystore ~/kwakkit-keys/<앱>-upload.jks -alias upload -keyalg RSA -keysize 2048 -validity 10000
   ```

2. **Google Play 앱** — Play Console 에서 앱을 만들고 첫 `.aab` 는 화면에서 직접 올린다(`node scripts/build_release.mjs android` 로 만든다). 한 번도 출시하지 않은 앱에 스크립트로 올릴 때는 `--draft` 를 붙인다.
3. **Google Play 업로드 계정** — Google Cloud 에서 Google Play Android Developer API 를 켜고 서비스 계정을 만든다. Play Console 의 사용자 및 권한에서 그 계정을 이 앱의 출시 권한으로 초대한다. JSON 키는 `~/.config/kwakkit/play-service-account.json` 에 둔다.
4. **App Store 앱** — App Store Connect 의 앱 → 새로운 앱에서 번들 ID 를 골라 만든다. 번들 ID 가 목록에 없으면 Apple Developer 의 Identifiers 에 먼저 등록한다.
5. **App Store 업로드·서명 계정** — `~/.config/kwakkit/app-store.json` 에 적는다. 키는 App Store Connect 의 사용자 및 액세스 → 통합에서 만든 API 키, `teamId` 는 Apple Developer 의 팀 ID 다. 서명도 이 키로 하므로 Xcode 에서 Team 을 고르거나 커밋하지 않는다.

   ```json
   { "keyId": "…", "issuerId": "…", "teamId": "…", "keyFile": "/…/AuthKey_….p8" }
   ```

3번과 5번의 계정 파일은 같은 개발자 계정의 kwakkit 앱끼리 같이 쓴다.
