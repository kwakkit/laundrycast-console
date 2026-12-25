# 위험한 작업 — Claude Code 에만 해당하는 것

공통 규칙(하지 않는 일·승인받는 일·비밀값·파일 편집)은 AGENTS.md '안전' 절에 있다.

- 사람 확인이 보장되는 건 `.claude/settings.json` 의 deny·ask 규칙과 훅뿐이다. AGENTS.md 의 "승인 후에만"은 Claude 가 먼저 묻는 지시다. settings 는 흔한 표기만 글자로 막는다.
- 저장소 전체 검색은 Grep 도구로 한다.
- 임시 출력은 scratchpad 에 쓴다.
