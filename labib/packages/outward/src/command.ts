/**
 * Shell commands that act outward: an agent can send an email or post with curl, an SMTP client, gh and the like
 * as easily as through a connected app. The core can only hold a command the agent asks about before running it (an
 * ACP permission request): it never sees a command run without asking until it has run. So this file does two things.
 *
 * 1. `commandOutward` reads a command the agent asks about and says whether it sends, posts, pays or deletes, and how
 *    a person reads it (`curl · send request (api.example.com)`). The core then holds it (ChatService's permissions).
 * 2. `CLAUDE_ASK_RULES` and `OPENCODE_BASH_RULES` make the agents ask about those commands in every mode. Claude Code
 *    gets them as permission `ask` rules in the settings the core hands its adapter (the programmatic tier, above any
 *    settings file a bot can write, and an ask rule asks even in Bypass permissions). OpenCode gets them in the inline
 *    config the core gives it (`OPENCODE_CONFIG_CONTENT`, which comes after its own and the project's files).
 *
 * What this can't do, said plainly: it reads command text. A bot that writes a script and runs it (`python send.py`),
 * hides the program behind a variable, or runs on an agent that never asks (Codex, Cursor, Grok, Copilot or Gemini on
 * Full access) gets past it. Those commands run without the countdown; this catches the plain ways, which is what a
 * bot doing what it was asked uses.
 */
import { actionLabel, type OutwardAction } from './action';
import type { OutwardKind, OutwardSpec } from './index';

export interface CommandOutward { kind: OutwardKind; action: OutwardAction }

const WRITE_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

/**
 * The command's simple commands, each as its words: split at `;`, `&&`, `||`, `|`, `&`, new lines, parentheses and
 * backticks outside quotes (so `$(curl -d …)` and `a && curl -d …` are each read), with quotes taken off.
 */
export function simpleCommands(command: string): string[][] {
  const out: string[][] = [];
  let cur: string[] = [];
  let word = '';
  let inWord = false;
  const endWord = () => { if (inWord) cur.push(word); word = ''; inWord = false; };
  const endCommand = () => { endWord(); if (cur.length) out.push(cur); cur = []; };
  for (let i = 0; i < command.length; i++) {
    const c = command[i]!;
    if (c === "'") {
      const j = command.indexOf("'", i + 1);
      word += command.slice(i + 1, j < 0 ? undefined : j); inWord = true;
      i = j < 0 ? command.length : j;
    } else if (c === '"') {
      let j = i + 1;
      for (; j < command.length && command[j] !== '"'; j++) {
        if (command[j] === '\\' && j + 1 < command.length) j++;
        word += command[j];
      }
      inWord = true;
      i = j;
    } else if (c === '\\' && i + 1 < command.length) {
      if (command[i + 1] !== '\n') { word += command[i + 1]; inWord = true; }
      i++;
    } else if (';&|\n()`'.includes(c)) {
      endCommand();
    } else if (/\s/.test(c)) {
      endWord();
    } else {
      word += c; inWord = true;
    }
  }
  endCommand();
  return out;
}

// words that run the command after them (`sudo curl …`, `timeout 30 curl …`), with how many words of their own follow
const WRAPPERS: Record<string, number> = { sudo: 0, env: 0, nohup: 0, time: 0, command: 0, exec: 0, nice: 0, doas: 0, timeout: 1, stdbuf: 0, xargs: 0 };

/** The program and its words after any `VAR=x`, `sudo`, `env`, `timeout 30`… (their own flags skipped). */
function program(words: readonly string[]): { name: string; args: string[] } | null {
  let i = 0;
  for (;;) {
    while (i < words.length && /^[A-Za-z_][A-Za-z0-9_]*=/.test(words[i]!)) i++;
    const w = words[i];
    if (w === undefined) return null;
    const base = w.replace(/^.*\//, '');
    if (!(base in WRAPPERS)) return { name: base, args: words.slice(i + 1) };
    i++;
    while (i < words.length && words[i]!.startsWith('-')) i++;
    i += WRAPPERS[base]!;
  }
}

const hostOf = (args: readonly string[]): string | undefined => {
  for (const a of args) {
    const m = /^(?:https?|smtps?):\/\/(?:[^@/]*@)?([^/:?#\s]+)/i.exec(a);
    if (m) return m[1]!.toLowerCase();
  }
  return undefined;
};

const firstAddress = (args: readonly string[]): string | undefined => args.find((a) => /^[^@\s-][^@\s]*@[^@\s]+\.[^@\s]+$/.test(a));

function act(kind: OutwardKind, app: string, verb: string, object?: string, to?: string): CommandOutward {
  return { kind, action: { app, verb, ...(object ? { object } : {}), ...(to ? { to } : {}) } };
}

function curl(args: readonly string[]): CommandOutward | null {
  let method: string | undefined;
  let data = false;
  let get = false;
  let mail = false;
  for (let i = 0; i < args.length; i++) {
    const a = args[i]!;
    const eq = /^(--[a-z-]+)=(.*)$/.exec(a);
    const flag = eq ? eq[1]! : a;
    const value = eq ? eq[2] : args[i + 1];
    if (flag === '-X' || flag === '--request') { method = value?.toUpperCase(); if (!eq) i++; continue; }
    if (/^-[a-zA-Z]*X./.test(a) && !a.startsWith('--')) { method = a.slice(a.indexOf('X') + 1).toUpperCase(); continue; }
    if (/^--(data|data-ascii|data-binary|data-raw|data-urlencode|form|form-string|json|upload-file)$/.test(flag)) { data = true; continue; }
    if (flag === '--mail-rcpt' || flag === '--mail-from') { mail = true; continue; }
    if (flag === '--get') { get = true; continue; }
    // short flags, alone or run together (`-d x`, `-sd x`, `-d@body.json`, `-F a=b`, `-T file`, `-G`)
    if (/^-[a-zA-Z]/.test(a) && !a.startsWith('--')) {
      const letters = a.slice(1).replace(/[^a-zA-Z].*$/, '');
      if (/[dFT]/.test(letters)) data = true;
      if (letters.includes('G')) get = true;
    }
  }
  const host = hostOf(args);
  if (mail || args.some((a) => /^smtps?:\/\//i.test(a))) return act('send', 'curl', 'send', 'email', firstAddress(args) ?? host);
  if (method && !WRITE_METHODS.has(method)) return null;
  if (!method && (!data || get)) return null;
  return method === 'DELETE' ? act('delete', 'curl', 'delete', 'request', host) : act('send', 'curl', 'send', 'request', host);
}

function wget(args: readonly string[]): CommandOutward | null {
  let method: string | undefined;
  let data = false;
  for (let i = 0; i < args.length; i++) {
    const a = args[i]!;
    const eq = /^(--[a-z-]+)=(.*)$/.exec(a);
    const flag = eq ? eq[1]! : a;
    if (flag === '--method') { method = (eq ? eq[2] : args[++i])?.toUpperCase(); continue; }
    if (/^--(post-data|post-file|body-data|body-file)$/.test(flag)) data = true;
  }
  if (method && !WRITE_METHODS.has(method)) return null;
  if (!method && !data) return null;
  return method === 'DELETE' ? act('delete', 'wget', 'delete', 'request', hostOf(args)) : act('send', 'wget', 'send', 'request', hostOf(args));
}

/** HTTPie and xh: a method word, or a data item (`name=x`, `n:=1`), which makes it a POST. */
function httpie(name: string, args: readonly string[]): CommandOutward | null {
  const words = args.filter((a) => !a.startsWith('-'));
  const method = words[0] && /^[A-Za-z]+$/.test(words[0]) && words.length > 1 ? words[0].toUpperCase() : undefined;
  const items = words.slice(method ? 2 : 1);
  const data = items.some((a) => /^[^=:\s]+(:=@?|=@?)(?!=)/.test(a) && !/^[^=:\s]+==/.test(a));
  if (method && !WRITE_METHODS.has(method)) return null;
  if (!method && !data) return null;
  const host = hostOf(args.map((a) => (/^[a-z0-9.-]+\.[a-z]{2,}(\/|$)/i.test(a) ? `https://${a}` : a)));
  return method === 'DELETE' ? act('delete', name, 'delete', 'request', host) : act('send', name, 'send', 'request', host);
}

const MAILERS = new Set(['sendmail', 'msmtp', 'ssmtp', 'swaks', 'mutt', 'neomutt', 'mail', 'mailx', 's-nail', 'bsd-mailx', 'mailsend']);

function mailer(name: string, args: readonly string[]): CommandOutward | null {
  const to = firstAddress(args);
  // `mail` and `mailx` with no address or subject read the mailbox; the rest only send
  if ((name === 'mail' || name === 'mailx' || name === 's-nail' || name === 'bsd-mailx' || name === 'mutt' || name === 'neomutt') && !to && !args.includes('-s')) return null;
  return act('send', name, 'send', 'email', to);
}

function gh(args: readonly string[]): CommandOutward | null {
  const words = args.filter((a) => !a.startsWith('-'));
  const [what, how] = words;
  const object: Record<string, string> = { pr: 'pullRequest', issue: 'issue', release: 'release', gist: 'post', repo: 'repo' };
  if (what === 'api') {
    let method: string | undefined;
    let fields = false;
    for (let i = 0; i < args.length; i++) {
      const a = args[i]!;
      if (a === '-X' || a === '--method') method = args[++i]?.toUpperCase();
      else if (/^--method=/.test(a)) method = a.slice(9).toUpperCase();
      else if (/^-X./.test(a)) method = a.slice(2).toUpperCase();
      else if (/^(-f|-F|--field|--raw-field|--input)(=|$)/.test(a)) fields = true;
    }
    if (method ? !WRITE_METHODS.has(method) : !fields) return null;
    return method === 'DELETE' ? act('delete', 'gh', 'delete', 'request') : act('post', 'gh', 'send', 'request');
  }
  if (!what || !how || !object[what]) return null;
  if (how === 'delete') return act('delete', 'gh', 'delete', object[what]);
  if (what === 'pr' && ['create', 'comment', 'merge', 'review', 'close'].includes(how)) {
    return act('post', 'gh', how, 'pullRequest');
  }
  if (what === 'issue' && ['create', 'comment', 'close'].includes(how)) return act('post', 'gh', how, 'issue');
  if (what === 'release' && ['create', 'upload'].includes(how)) return act('post', 'gh', 'publish', 'release');
  if (what === 'gist' && how === 'create') return act('post', 'gh', 'post');
  if (what === 'repo' && how === 'create') return act('post', 'gh', 'create', 'repo');
  return null;
}

/** A program's inline code (`python -c`, `node -e`): sending mail or writing to a web address. */
const SENDS_IN_CODE = /smtplib|\bsendmail\b|nodemailer|Net::SMTP|\bmail\(|requests\.(post|put|patch|delete)\(|httpx\.(post|put|patch|delete)\(|method\s*[:=]\s*['"](POST|PUT|PATCH|DELETE)['"]/i;

function inner(name: string, args: readonly string[]): CommandOutward | null {
  // a shell given a command (`bash -c '…'`), `eval`, or a command over ssh: read what it runs
  if (['bash', 'sh', 'zsh', 'dash', 'ksh', 'fish'].includes(name)) {
    const at = args.findIndex((a) => /^-[a-z]*c[a-z]*$/.test(a));
    return at >= 0 && args[at + 1] !== undefined ? commandOutward(args[at + 1]!) : null;
  }
  if (name === 'eval') return commandOutward(args.join(' '));
  if (name === 'ssh') {
    let i = 0;
    while (i < args.length && args[i]!.startsWith('-')) i += /^-[bcDEeFIiJLlmOopQRSWw]$/.test(args[i]!) ? 2 : 1;
    return args.length > i + 1 ? commandOutward(args.slice(i + 1).join(' ')) : null;
  }
  if (/^(python[0-9.]*|node|ruby|perl|php|bun|deno)$/.test(name)) {
    const at = args.findIndex((a) => a === '-c' || a === '-e' || a === '--eval' || a === '-r');
    const code = at >= 0 ? args[at + 1] : undefined;
    if (!code || !SENDS_IN_CODE.test(code)) return null;
    return /smtp|sendmail|nodemailer|mail\(/i.test(code) ? act('send', name, 'send', 'email') : act('send', name, 'send', 'request');
  }
  return null;
}

function simple(words: readonly string[]): CommandOutward | null {
  const p = program(words);
  if (!p) return null;
  const { name, args } = p;
  const sub = args.filter((a) => !a.startsWith('-'));
  switch (name) {
    case 'curl': return curl(args);
    case 'wget': return wget(args);
    case 'http': case 'https': case 'xh': case 'xhs': return httpie(name, args);
    case 'gh': return gh(args);
    case 'git':
      if (sub[0] === 'push') return args.includes('--delete') || args.includes('-d') ? act('delete', 'git', 'delete', 'commits', sub[1]) : act('post', 'git', 'push', 'commits', sub[1]);
      if (sub[0] === 'send-email') return act('send', 'git', 'send', 'email', firstAddress(args.map((a) => a.replace(/^--to=/, ''))));
      return null;
    case 'npm': case 'pnpm': case 'yarn': case 'bun': case 'cargo': case 'poetry': case 'flit': case 'hatch':
      return sub[0] === 'publish' ? act('post', name, 'publish', 'package') : null;
    case 'twine': return sub[0] === 'upload' ? act('post', name, 'publish', 'package') : null;
    case 'gem': case 'docker': case 'podman': return sub[0] === 'push' ? act('post', name, 'publish', 'package') : null;
    case 'aws': {
      const [svc, op] = sub;
      if ((svc === 'ses' || svc === 'sesv2') && op?.startsWith('send-')) return act('send', 'aws', 'send', 'email');
      if (svc === 'sns' && op === 'publish') return act('send', 'aws', 'send', 'message');
      if (svc === 's3' && (op === 'rm' || op === 'rb')) return act('delete', 'aws', 'delete', op === 'rb' ? 'folder' : 'file');
      if (op && /^(delete|terminate|purge)-/.test(op)) return act('delete', 'aws', 'delete');
      return null;
    }
    case 'gcloud': return sub.includes('delete') ? act('delete', 'gcloud', 'delete') : null;
    case 'gsutil': return sub[0] === 'rm' || sub[0] === 'rb' ? act('delete', 'gsutil', 'delete', 'file') : null;
    case 'rclone': return ['delete', 'deletefile', 'purge', 'rmdir', 'rmdirs'].includes(sub[0] ?? '') ? act('delete', 'rclone', 'delete', 'file') : null;
    case 'stripe':
      if (sub.includes('create') || sub[0] === 'post') return act('pay', 'stripe', 'pay');
      if (sub.includes('delete')) return act('delete', 'stripe', 'delete');
      return null;
    case 'twilio': return sub.some((s) => /messages:create|calls:create/.test(s)) ? act('send', 'twilio', 'send', 'sms') : null;
    default:
      if (MAILERS.has(name)) return mailer(name, args);
      return inner(name, args);
  }
}

/** The first outward simple command in `command` (a shell line, as an agent asks to run it), or null. */
export function commandOutward(command: string): CommandOutward | null {
  for (const words of simpleCommands(command)) {
    const found = simple(words);
    if (found) return found;
  }
  return null;
}

/** The countdown's spec for a command the agent asks to run, or null when it doesn't act outward. */
export function commandSpec(command: string): OutwardSpec | null {
  const found = commandOutward(command);
  if (!found) return null;
  const shown = command.length > 300 ? `${command.slice(0, 299)}…` : command;
  return { kind: found.kind, tools: [shown], labels: [actionLabel(found.action)], actions: [found.action] };
}

/**
 * The commands an agent is made to ask about, as shell globs (`*` is anything). Each is one `commandOutward` reads as
 * outward (outward.test.ts holds them to it), so the core holds every one it is asked about. Kept narrow: an ask
 * that turns out not to be outward goes to the person on Claude Code, which would be a question for nothing.
 */
export const OUTWARD_COMMAND_PATTERNS: readonly string[] = [
  ...['-d *', '--data*', '-F *', '--form*', '--json *', '-T *', '--upload-file*', '--mail-rcpt*', 'smtp://*', 'smtps://*',
    ...[...WRITE_METHODS].flatMap((m) => [`-X ${m}*`, `-X${m}*`, `--request ${m}*`, `--request=${m}*`])].map((f) => `curl *${f}`),
  ...['--post-data*', '--post-file*', '--body-data*', '--body-file*', ...[...WRITE_METHODS].map((m) => `--method=${m}*`)].map((f) => `wget *${f}`),
  ...['http', 'https', 'xh'].flatMap((p) => [...WRITE_METHODS].map((m) => `${p} ${m} *`)),
  'sendmail*', 'msmtp*', 'ssmtp*', 'swaks*', 'mailsend*', 'mail *@*', 'mail *-s *', 'mailx *@*', 'mailx *-s *', 'mutt *@*', 'neomutt *@*',
  ...['pr create', 'pr comment', 'pr merge', 'pr review', 'pr close', 'issue create', 'issue comment', 'issue close', 'issue delete',
    'release create', 'release upload', 'release delete', 'repo create', 'repo delete', 'gist create', 'gist delete'].map((s) => `gh ${s}*`),
  ...[...WRITE_METHODS].flatMap((m) => [`gh api *-X ${m}*`, `gh api *--method ${m}*`]), 'gh api *-f *', 'gh api *-F *', 'gh api *--field*', 'gh api *--raw-field*', 'gh api *--input*',
  'git push*', 'git send-email*',
  'npm publish*', 'pnpm publish*', 'yarn publish*', 'bun publish*', 'cargo publish*', 'poetry publish*', 'twine upload*', 'gem push*', 'docker push*',
  'aws ses send-*', 'aws sesv2 send-*', 'aws sns publish*', 'aws s3 rm *', 'aws s3 rb *', 'gsutil rm *', 'rclone delete*', 'rclone purge*',
  'stripe * create*', 'stripe post *', 'twilio api:core:messages:create*',
];

/** Claude Code's permission `ask` rules for them (`Bash(<glob>)`). */
export const CLAUDE_ASK_RULES: readonly string[] = OUTWARD_COMMAND_PATTERNS.map((p) => `Bash(${p})`);

/** OpenCode's `permission.bash` for them: each one asks; every other command keeps OpenCode's own rule. */
export const OPENCODE_BASH_RULES: Readonly<Record<string, 'ask'>> = Object.fromEntries(OUTWARD_COMMAND_PATTERNS.map((p) => [p, 'ask' as const]));
