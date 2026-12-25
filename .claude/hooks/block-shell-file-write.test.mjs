import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { findBlockedShellCommand } from './block-shell-file-write.mjs';

const REPO_ROOT_FILES = ['.env', '.env.development.local', '.env.example', 'package.json', 'src'];

const MAC = {
  shell: 'bash',
  platform: 'darwin',
  cwd: '/Users/dev/repo',
  home: '/Users/dev',
  env: { TMPDIR: '/var/folders/xy/T/' },
  writableDirs: ['/var/folders/xy/T'],
  readDir: (dir) => (dir === '/Users/dev/repo' ? REPO_ROOT_FILES : []),
};
const WINDOWS_BASH = {
  shell: 'bash',
  platform: 'win32',
  cwd: 'D:\\Web\\repo',
  home: 'C:\\Users\\dev',
  env: { TEMP: 'C:\\Users\\dev\\AppData\\Local\\Temp' },
  writableDirs: ['C:\\Users\\dev\\AppData\\Local\\Temp'],
  readDir: (dir) => (dir.toLowerCase() === 'd:\\web\\repo' ? REPO_ROOT_FILES : []),
};
const WINDOWS_POWERSHELL = { ...WINDOWS_BASH, shell: 'powershell' };

const suites = [
  {
    title: 'Bash(macOS)',
    context: MAC,
    fileWrites: [
      ['sed -i 로 저장소 파일을 고치면 막는다', "sed -i 's/a/b/' src/app.ts", 'sed -i', 'src/app.ts'],
      ["macOS 식 sed -i '' 도 막는다", "sed -i '' 's/a/b/' src/app.ts", 'sed -i', 'src/app.ts'],
      ['옵션을 붙여 쓴 sed -Ei 도 막는다', "sed -Ei 's/a/b/g' src/a.ts", 'sed -i', 'src/a.ts'],
      ['sed --in-place 도 막는다', "sed --in-place=.bak -e 's/a/b/' README.md", 'sed -i', 'README.md'],
      ['perl -pi 로 고치면 막는다', "perl -pi -e 's/a/b/' src/x.ts", 'perl -i', 'src/x.ts'],
      ['perl 옵션 사이의 -i 도 막는다', "perl -0777 -i -pe 's/a/b/s' src/x.ts", 'perl -i', 'src/x.ts'],
      ['awk -i inplace 로 고치면 막는다', "awk -i inplace '{print}' src/x.ts", 'awk -i', 'src/x.ts'],
      ['xargs 로 넘긴 파일을 sed -i 로 고치면 작업 폴더를 대상으로 막는다', "grep -rl foo src | xargs sed -i 's/foo/bar/'", 'sed -i', '.'],
      ['find -exec 로 sed -i 를 돌리면 작업 폴더를 대상으로 막는다', "find src -name '*.ts' -exec sed -i 's/a/b/' {} +", 'sed -i', '.'],
      [
        'while read 로 받은 파일을 sed -i 로 고치면 작업 폴더를 대상으로 막는다',
        `grep -rl foo src | while read -r f; do sed -i 's/a/b/' "$f"; done`,
        'sed -i',
        '.',
      ],
      ['for 반복문 변수로 sed -i 를 돌려도 작업 폴더를 대상으로 막는다', `for f in src/a.ts src/b.ts; do sed -i 's/a/b/' "$f"; done`, 'sed -i', '.'],
      ['heredoc 을 > 로 저장소 파일에 쓰면 막는다', "cat > src/new.ts <<'EOF'\nexport const a = 1 > 0;\nEOF", '>', 'src/new.ts'],
      ['>> 로 덧붙여도 막는다', 'echo hi >> notes.md', '>>', 'notes.md'],
      ['따옴표로 감싼 대상도 막는다', 'printf \'x\' > "docs/a b.md"', '>', 'docs/a b.md'],
      ['stderr 를 저장소 파일로 보내도 막는다', 'npx tsc 2> errors.log', '2>', 'errors.log'],
      ['&> 로 보내도 막는다', 'npm test &> out.txt', '&>', 'out.txt'],
      ['tee 로 저장소 파일에 쓰면 막는다', 'echo x | tee src/x.ts', 'tee', 'src/x.ts'],
      ['tee 대상 중 하나라도 임시 폴더 밖이면 막는다', 'echo x | tee -a /tmp/ok.txt src/x.ts', 'tee', 'src/x.ts'],
      ['cd 로 옮긴 다른 저장소에 상대경로로 써도 막는다', 'cd /Users/dev/other && echo x > a.txt', '>', 'a.txt'],
      ['절대경로로 다른 폴더에 써도 막는다', 'echo x > /Users/dev/other/src/a.ts', '>', '/Users/dev/other/src/a.ts'],
      ['홈 폴더(~)에 써도 막는다', 'echo x > ~/notes.txt', '>', '~/notes.txt'],
      ['값을 아는 변수로 저장소 파일을 가리켜도 막는다', 'F=src/app.ts; echo x > "$F"', '>', 'src/app.ts'],
    ],
    envReads: [
      ['git show 로 이력의 .env 를 꺼내면 막는다', 'git show HEAD~3:.env', 'git', 'HEAD~3:.env'],
      ['git log -p 로 .env 이력을 보면 막는다', 'git log -p -- .env.development.local', 'git', '.env.development.local'],
      ['.env* 글롭으로 읽어도 막는다', 'head -n 3 .env*', 'head', '.env*'],
      ['다른 폴더의 .env 를 경로로 읽어도 막는다', 'cat /Users/dev/other/.env.local', 'cat', '/Users/dev/other/.env.local'],
      ['node --env-file 로 읽어도 막는다', 'node --env-file=.env scripts/check.js', 'node', '--env-file=.env'],
      ['< 로 .env 를 읽어도 막는다', 'while read -r l; do echo "$l"; done < .env', '<', '.env'],
      ['저장소 루트를 grep -r 로 훑으면 막는다', 'grep -rn TOSS_SECRET_KEY .', 'grep -r', '.'],
      ['경로 없이 grep -r 을 돌리면 작업 폴더를 훑는 것으로 보고 막는다', 'grep -rl BILLING_AES_KEY', 'grep -r', '.'],
      ['cd 로 하위 폴더에 들어가 상위(저장소 루트)를 훑어도 막는다', 'cd src && grep -Rn TOSS ..', 'grep -r', '..'],
      ['다른 파일만 --exclude 로 빼면 막는다', "grep -rn TOSS . --exclude='*.md'", 'grep -r', '.'],
      ['따옴표 없이 떨어진 --exclude 값은 셸이 펼치므로 막는다', 'grep -rn TOSS . --exclude .env*', 'grep', '.env*'],
    ],
    allowed: [
      ['2>&1 로 출력을 합치기만 하면 통과시킨다', 'npx tsc --noEmit 2>&1 | tail -5'],
      ['따옴표 안의 > 는 리다이렉트로 보지 않는다', 'node -e "if (a > b) console.log(1)"'],
      ['따옴표 안의 => 는 리다이렉트로 보지 않는다', 'grep -n "=>" src/a.ts'],
      ['/dev/null 로 버리면 통과시킨다', 'cmd > /dev/null 2>&1'],
      ['/tmp 에 쓰면 통과시킨다', 'echo x > /tmp/out.txt'],
      ['임시 폴더 환경 변수로 쓰면 통과시킨다', 'echo x > "$TMPDIR/out.txt"'],
      ['같은 명령에서 임시 폴더로 정한 변수로 쓰면 통과시킨다', 'S=/var/folders/xy/T/s; echo 1 > "$S/out.txt"'],
      ['값을 알 수 없는 변수로 쓰면 막지 않는다', 'echo 1 > "$OUT_DIR/out.txt"'],
      ['-i 없는 sed 는 통과시킨다', "sed -n '1,20p' src/a.ts"],
      ['heredoc 본문의 > 는 보지 않는다', "node - <<'EOF'\nconst a = 1 > 0;\nEOF"],
      ['[[ ]] 안의 > 는 비교로 본다', '[[ "$a" > "$b" ]] && echo ok'],
      ['산술식 안의 > 는 비교로 본다', 'echo $(( 3 > 2 ))'],
      ['프로세스 치환은 파일 쓰기로 보지 않는다', 'diff <(sort a.txt) <(sort b.txt)'],
      ['tee 로 임시 폴더에 쓰면 통과시킨다', 'git log -5 | tee /tmp/log.txt'],
      ['-i 없는 perl 은 통과시킨다', "perl -ne 'print if /x/' src/a.ts"],
      ['cd /tmp 뒤 상대경로로 쓰면 통과시킨다', 'cd /tmp && echo x > a.txt'],
      ['임시 폴더로 옮긴 뒤 값을 모르는 파일을 sed -i 로 고치면 통과시킨다', `cd /tmp && sed -i 's/a/b/' "$F"`],
      ['awk 프로그램 안의 > 는 보지 않는다', "awk '{ if ($1 > 5) print }' data.txt"],
      ['커밋 메시지 heredoc 안의 > 는 보지 않는다', 'git commit -m "$(cat <<\'EOF\'\nfix: a > b 정리\nEOF\n)"'],
      ['명령이 아니라 인자로 쓴 tee 는 보지 않는다', 'grep -rn tee src'],
      ['realpath 로 풀린 /private/var 임시 폴더에 쓰면 통과시킨다', 'echo x > /private/var/folders/xy/T/a.txt'],
      ['.env.example 은 읽어도 통과시킨다', 'cat .env.example'],
      ['.env 와 이름만 비슷한 파일은 통과시킨다', 'cat .envrc src/config/env.ts'],
      ['커밋 메시지 안의 .env 글자는 보지 않는다', 'git commit -m "chore: .env 읽기를 막는다"'],
      ["git 이력 검색에서 ':!.env*' 로 빼면 통과시킨다", "git log -p -S TOSS -- . ':!.env*'"],
      ['src 아래만 grep -r 로 훑으면 통과시킨다', 'grep -rn TOSS src'],
      ['--include 로 고른 파일만 훑으면 통과시킨다', "grep -rn TOSS . --include='*.ts'"],
      ['--exclude= 로 .env 를 빼면 통과시킨다', "grep -rn TOSS . --exclude='.env*'"],
      ['-r 없는 grep 은 통과시킨다', 'grep -n TOSS src/config/env.ts'],
    ],
  },
  {
    title: 'Git Bash(Windows)',
    context: WINDOWS_BASH,
    fileWrites: [
      ['드라이브 경로로 다른 저장소에 써도 막는다', 'echo x > D:/Web/other/src/a.ts', '>', 'D:/Web/other/src/a.ts'],
      ['Git Bash 식 /d/ 경로도 막는다', 'echo x > /d/Web/repo/src/a.ts', '>', '/d/Web/repo/src/a.ts'],
      ['sed -i 로 저장소 파일을 고치면 막는다', "sed -i 's/a/b/' src/app.ts", 'sed -i', 'src/app.ts'],
    ],
    envReads: [
      ['Git Bash 식 /d/ 경로로 저장소 루트를 grep -r 로 훑어도 막는다', 'grep -rn KEY /d/Web/repo', 'grep -r', '/d/Web/repo'],
    ],
    allowed: [
      ['Windows 임시 폴더에 쓰면 통과시킨다', 'echo x > "C:/Users/dev/AppData/Local/Temp/claude/x.txt"'],
      ['Git Bash 의 /tmp 는 임시 폴더로 본다', 'echo x > /tmp/x.txt'],
      ['Git Bash 식 /c/ 임시 폴더 경로도 통과시킨다', 'echo x > /c/Users/dev/AppData/Local/Temp/x.txt'],
    ],
  },
  {
    title: 'PowerShell(Windows)',
    context: WINDOWS_POWERSHELL,
    fileWrites: [
      ['Set-Content -Path 로 쓰면 막는다', "Set-Content -Path src\\app.ts -Value 'x'", 'Set-Content', 'src\\app.ts'],
      ['Set-Content 위치 인자로 써도 막는다', "Set-Content src/app.ts 'x' -Encoding utf8", 'Set-Content', 'src/app.ts'],
      ['-replace 결과를 Set-Content 로 덮어써도 막는다', "(Get-Content src/a.ts) -replace 'a','b' | Set-Content src/a.ts", 'Set-Content', 'src/a.ts'],
      ['Out-File -FilePath 로 쓰면 막는다', "'x' | Out-File -FilePath docs\\a.md", 'Out-File', 'docs\\a.md'],
      ['Out-File 위치 인자로 써도 막는다', "'x' | Out-File docs\\a.md -Append", 'Out-File', 'docs\\a.md'],
      ['Add-Content -LiteralPath 도 막는다', "Add-Content -LiteralPath 'src/[id]/page.tsx' -Value x", 'Add-Content', 'src/[id]/page.tsx'],
      ['Tee-Object -FilePath 도 막는다', 'Get-ChildItem | Tee-Object -FilePath out.txt', 'Tee-Object', 'out.txt'],
      ['Clear-Content 도 막는다', 'Clear-Content src/a.ts', 'Clear-Content', 'src/a.ts'],
      ['New-Item -Value 로 내용을 쓰면 막는다', "New-Item -Path src/a.ts -ItemType File -Value 'x'", 'New-Item', 'src/a.ts'],
      ['[IO.File]::WriteAllText 도 막는다', "[IO.File]::WriteAllText('src/a.ts', 'x')", '[IO.File]::WriteAllText', 'src/a.ts'],
      ['[System.IO.File]::WriteAllLines 도 막는다', '[System.IO.File]::WriteAllLines("D:\\Web\\repo\\src\\a.ts", $lines)', '[System.IO.File]::WriteAllLines', 'D:\\Web\\repo\\src\\a.ts'],
      ['> 리다이렉트도 막는다', 'Write-Output x > src/a.ts', '>', 'src/a.ts'],
      ['*> 리다이렉트도 막는다', 'npm test *> out.log', '*>', 'out.log'],
      ['별칭 sc 로 써도 막는다', "sc src/a.ts 'x'", 'sc', 'src/a.ts'],
      ['별칭 ac 로 덧붙여도 막는다', 'ac src/a.ts x', 'ac', 'src/a.ts'],
      ['별칭 clc 로 비워도 막는다', 'clc src/a.ts', 'clc', 'src/a.ts'],
      ['$PWD 로 만든 저장소 경로도 막는다', "Set-Content \"$PWD\\src\\a.ts\" 'x'", 'Set-Content', 'D:\\Web\\repo\\src\\a.ts'],
      ['문자열 하나를 대입한 변수로 저장소 파일을 가리키면 막는다', "$F = 'src\\a.ts'; Set-Content $F 'x'", 'Set-Content', 'src\\a.ts'],
    ],
    envReads: [
      ['git show 로 이력의 .env 를 꺼내면 막는다', 'git show HEAD:.env.development.local', 'git', 'HEAD:.env.development.local'],
      [
        'Get-ChildItem -Recurse 결과를 Select-String 으로 훑으면 막는다',
        "Get-ChildItem -Recurse -File | Select-String -Pattern 'TOSS'",
        'Get-ChildItem -Recurse | Select-String',
        '.',
      ],
      ['별칭 gci -r | sls 도 막는다', 'gci -r | sls TOSS', 'Get-ChildItem -Recurse | Select-String', '.'],
    ],
    allowed: [
      ['읽기만 하면 통과시킨다', 'Get-Content src/a.ts | Select-String foo'],
      ['$env:TEMP 에 쓰면 통과시킨다', 'Set-Content -Path $env:TEMP\\x.txt -Value 1'],
      ['같은 명령에서 임시 폴더로 정한 변수로 쓰면 통과시킨다', "$S = 'C:\\Users\\dev\\AppData\\Local\\Temp\\s'; 'x' | Out-File \"$S\\a.txt\""],
      ['폴더 만들기(New-Item -ItemType Directory)는 통과시킨다', 'New-Item -ItemType Directory -Force src\\newdir'],
      ['$null 로 버리면 통과시킨다', 'git status 2>$null'],
      ['따옴표 안의 > 는 리다이렉트로 보지 않는다', 'Write-Output "a > b"'],
      ['2>&1 로 출력을 합치기만 하면 통과시킨다', 'npm test 2>&1 | Select-Object -First 5'],
      ['Out-String 은 파일 쓰기로 보지 않는다', 'Get-Content a.ts -Raw | Out-String'],
      ['Join-Path 로 만든 임시 경로에 쓰면 통과시킨다', "$p = Join-Path $env:TEMP 'x.txt'; 'x' | Out-File $p"],
      ['New-TemporaryFile 로 만든 파일에 쓰면 통과시킨다', '$f = New-TemporaryFile; Set-Content $f 1'],
      ['[IO.Path]::GetTempFileName() 으로 만든 파일에 쓰면 통과시킨다', '$p = [IO.Path]::GetTempFileName(); Set-Content -Path $p -Value 1'],
      ['[IO.Path]::Combine 으로 만든 경로에 쓰면 통과시킨다', "$p = [IO.Path]::Combine($env:TEMP, 'x.txt'); 'x' | Out-File $p"],
      ['= 를 붙여 쓴 대입도 우변 전체를 본다', "$p=Join-Path $env:TEMP 'x.txt'; Set-Content $p 1"],
      ['-Exclude 로 .env 를 빼면 통과시킨다', 'Get-ChildItem -Recurse -Exclude .env* | Select-String TOSS'],
      ['src 아래만 훑으면 통과시킨다', 'Get-ChildItem src -Recurse | Select-String TOSS'],
      ['-Filter 로 고른 파일만 훑으면 통과시킨다', 'Get-ChildItem -Recurse -Filter *.ts | Select-String TOSS'],
      ['$env: 변수는 .env 파일로 보지 않는다', 'Write-Output $env:NODE_ENV'],
    ],
  },
];

for (const suite of suites) {
  describe(`findBlockedShellCommand — ${suite.title}`, () => {
    describe('임시 폴더 밖 파일을 쓰는 명령', () => {
      for (const [name, command, via, target] of suite.fileWrites) {
        test(name, () => {
          assert.deepEqual(findBlockedShellCommand(command, suite.context), { reason: 'file-write', via, target });
        });
      }
    });
    describe('.env 값을 출력할 수 있는 명령', () => {
      for (const [name, command, via, target] of suite.envReads) {
        test(name, () => {
          assert.deepEqual(findBlockedShellCommand(command, suite.context), { reason: 'env-read', via, target });
        });
      }
    });
    describe('막지 않는 명령', () => {
      for (const [name, command] of suite.allowed) {
        test(name, () => {
          assert.equal(findBlockedShellCommand(command, suite.context), null);
        });
      }
    });
  });
}

describe('block-shell-file-write 실행 — 검사 중 오류가 났을 때', () => {
  const hookPath = fileURLToPath(new URL('./block-shell-file-write.mjs', import.meta.url));
  for (const [name, input] of [
    ['입력이 JSON 이 아니면 그 명령을 막는다', 'not json'],
    ['입력이 빈 값(null)이면 그 명령을 막는다', 'null'],
  ]) {
    test(name, () => {
      const result = spawnSync(process.execPath, [hookPath], { input, encoding: 'utf8' });
      assert.equal(result.status, 0);
      assert.equal(JSON.parse(result.stdout).hookSpecificOutput.permissionDecision, 'deny');
    });
  }
});
