// 셸 문법을 다 풀지 않고 흔한 표기만 본다. 값을 알 수 없는 대상(풀리지 않는 변수·명령 치환)은 막지 않는다 —
// 이 훅은 실수를 막는 장치라, 모르는 것까지 막으면 정상 명령이 계속 걸린다.
// 파일 쓰기 말고 .env 값을 출력하는 명령도 막는다 — 권한 규칙의 .env Read 거부는 git show <rev>:.env·grep -r 같은 꼴에 안 걸린다.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const LITERAL_DOLLAR = '\u0001';
const UNKNOWN = '\u0002';

const BASH_REDIRECT_OPERATORS = ['&>>', '&>', '>>', '>|', '>&', '<<<', '<<-', '<<', '<&', '<>', '>', '<'];
const BASH_WRITE_REDIRECTS = new Set(['>', '>>', '>|', '>&', '&>', '&>>']);
const BASH_READ_REDIRECTS = new Set(['<', '<>']);
const BASH_COMMAND_PREFIXES = new Set([
  'sudo', 'env', 'command', 'builtin', 'exec', 'nohup', 'time', 'nice', 'stdbuf', 'export', 'local', 'declare',
  'readonly', 'if', 'then', 'else', 'elif', 'while', 'until', 'do', '!', '{', '}',
]);
const XARGS_OPTIONS_WITH_VALUE = new Set(['-I', '-n', '-P', '-L', '-s', '-d', '-E', '-a']);
const FIND_EXEC_FLAGS = new Set(['-exec', '-execdir', '-ok', '-okdir']);
const GREP_COMMANDS = new Set(['grep', 'egrep', 'fgrep']);
const GREP_SHORT_OPTIONS_WITH_VALUE = 'ABCDdefm';
const GREP_LONG_OPTIONS_WITH_VALUE = new Set([
  '--regexp', '--file', '--max-count', '--after-context', '--before-context', '--context', '--directories', '--devices',
  '--include', '--exclude', '--exclude-dir', '--exclude-from', '--label', '--binary-files',
]);

const POWERSHELL_WRITERS = {
  'set-content': 'content',
  sc: 'content',
  'add-content': 'content',
  ac: 'content',
  'clear-content': 'content',
  clc: 'content',
  'out-file': 'content',
  'tee-object': 'tee',
  tee: 'tee',
  'new-item': 'item',
  ni: 'item',
};
const POWERSHELL_PATH_PARAMETERS = new Set(['path', 'literalpath', 'filepath', 'pspath', 'lp']);
const POWERSHELL_SWITCHES = new Set([
  'force', 'nonewline', 'append', 'noclobber', 'passthru', 'whatif', 'confirm', 'asbytestream', 'raw',
  'usetransaction', 'verbose', 'debug',
]);
const POWERSHELL_LOCATION_COMMANDS = new Set(['cd', 'chdir', 'sl', 'set-location', 'pushd', 'push-location']);
const POWERSHELL_LISTING_COMMANDS = new Set(['get-childitem', 'gci', 'ls', 'dir']);
const POWERSHELL_LISTING_PARAMETERS = new Set(['path', 'literalpath', 'lp', 'pspath', 'filter', 'include', 'exclude', 'depth']);
const POWERSHELL_SEARCH_COMMANDS = new Set(['select-string', 'sls']);
const DOTNET_FILE_WRITER =
  /^\[(?:system\.)?io\.(?:file\]::(?:writeall(?:text|lines|bytes)|appendall(?:text|lines)|appendtext|create(?:text)?|openwrite)|streamwriter\]::new)$/i;

export function findBlockedShellCommand(command, context) {
  return context.shell === 'powershell' ? findInPowerShell(command, context) : findInBash(command, context);
}

function findInBash(command, context) {
  const vars = new Map();
  let cwd = context.cwd;
  const expand = (template) => expandBash(template, vars, context);

  for (const segment of splitSegments(tokenizeBash(command))) {
    for (const redirect of segment.redirects) {
      if (redirect.target === null) continue;
      if (BASH_READ_REDIRECTS.has(redirect.op) && referencesEnvFile(redirect.target)) {
        return { reason: 'env-read', via: redirect.op, target: redirect.target };
      }
      if (!BASH_WRITE_REDIRECTS.has(redirect.op)) continue;
      if (redirect.op === '>&' && /^(\d+|-)$/.test(redirect.target)) continue;
      const found = checkTarget(redirect.target, `${redirect.fd ?? ''}${redirect.op}`, { context, cwd, expand });
      if (found) return found;
    }

    const start = skipBashCommandPrefixes(segment.words, vars, expand);
    const envWord = findEnvFileWord(segment.words, context);
    if (envWord !== undefined) {
      return { reason: 'env-read', via: commandName(segment.words[start] ?? segment.words[0]), target: envWord };
    }
    if (start >= segment.words.length) continue;
    const name = commandName(segment.words[start]);
    if (name === 'cd' || name === 'pushd') {
      const target = segment.words.slice(start + 1).find((word) => !isOption(word)) ?? '~';
      cwd = target === '-' ? null : resolveDirectory(expand(target), context, cwd);
      continue;
    }
    if (GREP_COMMANDS.has(name)) {
      const dir = exposedEnvDirectory(grepSearch(segment.words.slice(start + 1)), { context, cwd, expand });
      if (dir !== undefined) return { reason: 'env-read', via: 'grep -r', target: dir };
    }

    for (const invocation of bashInvocations(segment.words, start)) {
      const found = checkBashInvocation(invocation, { context, cwd, expand });
      if (found) return found;
    }
  }
  return null;
}

function findInPowerShell(command, context) {
  const vars = new Map([['pwd', context.cwd]]);
  let cwd = context.cwd;
  let listing = null;
  const expand = (template) => expandPowerShell(template, vars, context);

  for (const segment of splitSegments(tokenizePowerShell(command))) {
    for (const redirect of segment.redirects) {
      if (redirect.target === null) continue;
      const found = checkTarget(redirect.target, `${redirect.fd ?? ''}${redirect.op}`, { context, cwd, expand });
      if (found) return found;
    }
    if (segment.dotnetWriter && segment.words.length > 0) {
      const found = checkTarget(segment.words[0], segment.dotnetWriter, { context, cwd, expand });
      if (found) return found;
    }

    const [first, ...rest] = segment.words;
    if (first === undefined) continue;
    const envWord = findEnvFileWord(segment.words, context);
    if (envWord !== undefined) return { reason: 'env-read', via: commandName(first), target: envWord };
    const assignment = /^\$(env:)?([A-Za-z_][A-Za-z0-9_]*)(?:=(.*))?$/is.exec(first);
    if (assignment && (assignment[3] !== undefined || rest[0] === '=')) {
      const key = `${assignment[1] ? 'env:' : ''}${assignment[2].toLowerCase()}`;
      const value = powerShellAssignedValue(assignment[3] === undefined ? rest.slice(1) : [assignment[3], ...rest]);
      vars.set(key, value === null ? null : expand(value));
      continue;
    }

    const name = first.toLowerCase();
    if (POWERSHELL_LOCATION_COMMANDS.has(name)) {
      const { pathValue, positional } = parsePowerShellArguments(rest);
      cwd = resolveDirectory(expand(pathValue ?? positional[0] ?? '~'), context, cwd);
      vars.set('pwd', cwd);
      continue;
    }
    if (POWERSHELL_LISTING_COMMANDS.has(name)) listing = powerShellListing(rest);
    if (POWERSHELL_SEARCH_COMMANDS.has(name) && listing !== null) {
      const dir = exposedEnvDirectory(listing, { context, cwd, expand });
      if (dir !== undefined) return { reason: 'env-read', via: 'Get-ChildItem -Recurse | Select-String', target: dir };
    }
    const kind = POWERSHELL_WRITERS[name];
    if (!kind) continue;
    const target = powerShellWriterTarget(kind, rest);
    if (target === null) continue;
    const found = checkTarget(target, first, { context, cwd, expand });
    if (found) return found;
  }
  return null;
}

function checkTarget(template, via, scope) {
  const { verdict, expanded } = judgeTarget(template, scope);
  return verdict === 'blocked' ? { reason: 'file-write', via, target: expanded } : null;
}

function judgeTarget(template, { context, cwd, expand }) {
  if (isNullDevice(template, context)) return { verdict: 'writable' };
  const expanded = expand(template);
  if (expanded === null) return { verdict: 'unknown' };
  const resolved = resolvePath(expanded, context, cwd);
  if (resolved === null) return { verdict: 'unknown' };
  return { verdict: isWritable(resolved, context) ? 'writable' : 'blocked', expanded };
}

function checkBashInvocation({ name, args, filesFromInput }, scope) {
  if (name === 'tee') {
    for (const file of args.filter((arg) => !isOption(arg))) {
      const found = checkTarget(file, 'tee', scope);
      if (found) return found;
    }
    return null;
  }

  const parseTargets = { sed: sedTargets, gsed: sedTargets, perl: perlTargets, awk: awkTargets, gawk: awkTargets }[name];
  const files = parseTargets?.(args);
  if (!files) return null;
  const via = `${name} -i`;
  // 대상을 모르는 제자리 편집(xargs·find -exec·반복문 변수)은 작업 폴더의 파일을 고치는 것으로 본다
  let targetsUnknown = filesFromInput || files.length === 0;
  for (const file of files) {
    const { verdict, expanded } = file === '{}' ? { verdict: 'unknown' } : judgeTarget(file, scope);
    if (verdict === 'blocked') return { reason: 'file-write', via, target: expanded };
    if (verdict === 'unknown') targetsUnknown = true;
  }
  if (targetsUnknown && scope.cwd !== null && !isWritable(scope.cwd, scope.context)) {
    return { reason: 'file-write', via, target: '.' };
  }
  return null;
}

function bashInvocations(words, start) {
  const invocations = [{ name: commandName(words[start]), args: words.slice(start + 1), filesFromInput: false }];
  if (invocations[0].name === 'xargs') {
    let k = start + 1;
    while (k < words.length && isOption(words[k])) k += XARGS_OPTIONS_WITH_VALUE.has(words[k]) ? 2 : 1;
    if (k < words.length) invocations.push({ name: commandName(words[k]), args: words.slice(k + 1), filesFromInput: true });
  }
  words.forEach((word, k) => {
    if (!FIND_EXEC_FLAGS.has(word) || k + 1 >= words.length) return;
    const end = words.findIndex((other, j) => j > k + 1 && (other === ';' || other === '+'));
    const args = words.slice(k + 2, end === -1 ? undefined : end);
    invocations.push({ name: commandName(words[k + 1]), args, filesFromInput: true });
  });
  return invocations;
}

function skipBashCommandPrefixes(words, vars, expand) {
  let k = 0;
  let afterPrefix = false;
  while (k < words.length) {
    const word = words[k];
    const assignment = /^([A-Za-z_][A-Za-z0-9_]*)=(.*)$/s.exec(word);
    if (assignment) {
      vars.set(assignment[1], expand(assignment[2]));
    } else if (BASH_COMMAND_PREFIXES.has(word)) {
      afterPrefix = true;
    } else if (!(afterPrefix && isOption(word))) {
      break;
    }
    k++;
  }
  return k;
}

function sedTargets(args) {
  let inPlace = false;
  let scriptGiven = false;
  const operands = [];
  for (let k = 0; k < args.length; k++) {
    const arg = args[k];
    if (arg === '--') {
      operands.push(...args.slice(k + 1));
      break;
    }
    if (arg.startsWith('--')) {
      if (arg === '--in-place' || arg.startsWith('--in-place=')) {
        inPlace = true;
      } else if (arg === '--expression' || arg === '--file') {
        scriptGiven = true;
        k++;
      } else if (arg.startsWith('--expression=') || arg.startsWith('--file=')) {
        scriptGiven = true;
      }
      continue;
    }
    if (!isOption(arg)) {
      operands.push(arg);
      continue;
    }
    for (let c = 1; c < arg.length; c++) {
      const isLast = c === arg.length - 1;
      if (arg[c] === 'i') {
        inPlace = true;
        // macOS(BSD) sed 는 -i 다음 인자를 백업 확장자로 받는다: sed -i '' 's/a/b/' file
        if (isLast && args[k + 1] === '') k++;
        break;
      }
      if (arg[c] === 'e' || arg[c] === 'f') {
        scriptGiven = true;
        if (isLast) k++;
        break;
      }
      if (arg[c] === 'l') {
        if (isLast) k++;
        break;
      }
    }
  }
  if (!inPlace) return null;
  return scriptGiven ? operands : operands.slice(1);
}

function perlTargets(args) {
  let inPlace = false;
  let codeGiven = false;
  const operands = [];
  for (let k = 0; k < args.length; k++) {
    const arg = args[k];
    if (arg === '--') {
      operands.push(...args.slice(k + 1));
      break;
    }
    if (!isOption(arg) || operands.length > 0) {
      operands.push(arg);
      continue;
    }
    for (let c = 1; c < arg.length; c++) {
      const flag = arg[c];
      if (flag === 'e' || flag === 'E') {
        codeGiven = true;
        if (c === arg.length - 1) k++;
        break;
      }
      if (flag === 'i') {
        inPlace = true;
        break;
      }
      if ('MmIFxdD'.includes(flag)) break;
      if ('l0C'.includes(flag)) while (/\d/.test(arg[c + 1] ?? '')) c++;
    }
  }
  if (!inPlace) return null;
  return codeGiven ? operands : operands.slice(1);
}

function awkTargets(args) {
  let inPlace = false;
  let programGiven = false;
  const operands = [];
  for (let k = 0; k < args.length; k++) {
    const arg = args[k];
    if (arg === '--') {
      operands.push(...args.slice(k + 1));
      break;
    }
    if (arg === '-i' || arg === '--include') {
      inPlace ||= /^inplace(\.awk)?$/.test(args[k + 1] ?? '');
      k++;
    } else if (arg === '-iinplace' || arg === '--include=inplace') {
      inPlace = true;
    } else if (arg === '-f' || arg === '--file') {
      programGiven = true;
      k++;
    } else if (arg === '-v' || arg === '-F' || arg === '--assign' || arg === '--field-separator') {
      k++;
    } else if (!isOption(arg) || operands.length > 0) {
      operands.push(arg);
    }
  }
  if (!inPlace) return null;
  const files = programGiven ? operands : operands.slice(1);
  return files.filter((file) => !/^[A-Za-z_][A-Za-z0-9_]*=/.test(file));
}

// 우변이 문자열·변수 하나일 때만 값으로 본다. Join-Path·New-TemporaryFile·[IO.Path]::… 처럼 명령을 부르면 결과를 모른다
function powerShellAssignedValue(words) {
  if (words.length !== 1) return null;
  const [word] = words;
  return /^[A-Za-z]+-[A-Za-z]+$/.test(word) || /^\[.+\]::/.test(word) ? null : word;
}

function powerShellWriterTarget(kind, args) {
  const { pathValue, name, hasValue, toVariable, positional } = parsePowerShellArguments(args);
  if (kind === 'tee' && toVariable) return null;
  if (kind === 'item' && !hasValue) return null;
  const base = pathValue ?? positional[0] ?? null;
  if (base === null) return null;
  return name ? `${base}\\${name}` : base;
}

function parsePowerShellArguments(args) {
  const parsed = { pathValue: null, name: null, hasValue: false, toVariable: false, positional: [] };
  for (let k = 0; k < args.length; k++) {
    const parameter = /^-([A-Za-z]+)(?::(.*))?$/s.exec(args[k]);
    if (!parameter) {
      parsed.positional.push(args[k]);
      continue;
    }
    const key = parameter[1].toLowerCase();
    let value = parameter[2];
    if (value === undefined && !POWERSHELL_SWITCHES.has(key)) value = args[++k];
    if (POWERSHELL_PATH_PARAMETERS.has(key)) parsed.pathValue = value ?? null;
    else if (key === 'name') parsed.name = value ?? null;
    else if (key === 'value') parsed.hasValue = true;
    else if (key === 'variable') parsed.toVariable = true;
  }
  return parsed;
}

function findEnvFileWord(words, context) {
  // bash 는 따옴표 없는 --exclude .env* 를 펼쳐 남은 이름을 읽을 파일로 넘긴다 — 떨어진 제외 값은 PowerShell 에서만 건너뛴다
  return words.find(
    (word, k) => referencesEnvFile(word) && !(context.shell === 'powershell' && /^-exclude$/i.test(words[k - 1] ?? '')),
  );
}

// HEAD:.env·--env-file=.env 처럼 : 나 = 뒤에 붙은 이름도 본다. --exclude=.env* 는 빼는 쪽이라 읽기가 아니다
function referencesEnvFile(word) {
  if (/^--?exclude(?:-dir)?[=:]/i.test(word)) return false;
  const value = word.replaceAll(LITERAL_DOLLAR, '$');
  const candidates = [value, value.slice(value.lastIndexOf(':') + 1), value.slice(value.indexOf('=') + 1)];
  return candidates.some((candidate) => isEnvFileName(candidate.split(/[\\/]/).pop()));
}

function isEnvFileName(name) {
  return /^\.env(?:[.*].*)?$/.test(name) && name !== '.env.example';
}

function grepSearch(args) {
  const search = { recursive: false, includes: [], excludes: [], dirs: [] };
  let patternGiven = false;
  const operands = [];
  for (let k = 0; k < args.length; k++) {
    const arg = args[k];
    if (arg === '--') {
      operands.push(...args.slice(k + 1));
      break;
    }
    if (arg.startsWith('--')) {
      const [, option, attached] = /^(--[^=]*)(?:=(.*))?$/s.exec(arg);
      const value = attached ?? (GREP_LONG_OPTIONS_WITH_VALUE.has(option) ? (args[++k] ?? '') : '');
      if (option === '--recursive' || option === '--dereference-recursive') search.recursive = true;
      if (option === '--directories' && value === 'recurse') search.recursive = true;
      if (option === '--regexp' || option === '--file') patternGiven = true;
      if (option === '--include') search.includes.push(value);
      if (option === '--exclude') search.excludes.push(value);
      continue;
    }
    if (!isOption(arg)) {
      operands.push(arg);
      continue;
    }
    for (let c = 1; c < arg.length; c++) {
      if (arg[c] === 'r' || arg[c] === 'R') search.recursive = true;
      if (!GREP_SHORT_OPTIONS_WITH_VALUE.includes(arg[c])) continue;
      const value = c < arg.length - 1 ? arg.slice(c + 1) : (args[++k] ?? '');
      if (arg[c] === 'e' || arg[c] === 'f') patternGiven = true;
      if (arg[c] === 'd' && value === 'recurse') search.recursive = true;
      break;
    }
  }
  const files = patternGiven ? operands : operands.slice(1);
  search.dirs = files.length > 0 ? files : ['.'];
  return search;
}

function powerShellListing(args) {
  const listing = { recursive: false, includes: [], excludes: [], dirs: [] };
  for (let k = 0; k < args.length; k++) {
    const parameter = /^-([A-Za-z]+)(?::(.*))?$/s.exec(args[k]);
    if (!parameter) {
      listing.dirs.push(args[k]);
      continue;
    }
    const key = parameter[1].toLowerCase();
    if ('recurse'.startsWith(key)) {
      listing.recursive = true;
      continue;
    }
    if (!POWERSHELL_LISTING_PARAMETERS.has(key)) continue;
    const value = parameter[2] ?? args[++k] ?? '';
    if (key === 'depth') listing.recursive = true;
    else if (key === 'filter' || key === 'include') listing.includes.push(value);
    else if (key === 'exclude') listing.excludes.push(value);
    else listing.dirs.push(value);
  }
  if (listing.dirs.length === 0) listing.dirs.push('.');
  return listing;
}

function exposedEnvDirectory(search, { context, cwd, expand }) {
  if (!search.recursive) return undefined;
  const searched = (name) =>
    isEnvFileName(name) &&
    (search.includes.length === 0 || search.includes.some((glob) => globMatches(glob, name))) &&
    !search.excludes.some((glob) => globMatches(glob, name));
  return search.dirs.find((dir) => {
    const expanded = expand(dir);
    const resolved = expanded === null ? null : resolvePath(expanded, context, cwd);
    return resolved !== null && context.readDir(resolved).some(searched);
  });
}

function globMatches(glob, name) {
  const source = glob.replace(/[.+^${}()|[\]\\]/g, '\\$&').replaceAll('*', '.*').replaceAll('?', '.');
  return new RegExp(`^${source}$`).test(name);
}

function tokenizeBash(src) {
  const tokens = [];
  const heredocs = [];
  let word = null;
  let heredocDelimiterPending = null;
  let inTestExpression = false;
  let i = 0;

  const append = (text) => {
    word = (word ?? '') + text;
  };
  const endWord = () => {
    if (word === null) return;
    if (heredocDelimiterPending) {
      heredocs.push({ delimiter: word.replaceAll(LITERAL_DOLLAR, '$'), stripTabs: heredocDelimiterPending.stripTabs });
      heredocDelimiterPending = null;
    } else {
      tokens.push({ type: 'word', value: word });
      if (word === '[[') inTestExpression = true;
      if (word === ']]') inTestExpression = false;
    }
    word = null;
  };
  const separator = () => {
    endWord();
    inTestExpression = false;
    tokens.push({ type: 'sep' });
  };

  while (i < src.length) {
    const c = src[i];
    const next = src[i + 1];
    if (c === '\\') {
      if (next === '\n') {
        i += 2;
        continue;
      }
      append(next === '$' ? LITERAL_DOLLAR : (next ?? ''));
      i += 2;
    } else if (c === "'") {
      const end = indexOrEnd(src, "'", i + 1);
      append(src.slice(i + 1, end).replaceAll('$', LITERAL_DOLLAR));
      i = end + 1;
    } else if (c === '$' && next === "'") {
      let j = i + 2;
      let body = '';
      while (j < src.length && src[j] !== "'") {
        body += src[j] === '\\' ? (src[++j] ?? '') : src[j];
        j++;
      }
      append(body.replaceAll('$', LITERAL_DOLLAR));
      i = j + 1;
    } else if (c === '"') {
      const { text, end } = readBashDoubleQuoted(src, i + 1);
      append(text);
      i = end + 1;
    } else if (c === '$' && src.startsWith('$((', i)) {
      i = skipArithmetic(src, i + 3);
      append(UNKNOWN);
    } else if (c === '$' && next === '{') {
      const end = indexOrEnd(src, '}', i + 2);
      append(src.slice(i, end + 1));
      i = end + 1;
    } else if ((c === '$' && next === '(') || c === '`') {
      append(UNKNOWN);
      separator();
      i += c === '`' ? 1 : 2;
    } else if (c === '(' && next === '(' && word === null) {
      i = skipArithmetic(src, i + 2);
    } else if ((c === '<' || c === '>') && next === '(') {
      separator();
      i += 2;
    } else if (c === '#' && word === null) {
      i = indexOrEnd(src, '\n', i);
    } else if (c === ' ' || c === '\t' || c === '\r') {
      endWord();
      i++;
    } else if (c === '\n') {
      separator();
      i = skipHeredocBodies(src, i + 1, heredocs);
    } else if (inTestExpression && (c === '>' || c === '<')) {
      endWord();
      tokens.push({ type: 'word', value: c });
      i++;
    } else if (c === '>' || c === '<' || (c === '&' && next === '>')) {
      const fd = word !== null && /^\d+$/.test(word) ? word : null;
      if (fd === null) endWord();
      else word = null;
      const op = BASH_REDIRECT_OPERATORS.find((candidate) => src.startsWith(candidate, i));
      i += op.length;
      if (op === '<<' || op === '<<-') heredocDelimiterPending = { stripTabs: op === '<<-' };
      else tokens.push({ type: 'redirect', op, fd });
    } else if (';|&()'.includes(c)) {
      separator();
      i += (c === next && ';|&'.includes(c)) || (c === '|' && next === '&') ? 2 : 1;
    } else {
      append(c);
      i++;
    }
  }
  endWord();
  return tokens;
}

function readBashDoubleQuoted(src, start) {
  let text = '';
  let j = start;
  while (j < src.length && src[j] !== '"') {
    const c = src[j];
    if (c === '\\' && '"\\$`\n'.includes(src[j + 1])) {
      text += { $: LITERAL_DOLLAR, '\n': '' }[src[j + 1]] ?? src[j + 1];
      j += 2;
    } else if (c === '$' && src[j + 1] === '(') {
      j = skipCommandSubstitution(src, j + 2);
      text += UNKNOWN;
    } else if (c === '`') {
      j = indexOrEnd(src, '`', j + 1) + 1;
      text += UNKNOWN;
    } else {
      text += c;
      j++;
    }
  }
  return { text, end: j };
}

function skipCommandSubstitution(src, start) {
  let depth = 1;
  let j = start;
  while (j < src.length) {
    const c = src[j];
    if (c === '\\') {
      j += 2;
    } else if (c === "'") {
      j = indexOrEnd(src, "'", j + 1) + 1;
    } else if (c === '"') {
      j = readBashDoubleQuoted(src, j + 1).end + 1;
    } else if (src.startsWith('<<', j) && src[j + 2] !== '<') {
      const delimiter = /^<<-?\s*(['"]?)([A-Za-z_][A-Za-z0-9_]*)\1/.exec(src.slice(j));
      if (!delimiter) {
        j += 2;
        continue;
      }
      j = skipHeredocBodies(src, indexOrEnd(src, '\n', j) + 1, [{ delimiter: delimiter[2], stripTabs: true }]);
    } else if (c === '(') {
      depth++;
      j++;
    } else if (c === ')') {
      depth--;
      j++;
      if (depth === 0) return j;
    } else {
      j++;
    }
  }
  return j;
}

function skipArithmetic(src, start) {
  let depth = 2;
  let j = start;
  while (j < src.length && depth > 0) {
    if (src[j] === '(') depth++;
    if (src[j] === ')') depth--;
    j++;
  }
  return j;
}

function skipHeredocBodies(src, start, heredocs) {
  let i = start;
  for (const { delimiter, stripTabs } of heredocs) {
    while (i < src.length) {
      const end = indexOrEnd(src, '\n', i);
      const line = src.slice(i, end).replace(/\r$/, '');
      i = end + 1;
      if ((stripTabs ? line.replace(/^\t+/, '') : line) === delimiter) break;
    }
  }
  heredocs.length = 0;
  return i;
}

function tokenizePowerShell(src) {
  const tokens = [];
  let word = null;
  let i = 0;

  const append = (text) => {
    word = (word ?? '') + text;
  };
  const endWord = () => {
    if (word === null) return;
    tokens.push({ type: 'word', value: word });
    word = null;
  };
  const separator = () => {
    endWord();
    tokens.push({ type: 'sep' });
  };

  while (i < src.length) {
    const c = src[i];
    const next = src[i + 1];
    if (c === '`') {
      const continuation = next === '\n' ? 2 : next === '\r' && src[i + 2] === '\n' ? 3 : 0;
      if (!continuation) append(next === '$' ? LITERAL_DOLLAR : (next ?? ''));
      i += continuation || 2;
    } else if (c === '@' && (next === "'" || next === '"') && /^\r?\n/.test(src.slice(i + 2, i + 4))) {
      const bodyStart = src.indexOf('\n', i) + 1;
      const close = src.indexOf(`\n${next}@`, bodyStart - 1);
      const body = src.slice(bodyStart, close === -1 ? src.length : close).replace(/\r$/, '');
      append(next === "'" ? body.replaceAll('$', LITERAL_DOLLAR) : body);
      i = close === -1 ? src.length : close + 3;
    } else if (c === "'") {
      let j = i + 1;
      let body = '';
      while (j < src.length && !(src[j] === "'" && src[j + 1] !== "'")) {
        body += src[j];
        j += src[j] === "'" ? 2 : 1;
      }
      append(body.replaceAll('$', LITERAL_DOLLAR));
      i = j + 1;
    } else if (c === '"') {
      let j = i + 1;
      let body = '';
      while (j < src.length && !(src[j] === '"' && src[j + 1] !== '"')) {
        if (src[j] === '`') {
          body += src[j + 1] === '$' ? LITERAL_DOLLAR : (src[j + 1] ?? '');
          j += 2;
        } else if (src[j] === '$' && src[j + 1] === '(') {
          j = skipParentheses(src, j + 2);
          body += UNKNOWN;
        } else {
          body += src[j];
          j += src[j] === '"' ? 2 : 1;
        }
      }
      append(body);
      i = j + 1;
    } else if (c === '<' && next === '#') {
      i = indexOrEnd(src, '#>', i + 2) + 2;
    } else if (c === '#' && word === null) {
      i = indexOrEnd(src, '\n', i);
    } else if (c === ' ' || c === '\t' || c === '\r' || c === ',') {
      endWord();
      i++;
    } else if (c === '\n' || c === ';') {
      separator();
      i++;
    } else if (c === '|' || (c === '&' && next === '&')) {
      separator();
      i += next === c ? 2 : 1;
    } else if (c === '&') {
      endWord();
      i++;
    } else if (c === '$' && next === '(') {
      append(UNKNOWN);
      separator();
      i += 2;
    } else if (c === '@' && next === '(') {
      separator();
      i += 2;
    } else if (c === '(' && word !== null && DOTNET_FILE_WRITER.test(word)) {
      const method = word;
      separator();
      tokens.push({ type: 'dotnet-writer', method });
      i++;
    } else if ('(){}'.includes(c)) {
      separator();
      i++;
    } else if (c === '>') {
      const fd = word !== null && /^[\d*]$/.test(word) ? word : null;
      if (fd === null) endWord();
      else word = null;
      const op = next === '>' ? '>>' : '>';
      i += op.length;
      if (src[i] === '&' && /\d/.test(src[i + 1] ?? '')) i += 2;
      else tokens.push({ type: 'redirect', op, fd });
    } else {
      append(c);
      i++;
    }
  }
  endWord();
  return tokens;
}

function skipParentheses(src, start) {
  let depth = 1;
  let j = start;
  while (j < src.length && depth > 0) {
    if (src[j] === '(') depth++;
    if (src[j] === ')') depth--;
    j++;
  }
  return j;
}

function splitSegments(tokens) {
  const segments = [];
  let current = { words: [], redirects: [], dotnetWriter: null };
  const flush = () => {
    if (current.words.length > 0 || current.redirects.length > 0) segments.push(current);
    current = { words: [], redirects: [], dotnetWriter: null };
  };
  for (let k = 0; k < tokens.length; k++) {
    const token = tokens[k];
    if (token.type === 'sep') {
      flush();
    } else if (token.type === 'dotnet-writer') {
      current.dotnetWriter = token.method;
    } else if (token.type === 'redirect') {
      const target = tokens[k + 1]?.type === 'word' ? tokens[++k].value : null;
      current.redirects.push({ op: token.op, fd: token.fd, target });
    } else {
      current.words.push(token.value);
    }
  }
  flush();
  return segments;
}

function expandBash(template, vars, context) {
  return expandVariables(template, /\$\{([A-Za-z_][A-Za-z0-9_]*)\}|\$([A-Za-z_][A-Za-z0-9_]*)/g, (match) => {
    const name = match[1] ?? match[2];
    if (vars.has(name)) return vars.get(name);
    return context.env[name] ?? (name === 'HOME' ? context.home : undefined);
  });
}

function expandPowerShell(template, vars, context) {
  const pattern = /\$\{([^}]+)\}|\$env:([A-Za-z_][A-Za-z0-9_]*)|\$([A-Za-z_][A-Za-z0-9_]*)/gi;
  return expandVariables(template, pattern, (match) => {
    const name = (match[1] ?? (match[2] ? `env:${match[2]}` : match[3])).toLowerCase();
    if (vars.has(name)) return vars.get(name);
    if (name.startsWith('env:')) return lookupIgnoringCase(context.env, name.slice(4));
    return name === 'home' ? context.home : undefined;
  });
}

function expandVariables(template, pattern, lookup) {
  if (template.includes(UNKNOWN)) return null;
  let unresolved = false;
  const expanded = template.replace(pattern, (...match) => {
    const value = lookup(match);
    if (value === undefined || value === null) unresolved = true;
    return value ?? '';
  });
  if (unresolved || expanded.includes('$')) return null;
  return expanded.replaceAll(LITERAL_DOLLAR, '$');
}

function lookupIgnoringCase(env, name) {
  const key = Object.keys(env).find((candidate) => candidate.toLowerCase() === name.toLowerCase());
  return key === undefined ? undefined : env[key];
}

function isNullDevice(template, context) {
  const value = template.toLowerCase();
  if (context.shell === 'powershell') return value === '$null' || value === 'nul';
  return value.startsWith('/dev/') || (context.platform === 'win32' && value === 'nul');
}

function resolveDirectory(expanded, context, cwd) {
  return expanded === null ? null : resolvePath(expanded, context, cwd);
}

function resolvePath(expanded, context, cwd) {
  const paths = pathsFor(context);
  let target = expanded;
  if (target === '~' || target.startsWith('~/') || target.startsWith('~\\')) target = context.home + target.slice(1);
  if (context.shell === 'bash') {
    // /tmp 는 임시 폴더로 본다 — Git Bash 의 /tmp 를 path.win32 로 풀면 드라이브 루트의 tmp 가 된다
    const tmp = /^\/(?:private\/)?tmp(?=\/|$)(.*)$/s.exec(target);
    if (tmp) return paths.join(context.writableDirs[0] ?? '/tmp', tmp[1]);
    const msysDrive = context.platform === 'win32' ? /^\/([A-Za-z])(?=\/|$)(.*)$/s.exec(target) : null;
    if (msysDrive) target = `${msysDrive[1]}:/${msysDrive[2]}`;
  }
  if (!paths.isAbsolute(target) && cwd === null) return null;
  return paths.resolve(cwd ?? '', target);
}

function isWritable(resolved, context) {
  const paths = pathsFor(context);
  const normalize = (value) => {
    const absolute = paths.resolve(value);
    if (context.platform === 'win32') return absolute.toLowerCase();
    // macOS 의 /var 는 /private/var 의 링크다 — realpath 로 풀린 TMPDIR 도 같은 폴더로 본다
    return context.platform === 'darwin' ? absolute.replace(/^\/private(?=\/var\/)/, '') : absolute;
  };
  const target = normalize(resolved);
  return context.writableDirs.some((dir) => {
    const base = normalize(dir);
    return target === base || target.startsWith(base.endsWith(paths.sep) ? base : base + paths.sep);
  });
}

function pathsFor(context) {
  return context.platform === 'win32' ? path.win32 : path.posix;
}

function commandName(word) {
  const base = word.replaceAll(LITERAL_DOLLAR, '$').split(/[\\/]/).pop() ?? '';
  return base.toLowerCase().replace(/\.exe$/, '');
}

function isOption(arg) {
  return arg.length > 1 && arg.startsWith('-');
}

function indexOrEnd(src, search, from) {
  const index = src.indexOf(search, from);
  return index === -1 ? src.length : index;
}

async function main() {
  let raw = '';
  for await (const chunk of process.stdin) raw += chunk;
  let found;
  // Claude Code 는 종료 코드 2 가 아닌 실패를 "막지 않음"으로 처리한다 — 검사기가 죽으면 명령이 검사 없이 돈다
  try {
    const input = JSON.parse(raw);
    found = findBlockedShellCommand(input.tool_input?.command ?? '', {
      shell: input.tool_name === 'PowerShell' ? 'powershell' : 'bash',
      platform: process.platform,
      cwd: input.cwd ?? process.cwd(),
      home: os.homedir(),
      env: process.env,
      writableDirs: [os.tmpdir(), input.scratchpad_dir, process.env.TMPDIR, process.env.TEMP, process.env.TMP].filter(Boolean),
      readDir: (dir) => (fs.statSync(dir, { throwIfNoEntry: false })?.isDirectory() ? fs.readdirSync(dir) : []),
    });
  } catch (error) {
    deny(
      `명령 검사기가 이 명령을 검사하다 멈춰서 막았다(${error}). 검사기(.claude/hooks/block-shell-file-write.mjs)를 고치거나 사람에게 알린다.`,
    );
    return;
  }
  if (!found) return;
  deny(
    found.reason === 'env-read'
      ? `.env 값을 출력할 수 있는 셸 명령은 막혀 있다(${found.via} → ${found.target}). 저장소 검색은 Grep 도구로 하고, git 이력은 -- . ':!.env*' 로 .env 를 뺀다(AGENTS.md '안전' 절).`
      : `셸로 파일을 쓰는 명령은 막혀 있다(${found.via} → ${found.target}). 소스·문서는 편집 도구(Edit/Write)로 고치고, 임시 출력은 scratchpad 나 OS 임시 폴더에 쓴다(AGENTS.md '안전' 절).`,
  );
}

function deny(reason) {
  process.stdout.write(
    JSON.stringify({
      hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'deny', permissionDecisionReason: reason },
    }),
  );
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main();
