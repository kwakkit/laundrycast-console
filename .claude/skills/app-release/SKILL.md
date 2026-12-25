---
name: app-release
description: Android·iOS 앱을 스토어에 올리는 순서 — 준비 확인, 버전 올리기 PR, 운영 서버용 빌드, Google Play·TestFlight 업로드, 결과 확인. "안드로이드 배포해", "ios 배포해", "앱 배포해", "스토어에 올려", "내부 테스트로 올려"를 요청받았을 때 사용한다. 웹 콘솔 배포와 Edge Function 배포에는 쓰지 않는다.
---

# 앱 배포

사용자가 말한 플랫폼만 배포한다. "앱 배포해"면 Android 와 iOS 둘 다 한다.
올리는 곳을 말하지 않았으면 Android 는 내부 테스트, iOS 는 TestFlight 다. "비공개 테스트"는 `--track alpha` 다. 실제 사용자에게 나가는 `--track production` 은 사용자가 "프로덕션"·"정식 출시"라고 말했을 때만 쓴다.

## 이 프로젝트에서

- 준비 확인: `node scripts/release.mjs <android|ios> --check`
- 빌드와 업로드: `node scripts/release.mjs <android|ios>` (정식 출시는 `android --track production`)
- 버전: Android 는 `android/app/build.gradle` 의 `versionCode`·`versionName`, iOS 는 `ios/App/App.xcodeproj/project.pbxproj` 의 `CURRENT_PROJECT_VERSION`·`MARKETING_VERSION`(두 곳씩). 번호는 스토어에 올린 적 있는 번호보다 커야 한다.
- Node 24 이상에서 돌린다. 웹 콘솔은 `main` 에 합치면 저절로 배포되므로 이 순서가 필요 없다.

## 순서

1. 준비 확인을 돌린다. 계정 파일이나 서명 키가 없으면 거기서 멈추고, 무엇이 없는지와 README '앱 배포'의 어느 단계인지 알린다. 키를 대신 만들거나 다른 프로젝트의 키를 쓰지 않는다.
2. 이번에 나가는 변경을 `git log <마지막 배포 커밋>..origin/main --oneline` 으로 뽑아, 버전과 함께 사용자에게 보인다. `docs/release.md` 에 먼저 반영할 DB·함수가 남아 있으면 배포 전에 알린다.
3. 버전을 올린 PR 을 만든다. 머지는 사용자가 하라고 했을 때만 한다.
4. 머지된 `main` 을 받은 뒤 빌드와 업로드를 돌린다. 스크립트가 `main` 이 아니거나, 운영 서버 값이 아니거나, 서명 키가 없으면 스스로 멈춘다. 멈추면 우회하지 않고 이유를 알린다.
5. 결과를 확인해 알린다.
   - Android — 스크립트가 출력한 버전 코드와 트랙. 프로덕션은 구글 심사를 거친다.
   - iOS — TestFlight 에 올라간 것까지다. App Store 심사 제출은 App Store Connect 에서 사람이 누른다.

"올렸다"와 "출시됐다"를 구분해 적는다. 심사가 끝나고 스토어에서 받아 보기 전에는 출시됐다고 하지 않는다.
