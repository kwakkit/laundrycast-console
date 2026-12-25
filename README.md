# 런디캐스트 콘솔 (laundrycast-console)

빨래 건조 예보 앱 **런디캐스트**를 운영하는 관리자 웹. React + TypeScript + Vite, 데이터는 Supabase(RLS).
배포: GitHub Pages — `https://kwakkit.github.io/laundrycast-console/`

| 화면 | 하는 일 | 표 · 함수 |
|---|---|---|
| 대시보드 | 예측 정확도(오차 · 피드백률) · 활성 기기 · 수집 격자 · 기상청 호출 대 한도 · 날씨 API · 푸시 · 이벤트 · 지역/언어별 사용자 | `lc_console_overview()` (집계만) |
| 공지 | 앱 오늘 화면 맨 위 배너. 게시 기간(한국 시각) | `lc_notices` |
| 원격 설정 | 버전 체크(`min_version` · `latest_version`) 등 — 앱은 시작할 때 읽음 | `lc_app_config` |
| 제보함 | 앱 설정 > 문의·오류 제보. 상태 · 관리자 메모 | `lc_feedback` |

## 실행

```bash
npm install
cp .env.example .env.local   # VITE_SUPABASE_URL · VITE_SUPABASE_PUBLISHABLE_KEY
npm run dev                  # http://localhost:5173/laundrycast-console/
npm run check                # 타입 검사 + 린트 + 테스트
npm run build                # dist/
```

## 푸시 전 확인

규칙 전체는 [`AGENTS.md`](AGENTS.md)에 있다. push 하면 `.githooks/pre-push` 가 타입 검사·린트·테스트를 다시 돌려 실패하면 멈춘다(`npm install` 이 켠다).

1. 검사 — `npm run check` 와 `npm run build`. 내 변경으로 새로 생긴 실패가 0 이어야 한다.
2. 커밋 — `git status` 로 이번 작업 파일만 들어갔는지 본다. 메시지는 `type: 제목`(제목은 한글). 공개 저장소라 비밀값·실제 운영 데이터가 없는지 한 번 더 본다.
3. 문서 — 문서를 쓰는 곳과 양식은 [`docs/README.md`](docs/README.md)를 따른다. 합친 뒤 따로 반영할 일은 [`docs/release.md`](docs/release.md)에 순서대로 적는다.
4. 화면 — 화면을 바꿨으면 실제로 띄워 폰·태블릿·웹 폭, 라이트·다크를 본다. 못 본 조건은 "화면 확인 필요"로 적는다.

> AI 에게 시킬 때 — "푸시 전 프로젝트 규칙, README.md 규칙 준수 확인해"

## PR 처리

1. 작업 브랜치를 push 하고 `main` 으로 PR 을 만든다. PR 하나에는 요청한 변경 하나만 담는다.
2. 설명에는 무엇을 왜 바꿨는지, 확인한 것, 배포할 때 할 일(없으면 "없음")을 쓴다.
3. **머지가 곧 운영 배포다.** DB 마이그레이션이 먼저여야 하면 적용한 뒤에 머지한다.
4. 머지한 뒤 Actions 결과와 배포된 화면을 본다.

> AI 에게 시킬 때 — "PR 처리하기"

## 관리자 등록

콘솔 관리자는 `lc_admins` 표에 있는 계정만(하차각 콘솔 관리자와 별개).

1. Supabase 대시보드 → Authentication → Users → **Add user**(이메일 · 비밀번호, Auto Confirm).
2. SQL Editor 에서:
   ```sql
   insert into public.lc_admins (user_id)
   select id from auth.users where email = 'YOUR_EMAIL';
   ```

## 배포 (GitHub Pages)

| | 주소 | 배포되는 때 | 붙는 DB(저장소 변수) |
|---|---|---|---|
| 운영 서버 | https://kwakkit.github.io/laundrycast-console/ | `main` 에 합칠 때 | `VITE_SUPABASE_URL` · `VITE_SUPABASE_PUBLISHABLE_KEY` |
| 개발 서버 | https://kwakkit.github.io/laundrycast-console/dev/ | `stage/<작업>-<YY-MM-DD>` 를 push 할 때 | `DEV_SUPABASE_URL` · `DEV_SUPABASE_PUBLISHABLE_KEY` |

`.github/workflows/deploy.yml` 이 검사 → 빌드 → Pages 배포를 한다. `/dev/` 는 가장 마지막에 커밋된 `stage/` 브랜치다.
개발 서버를 처음 만드는 순서와 DB·함수 반영은 [`hachagak-console` 의 `docs/servers.md`](https://github.com/kwakkit/hachagak-console/blob/main/docs/servers.md) 에 있다.
처음 한 번: 저장소 Settings → Pages → Source **GitHub Actions**, Settings → Environments → github-pages 의 배포 브랜치에 `main` 과 `stage/*`.

## 앱 (Android·iOS)

같은 화면을 [Capacitor](https://capacitorjs.com) 로 감싼 앱이다. Node 24 이상, Android Studio, Xcode 가 필요하다. 앱 id 는 `com.kwakkit.laundrycast.console`.

```bash
npm run app:dev    # 개발 서버(.env.development.local) 화면을 android/·ios/ 에 넣는다
npm run app:prod   # 운영 서버(.env.local) 화면을 넣는다
npx cap open android   # Android Studio 에서 실행
npx cap open ios       # Xcode 에서 실행
```

화면을 고칠 때마다 `app:dev`·`app:prod` 를 다시 돌려야 앱에 들어간다. 웹을 배포해도 설치된 앱은 바뀌지 않는다.

### 앱 배포

Claude 에게 "안드로이드 배포해", "ios 배포해"라고 한다. 처음 준비할 키·계정과 직접 돌리는 명령은 [`docs/app-release.md`](docs/app-release.md). 스토어에 올리는 앱은 항상 운영 서버에 붙는다.

## 보안

- 키는 Publishable key 만. **secret(service_role) key 는 어디에도 넣지 않는다** — 권한은 전부 DB RLS.
- 앱 사용자(익명 로그인)도 같은 Supabase 프로젝트를 쓴다 → 콘솔은 로그인 뒤 `lc_is_admin()` 으로 한 번 더 막고,
  실제 권한은 RLS(`lc_is_admin()`)가 막는다. 대시보드는 집계 함수만 불러 원본 기기 행이 화면으로 오지 않는다.
- 정확한 위치는 없다 — 지역은 미세먼지 권역(시·도 수준) 집계, 제보의 기기 id 는 앱이 만든 랜덤 UUID.
