# 작업 규칙

AI(Claude Code·Codex)와 사람이 같이 따르는 규칙이다. 제품 설명·구조·코드 규칙·핵심 제약은 [`CLAUDE.md`](CLAUDE.md), 문서를 쓰는 곳과 양식은 [`docs/README.md`](docs/README.md), 영역별 함정은 `.claude/rules/`, 작업별 절차는 스킬에 있다. Codex 는 `CLAUDE.md` 를 자동으로 읽지 않으니 작업 전에 직접 읽는다.

## 이 저장소

런디캐스트 콘솔. React + TypeScript + Vite, Capacitor 로 감싼 Android·iOS 앱. **공개 저장소**라 커밋·PR·캡처가 누구에게나 보인다. 패키지 매니저는 npm 이다.

- 끝 검사
  - `npm run check` (타입 검사 + 린트 + 테스트)
  - `npm run build`
- 훅·스킬을 바꿨으면 `node --test .claude/hooks/*.test.mjs .githooks/*.test.mjs`
- **`main` 에 합치면 바로 운영에 배포된다** (Vercel 이 검사 → 빌드 → 배포, 설정은 `vercel.json`). `stage/<작업>-<YY-MM-DD>` 를 push 하면 개발 DB 에 붙는 미리보기로 배포된다. `vercel --prod` 는 사용자가 운영 배포를 시켰을 때만 쓴다. Vercel 프로젝트의 첫 배포는 옵션이 없어도 운영으로 나간다. 앱은 사용자가 배포하라고 했을 때 app-release 스킬(`node scripts/release.mjs`)로 올린다.
- 명령은 Node 24 이상에서 돌린다(Capacitor CLI 가 요구한다). `android/`·`ios/` 를 바꿨으면 `npm run app:prod` 뒤 두 앱을 빌드해 본다.
- DB 마이그레이션은 `../hachagak-console/supabase/migrations/` 에만 둔다. 하차각과 런디캐스트가 Supabase 프로젝트 하나를 같이 쓴다.

## git

- 기본 브랜치는 `main` 이다. 작업은 `feat/`·`fix/`·`docs/`·`chore/` 로 시작하는 브랜치에서 하고 PR 로 합친다.
- 커밋 메시지는 `type: 제목`. 제목은 한글, type 은 영문(feat·fix·refactor·docs·test·chore·ci·build·perf), scope 괄호는 붙이지 않는다.
- 커밋은 목적 하나씩 나눈다. 이번 작업에서 바꾼 파일만 경로로 지정해 올리고, 커밋 전에 `git status` 로 본다. `git add -A`·`git add .` 는 쓰지 않는다.
- 디버그·테스트용 임시 코드는 커밋하지 않는다.
- push·PR 은 사용자가 시켰거나 "PR 처리"·"마무리"를 요청했을 때 한다. 머지는 사용자가 하라고 했을 때만 한다. 강제 push 는 하지 않는다.
- push 직전에 `.githooks/pre-push` 가 바뀐 파일에 맞는 검사를 돌려 실패하면 멈춘다. 문서만 바뀐 push 는 건너뛴다. `npm install` 이 켠다(`scripts/install-git-hooks.mjs`).

## 문서 우선순위

내용이 서로 다르면 위에 있는 것을 따르고, 어긋난 곳을 보고한다.

1. 사용자 지시
2. 진행 중인 변경의 `docs/changes/<…>/` 문서 (그 변경 범위 안에서)
3. `CLAUDE.md` 의 핵심 제약과 `docs/` 의 본 스펙
4. 목업 (화면 모양에 한해)

코드와 본 스펙이 다르면 어느 쪽이 맞는지 묻는다.

## 일하는 순서

### 규모 판정

규모는 파일 수가 아니라 내용으로 본다. 값 하나면 그 값만 가장 작게 바꾼다.

| 요청 | 답 |
|---|---|
| 사실 확인·단일 함수·문법 | 결론부터 1~3줄 |
| 한 파일 수정 | 자기보고 3줄(code-quality 스킬) + 코드 |
| 설계 판단·여러 파일·스키마·계약 변경 | 흐름 전체(feature-flow 스킬) |

### 범위

- 범위는 요청한 것까지만이다. 옆 값도 바꿔야겠으면 이유 한 줄로 묻는다. 더 나은 방법이 보이면 제안만 한다.
- 본 스펙·목업에 없는 기능이나 새로 정해야 할 숫자가 필요하면 먼저 넣지 않고 "결정 필요: …"로 묻는다.
- 기존 코드의 규칙 위반은 고치지 않고 한 줄로 보고한다.
- 데이터 흐름·공통 로직·시간대에 영향이 가는 변경은 수정 전에 영향 범위를 보고한다. 앱·콘솔·마이그레이션이 다른 저장소에 나뉘어 있으니 같이 바뀌어야 하는 곳을 적는다.
- 검증된 파일을 통째로 다시 쓰지 않는다.

### 끝났다고 보고하기 전

- 위 '끝 검사'를 돌려 새로 생긴 실패가 0 일 때만 끝났다고 한다. 원래 있던 실패는 고치지 않고 "기존 N건(내 변경 아님)"으로 적는다.
- 끝내기 전 검사 훅(`.claude/hooks/verify-before-stop.mjs`)이 이번 세션에서 편집 도구로 고친 소스가 있으면 끝 검사를 돌려, 실패하면 한 번 되돌려 보낸다. 검사 명령은 `.claude/hooks/checks.mjs` 에 있고 push 전 검사와 같이 쓴다.
- 작업 마무리는 finish-task 스킬(푸시 전 규칙 확인 → 화면 확인 → PR 처리)을 따른다.
- 리뷰는 기능 단위(PR 하나)를 끝냈을 때 한 번, change-review 스킬로 한다.

### 보고

- 완료를 과장하지 않는다. 하위 기능 중 하나라도 안 되면 같은 줄에 쓴다.
- 돌려서 확인한 것과 읽고 추정한 것을 구분한다. 돌려 보지 않은 것은 "확인 필요"로 쓴다. 빌드·분석 통과는 화면 정상의 근거가 아니다.
- 확정과 미확정을 나눈다. 모르면 모른다고 하고 확인 방법을 준다.
- 검증에 쓴 데이터는 원복하고 원복을 확인한다.
- "안 건드렸지만 영향이 갈 수 있는 곳"을 한 줄 넣고, 임시 우회·TODO 를 남기면 위치를 적는다.
- 설명은 한국어로 쓴다.

### 스킬

- Claude Code 는 `.claude/skills/`, Codex 는 같은 내용의 `.agents/skills/` 를 읽는다. 스킬을 고치면 두 곳을 같게 맞춘다(`.claude/hooks/agent-config.test.mjs` 가 확인한다).
- 설계 판단·여러 파일·스키마·계약 변경이면 feature-flow, 버그를 고치기 전에 debugging, 첫 편집 전에 code-quality, 푸시·크론·전송·삭제·권한 코드를 바꿀 때 runtime-safety 를 불러온다. 나머지는 설명을 보고 필요할 때 쓴다.

## 안전

### 하지 않는 일·승인받는 일

- 하지 않는다: `git reset --hard`·`rm -rf`·강제 push·DB 덤프(`pg_dump`)·`supabase db reset`. 도구 설정이 흔한 표기를 막아도, 막힌 일을 다른 표기·스크립트로 하지 않는다.
- 승인 후에만: 운영에 닿는 Supabase 명령(`db push`·`functions deploy`·`secrets`·`link`·`db query`), 파일·브랜치 삭제, rebase·merge·stash·restore·clean, 외부 전송, CI·권한·운영 설정 변경, 스토어 제출. 지우기 전에 대상을 본다.
- 서버 구성은 `../hachagak-console/docs/servers.md` 에 있다. 개발 서버 값(`dev.json`·`.env.development.local`)으로 붙은 것이 아니면 모두 실제 사용자가 쓰는 운영 DB 다. 운영 DB 확인은 조회로만 하고, 스키마 변경은 마이그레이션 파일로 쓴다.

### 비밀값·개인정보

- secret(service role) 키·서비스 계정 키·서명 키는 소스·문서·로그 어디에도 넣지 않는다. 앱·콘솔에는 Publishable key 만 쓰고 빌드할 때 주입한다.
- `.env*`·`dart_defines/` 의 실제 값·`.secrets/` 는 열거나 출력하지 않는다.
- 제보 내용·기기 id·이메일을 커밋·PR·캡처에 싣지 않는다.

### 파일 편집

- 소스 수정은 편집 도구로만 한다. 셸 치환(`sed -i`·리다이렉트·tee)으로 쓰지 않는다. 흔한 표기는 훅(`.claude/hooks/block-shell-file-write.mjs`)이 막는다. 임시 출력은 임시 폴더에 쓴다. 생성 도구(`flutter gen-l10n`·`tool/` 스크립트)가 만드는 파일은 예외다.
- 문서·스크립트의 경로는 저장소 기준 상대경로로 쓴다. 특정 PC 의 절대경로를 커밋하지 않는다.
- 같은 파일에서 부분 편집이 두 번 연속 안 맞으면 파일 전체를 읽고 다시 쓴 뒤, `git diff` 로 바꾸려던 범위 밖이 그대로인지 본다.
