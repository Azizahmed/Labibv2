/**
 * What the core and the agents send in English, said in the window's language on AppuBot's own screens (strings in
 * ./strings.ts). English is returned exactly as it came; in Arabic each known word is said by its key, and something
 * Labib doesn't know yet (an agent's own mode or effort, a tool's own sentence) keeps the agent's word, or, where a
 * plain Arabic word always fits (a step the bot is on), says that instead of English.
 */
import {
  ROUTINE_NAME_FALLBACK, basename, rosterPreview, botLoginsText, clockTime, formatTurnHeaderLabel, getLocale, rawPath, routineFoldText, t, timeAgo, tn, wantsTo,
  type RoutineFold, type TurnHeader,
} from '@appubot/chat-core';
import type { CloudTeamLogins, PermissionRequest } from '@appubot/protocol';
import { refusalWords } from '@labib/outward';
import { iso } from '../onboarding';

export { iso };

type Lang = string;

/* ---------- permission modes ---------- */

/** Each agent's Auto and Bypass ids (as the desktop's PermissionPicker reads them). */
const MODE_KIND: Record<string, 'auto' | 'bypass'> = { auto: 'auto', agent: 'auto', bypassPermissions: 'bypass', 'agent-full-access': 'bypass' };

/** the agent runtime's descriptions (agent-runtime providers.ts `PROVIDER_MODES`), by their English */
const MODE_DESC: Record<string, string> = {
  'Looks around on its own and asks you before it changes files or runs commands': 'labib.app.mode.desc.auto',
  "Claude Code's auto mode: a classifier approves or blocks each action and asks you when unsure": 'labib.app.mode.desc.claudeAuto',
  'Codex reviews each action and asks you only for ones it finds unsafe': 'labib.app.mode.desc.codexAuto',
  'Runs every action without asking, with full access to your computer': 'labib.app.mode.desc.full',
};

/**
 * A permission mode as the picker shows it: "Approve for me" and "Full access" by their kind, in Arabic «وافق عنّي» and
 * «وصول كامل» (the one name the New agent page and Settings use too), their descriptions by the runtime's words.
 */
export function modeWords<M extends { id: string; name: string; description?: string }>(m: M, lang: Lang = getLocale()): M {
  if (lang !== 'ar') return m;
  const kind = MODE_KIND[m.id];
  const desc = m.description ? MODE_DESC[m.description] : undefined;
  return {
    ...m,
    ...(kind ? { name: t(kind === 'auto' ? 'labib.agent.work.auto' : 'labib.agent.work.full') } : {}),
    ...(desc ? { description: t(desc) } : {}),
  };
}

/** A mode kind's name before the agent says which modes it has (`auto`, `bypass`), in the window's language. */
export function modeKindName(kind: 'auto' | 'bypass'): string {
  return t(kind === 'auto' ? 'labib.agent.work.auto' : 'labib.agent.work.full');
}

/* ---------- efforts ---------- */

const EFFORTS: Record<string, string> = {
  minimal: 'labib.app.effort.minimal', low: 'labib.app.effort.low', medium: 'labib.app.effort.medium', high: 'labib.app.effort.high',
  xhigh: 'labib.app.effort.xhigh', 'extra high': 'labib.app.effort.xhigh', 'extra-high': 'labib.app.effort.xhigh', max: 'labib.app.effort.max',
};

/** An effort's name ("Medium") in the window's language; one Labib doesn't know keeps the agent's own name. */
export function effortWords(e: { id: string; name: string }, lang: Lang = getLocale()): string {
  if (lang !== 'ar') return e.name;
  const key = EFFORTS[e.id.toLowerCase()] ?? EFFORTS[e.name.toLowerCase()];
  return key ? t(key) : e.name;
}

/* ---------- a sign-in's lines ---------- */

const PLANS: Record<string, string> = {
  'No account needed': 'labib.app.plan.noAccount',
  'Free models': 'labib.app.plan.freeModels',
  'API key': 'labib.app.plan.apiKey',
  Token: 'labib.app.plan.token',
};

/**
 * A sign-in's plan or account line as the core reads it ("No account needed", "API key"), in the window's language.
 * Plans and accounts that are names (Max, ChatGPT Plus, GitHub CLI, an email) stay as they are.
 */
export function planWords(line: string | undefined, lang: Lang = getLocale()): string | undefined {
  if (!line || lang !== 'ar') return line;
  const key = PLANS[line];
  return key ? t(key) : line;
}

/* ---------- what the bot is doing now ---------- */

/** chat-core liveStep.ts's words, fixed ones by their English, the ones with a name in them as patterns */
const STEP_FIXED: Record<string, string> = {
  'Using the computer': 'labib.app.step.computer', 'Reading a file': 'labib.app.step.readingFile',
  'Editing a file': 'labib.app.step.editingFile', 'Deleting a file': 'labib.app.step.deletingFile',
  'Moving a file': 'labib.app.step.movingFile', 'Searching your files': 'labib.app.step.searchFiles',
  'Running a command': 'labib.app.step.command', 'Searching the web': 'labib.app.step.web',
  'Working on part of it': 'labib.app.step.part', 'Asking you': 'labib.app.step.asking',
  'Sending you a message': 'labib.app.step.sending', 'Checking its memory': 'labib.app.step.memory',
  Thinking: 'labib.app.step.thinking', 'Typing…': 'labib.app.step.typing', Working: 'labib.app.work.working',
};
const STEP_NAMED: [RegExp, string, string][] = [
  [/^Searching the web for “(.+?)”?…?$/s, 'labib.app.step.webFor', 'query'],
  [/^Reading (.+)$/s, 'labib.app.step.reading', 'name'],
  [/^Editing (.+)$/s, 'labib.app.step.editing', 'name'],
  [/^Deleting (.+)$/s, 'labib.app.step.deleting', 'name'],
  [/^Moving (.+)$/s, 'labib.app.step.moving', 'name'],
];

/**
 * The working row's step ("Reading report.md") in the window's language: file and site names kept whole. A step
 * Labib has no Arabic for (a bridge tool's own sentence) says «يعمل» in Arabic, as a step with no plain words does.
 */
export function stepWords(step: string, lang: Lang = getLocale()): string {
  if (lang !== 'ar') return step;
  const fixed = STEP_FIXED[step];
  if (fixed) return t(fixed);
  for (const [re, key, param] of STEP_NAMED) {
    const m = re.exec(step);
    if (m) return t(key, { [param]: iso(m[1]!.replace(/”$/, ''), lang) });
  }
  return t('labib.app.work.working');
}

/* ---------- time at work ---------- */

/**
 * A running clock's length ("1m 59s", chat-core `formatClockDuration`) in the window's language: in Arabic
 * «1 د 59 ث», the units as Usage writes them, the whole kept in reading order.
 */
export function clockWords(ms: number, lang: Lang = getLocale()): string {
  const s = Math.max(0, Math.floor(ms / 1000));
  const days = Math.floor(s / 86_400);
  const hours = Math.floor((s % 86_400) / 3_600);
  const minutes = Math.floor((s % 3_600) / 60);
  const seconds = s % 60;
  const u = lang === 'ar' ? { d: ' ي', h: ' س', m: ' د', s: ' ث' } : { d: 'd', h: 'h', m: 'm', s: 's' };
  const part = (n: number, unit: string) => `${n}${unit}`;
  let out: string[];
  if (s < 60) out = [part(s, u.s)];
  else if (days > 0) out = hours > 0 ? [part(days, u.d), part(hours, u.h)] : [part(days, u.d)];
  else if (hours > 0) out = minutes > 0 ? [part(hours, u.h), part(minutes, u.m)] : [part(hours, u.h)];
  else out = seconds > 0 ? [part(minutes, u.m), part(seconds, u.s)] : [part(minutes, u.m)];
  return out.join(' ');
}

/* ---------- a turn that failed ---------- */

type FailureKind = 'not-installed' | 'model' | 'limit' | 'context' | 'sign-in' | 'network' | 'stopped' | 'other';

/**
 * A failed turn's card (chat-core `turnFailure`) in the window's language: its title, line and button by its kind; the
 * agent's own words under them stay as it said them, but a refusal of the core's (the network hold's full pool, the
 * cloud computer's bots at once) reads in Arabic.
 */
export function failureWords<F extends { kind: FailureKind; title: string; body: string; agentsLabel: string; detail: string }>(
  f: F, who: { botName: string; agentName?: string; asked?: boolean }, lang: Lang = getLocale(),
): F {
  if (lang !== 'ar') return f;
  const bot = iso(who.botName, lang);
  const agent = who.agentName?.trim() ? iso(who.agentName.trim(), lang) : t('labib.signIn.thisAgent');
  const detail = refusalWords(f.detail, 'ar');
  const said = (kind: string, body = `labib.app.fail.${kind}.body`) => ({
    title: t(`labib.app.fail.${kind}.title`, { bot, agent }),
    body: t(body, { bot, agent }),
  });
  switch (f.kind) {
    case 'not-installed': return { ...f, ...said('notInstalled'), agentsLabel: t('labib.app.fail.notInstalled.action'), detail };
    case 'model': return { ...f, ...said('model', who.asked ? 'labib.app.fail.model.bodyRetry' : 'labib.app.fail.model.body'), agentsLabel: t('labib.app.fail.openAgents'), detail };
    case 'limit': return { ...f, ...said('limit'), agentsLabel: t('labib.app.fail.openAgents'), detail };
    case 'context': return { ...f, ...said('context'), agentsLabel: t('labib.app.fail.openAgents'), detail };
    case 'network': return { ...f, ...said('network'), agentsLabel: t('labib.app.fail.openAgents'), detail };
    case 'stopped': return { ...f, ...said('stopped'), agentsLabel: t('labib.app.fail.openAgents'), detail };
    // the sign-in card is said by its own words (labib.signIn.*)
    case 'sign-in': return { ...f, detail };
    default: return { ...f, title: t('labib.app.fail.other.title', { bot }), body: detail ? '' : t('labib.app.fail.other.body'), agentsLabel: t('labib.app.fail.openAgents'), detail };
  }
}

/* ---------- the first bot ---------- */

/** what the core names the bot it makes on a first run (apps/desktop bots.ts `DEFAULT_BOT`) */
export const FIRST_BOT_NAME = 'Labib';

/**
 * The name the bot setup made should take in the window's language, or undefined to leave it: on an Arabic first run
 * «لبيب» (English keeps "Labib"), only while it is still the one bot and still has the core's name.
 */
export function firstBotName(bots: readonly { name: string }[], lang: Lang = getLocale()): string | undefined {
  if (lang !== 'ar' || bots.length !== 1 || bots[0]!.name !== FIRST_BOT_NAME) return undefined;
  return t('labib.app.firstBotName');
}

/* ---------- a routine's folded runs ---------- */

/**
 * A routine's folded runs (chat-core `routineFoldText`: "Asana check ran 14 times · last 13:50") in the window's
 * language: in Arabic «عمل Asana check ‏14 مرة · آخرها 1:50 م», the routine's name kept whole.
 */
export function routineFoldWords(f: Pick<RoutineFold, 'routine' | 'runs' | 'lastAt'>, lang: Lang = getLocale()): { label: string; reply: string; a11y: string } {
  const en = routineFoldText(f);
  if (lang !== 'ar') return en;
  const n = f.runs.length;
  const name = iso(f.routine.name, lang);
  const time = clockTime(f.lastAt);
  const label = n === 1 ? t('labib.app.routine.ranAt', { name, time }) : tn('labib.app.routine.ran', n, { name, time });
  const nothing = t('labib.app.routine.nothingNew', { label });
  return { label, reply: en.reply, a11y: en.reply ? `${nothing} (${en.reply})` : nothing };
}

/** A routine prompt's name as its line shows it: the core's "Routine" for one without a name says «روتين» in Arabic. */
export function routineNameWords(name: string, lang: Lang = getLocale()): string {
  if (lang !== 'ar') return name;
  return name === ROUTINE_NAME_FALLBACK ? t('labib.app.routine.unnamed') : iso(name, lang);
}

/* ---------- what an approval asks ---------- */

const lowerFirst = (s: string) => (s ? s.charAt(0).toLowerCase() + s.slice(1) : s);

/**
 * The end of "<bot> wants to …" (chat-core `wantsTo`) in the window's language, as the phone says it: «ينفّذ أمرًا»,
 * «يعدّل invoice.ts», a file's name kept whole.
 */
export function wantsToWords(req: Pick<PermissionRequest, 'kind' | 'title' | 'content' | 'rawInput'>, lang: Lang = getLocale()): string {
  if (lang !== 'ar') return wantsTo(req);
  const diff = req.content.find((c) => c.type === 'diff');
  const path = rawPath(req.rawInput) ?? (diff?.type === 'diff' ? diff.path : undefined);
  const file = path ? iso(basename(path), lang) : '';
  const named = (k: string) => (file ? t(`labib.app.approval.what.${k}`, { file }) : t(`labib.app.approval.what.${k}File`));
  switch (req.kind) {
    case 'execute': return t('labib.app.approval.what.execute');
    case 'edit': return named(diff?.type === 'diff' && diff.oldText === null ? 'create' : 'edit');
    case 'delete': return named('delete');
    case 'move': return named('move');
    case 'read': return named('read');
    case 'fetch': return t('labib.app.approval.what.fetch');
    case 'computer': return t('labib.app.approval.what.computer', { what: iso(lowerFirst(req.title), lang) });
    default:
      if (req.title === 'Ask you') return t('labib.app.approval.what.ask');
      return req.title ? t('labib.app.approval.what.titled', { what: iso(req.title, lang) }) : t('labib.app.approval.what.other');
  }
}

/* ---------- a settled turn's header and a tool's time ---------- */

/**
 * A settled span (chat-core `formatDuration`: "850ms", "4.2s", "1m 3s") in the window's language: in Arabic the units
 * as Usage and the live clock write them («1 د 3 ث»), under a second «أقل من ثانية».
 */
export function durationWords(text: string, lang: Lang = getLocale()): string {
  if (lang !== 'ar') return text;
  if (/^\d+ms$/.test(text)) return t('labib.app.work.underSecond');
  const unit: Record<string, string> = { d: 'ي', h: 'س', m: 'د', s: 'ث' };
  return text.replace(/(\d+(?:\.\d+)?)([dhms])\b/g, (_, n: string, u: string) => `${n} ${unit[u]}`);
}

/**
 * A settled turn's header (chat-core `formatTurnHeaderLabel`: "Worked for 20s", "Stopped after 16s", "Interrupted
 * after 9s · usage limit reached") in the window's language; the reason, a core refusal Labib knows, in Arabic too.
 */
export function turnHeaderWords(h: TurnHeader, lang: Lang = getLocale()): string {
  if (lang !== 'ar') return formatTurnHeaderLabel(h);
  const time = h.elapsed ? durationWords(h.elapsed, lang) : null;
  switch (h.outcome) {
    case 'stopped': return time ? t('labib.app.work.stoppedAfter', { time }) : t('labib.app.work.stopped');
    case 'interrupted': {
      const base = time ? t('labib.app.work.interruptedAfter', { time }) : t('labib.app.work.interrupted');
      return h.reason ? `${base} · ${refusalWords(h.reason, 'ar')}` : base;
    }
    case 'completed': return time ? t('labib.app.work.workedFor', { time }) : t('labib.app.work.details');
  }
}

/** A tool row's tail when it failed or was cut off (chat-core `toolMeta`: "Failed · exit 1", "Cancelled · 4s elapsed"). */
export function toolMetaWords(text: string, lang: Lang = getLocale()): string {
  if (lang !== 'ar') return text;
  let m: RegExpExecArray | null;
  if (text === 'Failed') return t('labib.app.work.failed');
  if ((m = /^Failed · exit (.+)$/.exec(text))) return t('labib.app.work.failedExit', { code: iso(m[1]!, lang) });
  if (text === 'Cancelled') return t('labib.app.work.cancelled');
  if ((m = /^Cancelled · (.+) elapsed$/.exec(text))) return t('labib.app.work.cancelledAfter', { time: clockWords(clockMs(m[1]!), lang) });
  return text;
}

/** "1m 4s" (chat-core `formatClockDuration`) back to its length, for `clockWords` */
function clockMs(text: string): number {
  const at: Record<string, number> = { d: 86_400_000, h: 3_600_000, m: 60_000, s: 1_000 };
  let ms = 0;
  for (const m of text.matchAll(/(\d+)([dhms])/g)) ms += Number(m[1]) * at[m[2]!]!;
  return ms;
}

/* ---------- how long ago ---------- */

/** "just now", "5m ago", "Mar 4" (chat-core `timeAgo` with a suffix), in the window's language. */
export function agoWords(ts: number | undefined, now = Date.now(), lang: Lang = getLocale()): string {
  const a = timeAgo(ts, now);
  if (!a) return '';
  if (a === 'now') return lang === 'ar' ? t('labib.app.ago.now') : 'just now';
  const m = /^(\d+)([mhd])$/.exec(a);
  if (!m) return a;
  return lang === 'ar' ? t(`labib.app.ago.${m[2]}`, { n: m[1]! }) : `${a} ago`;
}

/* ---------- a team bot's logins ---------- */

/** Whose logins a bot on a team's computer uses (chat-core `botLoginsText`), the owner's email kept whole. */
export function botLoginsWords(logins: CloudTeamLogins, owner?: { email: string }, lang: Lang = getLocale()): string {
  if (lang !== 'ar') return botLoginsText(logins, owner);
  if (logins === 'shared') return t('labib.app.logins.team');
  return owner ? t('labib.app.logins.owner', { email: iso(owner.email, lang) }) : t('labib.app.logins.none');
}

/* ---------- small things ---------- */

/** "Show in Finder" / "Show in folder" (desktop lib/platform `SHOW_IN_FOLDER`), the file manager's name kept. */
export function showInWords(label: string, lang: Lang = getLocale()): string {
  if (lang !== 'ar') return label;
  if (label === 'Show in folder') return t('labib.app.showInFolder');
  const m = /^Show in (.+)$/.exec(label);
  return m ? t('labib.app.showIn', { app: iso(m[1]!, lang) }) : label;
}

/** "Ada", "Ada and Ben", "Ada, Ben and Cy" (`or`: "Ada or Ben"), in the window's language, each name kept whole. */
export function listWords(names: string[], joiner: 'and' | 'or' = 'and', lang: Lang = getLocale()): string {
  const said = names.map((n) => iso(n, lang));
  if (said.length <= 1) return said[0] ?? '';
  return t(`labib.app.list.${joiner}`, { rest: said.slice(0, -1).join(lang === 'ar' ? '، ' : ', '), last: said[said.length - 1]! });
}

/* ---------- a bot's row in the sidebar ---------- */

/**
 * A bot row's second line (chat-core `rosterPreview`: "Needs you…", "Working…", the last message, the bot's job, "Say
 * hi") in the window's language: its own three words in Arabic, the message and the job as they were written.
 */
export function rosterPreviewWords(...args: Parameters<typeof rosterPreview>): string {
  const line = rosterPreview(...args);
  if (getLocale() !== 'ar') return line;
  const [bot, chat, presence] = args;
  if (presence === 'needs-you') return `${t('sidebar.needsYou')}…`;
  if (line === 'Working…' && presence === 'working') return `${t('labib.app.work.working')}…`;
  if (line === 'Say hi' && !bot.job && !chat?.lastMessagePreview) return t('labib.app.roster.sayHi');
  return line;
}
