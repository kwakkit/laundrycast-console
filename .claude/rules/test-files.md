---
paths:
  - "**/*.test.{ts,tsx}"
---

# 테스트 파일

- 전체는 `npm test`, 파일 하나는 `npx vitest run <경로>`. 테스트는 대상 파일 옆에 둔다. vitest 는 `src/` 의 테스트만 돌린다. 훅 테스트는 `node --test` 로 돌린다.
- 기본 환경은 node 다. 화면 테스트는 파일 첫 줄에 `// @vitest-environment jsdom` 을 적는다.
- `describe`·`it`·`vi` 는 전역이 아니라 `vitest` 에서 import 하고, 화면 테스트는 `afterEach(cleanup)` 을 직접 부른다.
- 실제 Supabase 를 부르지 않는다. `../lib/api` 를 `vi.mock` 으로 갈아 끼운다.
- vitest 는 타입을 검사하지 않는다. 타입 오류는 `npm run check` 가 잡는다.
