/**
 * What the core and the agents send in English, said in the window's language on AppuBot's own screens (strings in
 * ./strings.ts). English is returned exactly as it came; in Arabic each known word is said by its key, and something
 * Labib doesn't know yet (an agent's own mode or effort, a tool's own sentence) keeps the agent's word, or, where a
 * plain Arabic word always fits (a step the bot is on), says that instead of English.
 */
import {
  ROUTINE_NAME_FALLBACK, basename, rosterPreview, botLoginsText, clockTime, formatTurnHeaderLabel, getLocale, rawPath, routineFoldText, t, timeAgo, tn, wantsTo,
  agentUpdateNotice, agentUpdateVersions, formatDuration, goalStatusLine,
  type AgentUpdateOffer, type AgentUpdateStage, type GoalUnit, type RoutineFold, type TurnHeader,
} from '@appubot/chat-core';
import type { CloudTeamLogins, Goal, PermissionRequest } from '@appubot/protocol';
import { TOOL_VERBS, toolVerbKey } from './last';
import { refusalWords, toolPhraseText } from '@labib/outward';
import { iso } from '../onboarding';
import { FEATURE_WORDS_EN } from '../words/features';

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

/**
 * A sign-in's detail line as the core joins it ("Free models · No account needed", "s***@example.com · Max") in the
 * window's language: a line with a part Labib says (`planWords`) is said part by part, each name kept whole; any other
 * stays one isolated run, as it came.
 */
export function loginDetailWords(detail: string, lang: Lang = getLocale()): string {
  if (lang !== 'ar') return detail;
  const parts = detail.split(' · ');
  if (!parts.some((p) => planWords(p, lang) !== p)) return iso(detail, lang);
  return parts.map((p) => { const said = planWords(p, lang)!; return said === p ? iso(p, lang) : said; }).join(' · ');
}

/** `labib.ft.engine.<id>`: a built-in agent's description, by its English */
const ENGINES: Record<string, string> = Object.fromEntries(
  Object.entries(FEATURE_WORDS_EN).filter(([k]) => k.startsWith('labib.ft.engine.')).map(([k, en]) => [en, k]),
);

/**
 * An agent's description in the window's language: a built-in's own (agent-runtime `BUILTIN_PROVIDERS`) said by its
 * key; a custom or registry agent's, which its maker or the user wrote, as it came.
 */
export function engineDescriptionWords(description: string, lang: Lang = getLocale()): string {
  if (lang !== 'ar') return description;
  const key = ENGINES[description];
  return key ? t(key) : description;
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

/** what the core names the bot it makes on a first run (apps/desktop bots.ts `DEFAULT_BOT`); a cloud computer keeps it */
export const FIRST_BOT_NAME = 'Labib';
/**
 * What the first bot is called on a computer with Labib's own agent (office-mcp manager.ts `ASSISTANT_NAME`, item 49):
 * the Office manager is Labib there.
 */
export const ASSISTANT_NAME = 'Assistant';

/**
 * The Office manager's names before it was Labib (labib/packages/office-mcp manager.ts `MANAGER_ROLE`), for when the
 * window doesn't know its id yet (`SystemInfo.officeManagerId`): setup makes it beside the first bot, so it is never that
 * bot. Labib, its name now, is the first bot's own name on a cloud computer, so it is known by its id there.
 */
export const OFFICE_MANAGER_NAMES: readonly string[] = ['Office manager', 'مدير المكتب'];

const isManager = (b: { id?: string; name: string }, managerId?: string): boolean =>
  managerId ? b.id === managerId : OFFICE_MANAGER_NAMES.includes(b.name);

/** The bot setup made for the person: the first that isn't the Office manager (setup makes that one too). */
export function setupBot<B extends { id?: string; name: string }>(bots: readonly B[], managerId?: string): B | undefined {
  return bots.find((b) => !isManager(b, managerId));
}

/** the first bot's names as the core gives them, and the key of each one's Arabic */
const FIRST_NAMES: Record<string, string> = { [FIRST_BOT_NAME]: 'labib.app.firstBotName', [ASSISTANT_NAME]: 'labib.labibAgent.assistant' };

/**
 * The name the bot setup made should take in the window's language, or undefined to leave it: on an Arabic first run
 * «المساعد» beside Labib's own agent, or «لبيب» on a cloud computer (English keeps the core's), only while it is still the
 * one bot besides the Office manager and still has the core's name (a bot the person named keeps its name).
 */
export function firstBotName(bots: readonly { id?: string; name: string }[], managerId?: string, lang: Lang = getLocale()): string | undefined {
  const own = bots.filter((b) => !isManager(b, managerId));
  const key = own.length === 1 ? FIRST_NAMES[own[0]!.name] : undefined;
  if (lang !== 'ar' || !key) return undefined;
  return t(key);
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
 * LABIB: what an agent or a team does, in a few words (wave 2 item 3): its role line, or, until it has written one,
 * the start of its job (its first five words, "…" when there is more); '' when it has neither.
 */
export function roleLine(x: { role?: string; job?: string }): string {
  const role = x.role?.replace(/\s+/g, ' ').trim();
  if (role) return role;
  const words = (x.job ?? '').replace(/\s+/g, ' ').trim().split(' ').filter(Boolean);
  return words.length > 5 ? `${words.slice(0, 5).join(' ')}…` : words.join(' ');
}

/**
 * LABIB: a bot row's second line in the agents list (wave 2 item 3, the owner's decision): its role line in place of
 * the last message, "Needs you…" while it waits on the person, nothing while it has neither a role line nor a job.
 */
export function rosterRoleWords(bot: { role?: string; job?: string }, presence: string | null | undefined): string {
  if (presence === 'needs-you') return `${t('sidebar.needsYou')}…`;
  return roleLine(bot);
}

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

/* ---------- the work trail's sentences ---------- */

const KNOWN_VERBS = new Set(TOOL_VERBS.map(([en]) => en));
const THINGS: Record<string, string> = { 'a file': 'labib.app.tool.aFile', 'a bot': 'labib.app.tool.aBot', 'a group': 'labib.app.tool.aGroup' };

/**
 * A call's sentence (chat-core `toolSentence` / `trailSentence`: "Read report.md", "Ran `ls`", "Sent you a message") in
 * the window's language: the verb by its key, what it acted on (a file, a command) kept as written. A sentence Labib
 * doesn't know (an app's own tool, a click "at 120, 300") keeps its English whole rather than half of it.
 */
export function sentenceWords<S extends { verb: string; object?: string }>(s: S, lang: Lang = getLocale()): S {
  if (lang !== 'ar') return s;
  if (!KNOWN_VERBS.has(s.verb)) {
    // a whole sentence (a click "at 120, 300", "Typed “hi”", "Updated its name"): @labib/outward `toolPhraseText` (chatWords round)
    const phrase = toolPhraseText(s.verb, s.object, 'ar');
    if (!phrase) return s;
    const { object: _said, ...rest } = s;
    return { ...rest, verb: phrase } as S;
  }
  const object = s.object !== undefined && THINGS[s.object] ? t(THINGS[s.object]!) : s.object;
  return { ...s, verb: t(toolVerbKey(s.verb)), ...(object !== undefined ? { object } : {}) };
}

/** A sentence as plain text (chat-core `sentenceText`), the object set apart in Arabic. */
export function sentenceTextWords(s: { verb: string; object?: string }, lang: Lang = getLocale()): string {
  const w = sentenceWords(s, lang);
  return w.object ? `${w.verb} ${lang === 'ar' && w.object !== s.object ? w.object : iso(w.object, lang)}` : w.verb;
}

const CLAUSE_VERB: Record<string, string> = {
  Editing: 'edit', Edited: 'edit', Reading: 'read', Read: 'read', Running: 'run', Ran: 'run', Using: 'use', Used: 'use',
  Fetching: 'fetch', Fetched: 'fetch', 'Asking you': 'ask', 'Asked you': 'ask', 'Sending you': 'send', 'Sent you': 'send',
  Messaging: 'message', Messaged: 'message', 'Showing you': 'show', 'Showed you': 'show',
};
const CLAUSE_FIXED: Record<string, string> = {
  Thinking: 'think.doing', Thought: 'think.done', 'Searching files': 'searchFiles.doing', 'Searched files': 'searchFiles.done',
  'Exploring files': 'explore.doing', 'Explored files': 'explore.done', 'Searching the web': 'web.doing', 'Searched the web': 'web.done',
  'Notifying you': 'notify.doing', 'Notified you': 'notify.done', 'Saving to memory': 'memorySave.doing', 'Saved to memory': 'memorySave.done',
  'Using its memory': 'memoryUse.doing', 'Used its memory': 'memoryUse.done',
};
const COUNTED = /^(Editing|Edited|Reading|Read|Running|Ran|Using|Used|Fetching|Fetched|Asking you|Asked you|Sending you|Sent you|Messaging|Messaged|Showing you|Showed you) (a|an|\d+) (files?|commands?|subagents?|tools?|apps?|pages?|questions?|things?|bots?|messages?)$/;
const NAMED = /^(Editing|Edited|Reading|Read|Using|Used) (.+)$/;

function clauseWords(c: string, lang: Lang): string {
  const fixed = CLAUSE_FIXED[c];
  if (fixed) return t(`labib.app.ws.${fixed}`);
  const tense = (verb: string) => (/ing\b/.test(verb) ? 'doing' : 'done');
  if (c === 'Using the computer' || c === 'Used the computer') return t(toolVerbKey(c));
  if (c === 'Using your apps' || c === 'Used your apps') return t(`labib.app.ws.use.${tense(c)}`, { what: t('labib.app.ws.yourApps') });
  let m = COUNTED.exec(c);
  if (m) {
    const n = /^\d+$/.test(m[2]!) ? Number(m[2]) : 1;
    return t(`labib.app.ws.${CLAUSE_VERB[m[1]!]}.${tense(m[1]!)}`, { what: tn(`labib.app.obj.${m[3]!.replace(/s$/, '')}`, n) });
  }
  if ((m = NAMED.exec(c))) {
    const names = m[2]!.split(' and ');
    return t(`labib.app.ws.${CLAUSE_VERB[m[1]!]}.${tense(m[1]!)}`, { what: names.length === 2 ? listWords(names, 'and', lang) : iso(m[2]!, lang) });
  }
  return c;
}

/**
 * What a run of work adds up to (chat-core `workSummaryLine`: "Read 2 files · Ran a command · Edited report.md") in the
 * window's language, clause by clause; a file or app keeps its name.
 */
export function workSummaryWords(line: string, lang: Lang = getLocale()): string {
  if (lang !== 'ar') return line;
  return line.split(' · ').map((c) => clauseWords(c, lang)).join(' · ');
}

const GROUP_COUNTED: [RegExp, string, string][] = [
  [/^read (\d+) files?$/, 'read', 'file'], [/^edited (\d+) files?$/, 'edit', 'file'], [/^ran (\d+) commands?$/, 'command', 'command'],
  [/^fetched (\d+) pages?$/, 'fetch', 'page'], [/^sent you (\d+) files?$/, 'send', 'file'], [/^used (\d+) tools?$/, 'tool', 'tool'],
  [/^asked you (\d+) questions$/, 'ask', 'question'],
];
const timesOf = (w: string): number => (w === 'once' ? 1 : w === 'twice' ? 2 : Number(/^(\d+)/.exec(w)?.[1] ?? 0));

/**
 * A settled run of calls as one line (chat-core `summarizeGroup`: "Read 2 files, ran 3 commands, 1 other action") in
 * the window's language; a line Labib can't read keeps its English.
 */
export function groupSummaryWords(label: string, lang: Lang = getLocale()): string {
  if (lang !== 'ar') return label;
  const out: string[] = [];
  for (const raw of label.split(', ')) {
    const p = raw.charAt(0).toLowerCase() + raw.slice(1);
    let m: RegExpExecArray | null;
    const counted = GROUP_COUNTED.find(([re]) => re.test(p));
    if (counted) out.push(t(`labib.app.gs.${counted[1]}`, { what: tn(`labib.app.obj.${counted[2]}`, Number(counted[0].exec(p)![1])) }));
    else if (p === 'asked you a question') out.push(t('labib.app.gs.ask', { what: tn('labib.app.obj.question', 1) }));
    else if ((m = /^searched (once|twice|\d+ times)$/.exec(p))) out.push(t('labib.app.gs.search', { times: tn('labib.app.obj.time', timesOf(m[1]!)) }));
    else if ((m = /^used the computer (once|twice|\d+ times)$/.exec(p))) out.push(t('labib.app.gs.computer', { times: tn('labib.app.obj.time', timesOf(m[1]!)) }));
    else if ((m = /^ran (\d+) tool calls?$/.exec(p))) out.push(t('labib.app.gs.calls', { what: tn('labib.app.gs.toolCall', Number(m[1])) }));
    else if ((m = /^(\d+) other actions?$/.exec(p))) out.push(tn('labib.app.obj.action', Number(m[1])));
    else return label;
  }
  return out.join('، ');
}

/* ---------- a goal's status line ---------- */

/** A goal's line (chat-core `goalStatusLine`: "Turn 3 of 20 · 4m", "Paused after 2 turns", "Done in 5 turns · 9m"). */
export function goalStatusWords(goal: Goal, now: number, unit: GoalUnit = 'turns', lang: Lang = getLocale()): string {
  if (lang !== 'ar') return goalStatusLine(goal, now, unit);
  const time = iso(durationWords(formatDuration(Math.max(0, (goal.status === 'active' ? now : goal.updatedAt) - goal.startedAt)), lang), lang);
  const turns = (k: number) => tn(unit === 'messages' ? 'labib.app.obj.message' : 'labib.app.obj.turn', k);
  switch (goal.status) {
    case 'active': return unit === 'messages'
      ? t('labib.app.goal.messagesOf', { n: goal.turns, max: goal.maxTurns, time })
      : t('labib.app.goal.turnOf', { n: Math.min(goal.turns + 1, goal.maxTurns), max: goal.maxTurns, time });
    case 'paused': return `${t('labib.app.goal.pausedAfter', { turns: turns(goal.turns) })}${goal.note ? ` · ${goal.note}` : ''}`;
    case 'done': return t('labib.app.goal.doneIn', { turns: turns(goal.turns), time });
    case 'blocked': return t('sidebar.needsYou');
    case 'stopped': return t('labib.app.goal.stopped');
  }
}

/* ---------- an agent's update notice ---------- */

const versionOf = (s: string): string => (/^v/i.test(s) ? s : `v${s}`);

/** The notice's words for each step of an agent's update (chat-core `agentUpdateNotice`), the versions kept whole. */
export function agentUpdateWords(offer: AgentUpdateOffer, stage: AgentUpdateStage, detail?: string, lang: Lang = getLocale()): { title: string; body: string } {
  if (lang !== 'ar') return agentUpdateNotice(offer, stage, detail);
  const name = iso(offer.name, lang);
  const versions = iso(agentUpdateVersions(offer), lang);
  switch (stage) {
    case 'offer': return { title: t('labib.app.agentUpdate.offer', { name }), body: versions };
    case 'updating': return { title: t('labib.app.agentUpdate.updating', { name }), body: t('labib.app.agentUpdate.updatingBody', { versions }) };
    case 'done': return { title: t('labib.app.agentUpdate.done', { name }), body: detail?.trim() || t('labib.app.agentUpdate.doneBody', { version: iso(versionOf(offer.to), lang) }) };
    case 'failed': return { title: t('labib.app.agentUpdate.failed', { name }), body: detail?.trim() || t('labib.app.agentUpdate.failedBody') };
  }
}

/* ---------- the settings search's titles ---------- */

/** The English titles the settings search and its rows share (desktop features/settings/nav.ts), by their key. */
const NAV_TITLES: Record<string, string> = {
  Agents: 'settings.page.providers', 'More agents': 'labib.app.nav.moreAgents', 'Disconnect all apps': 'labib.app.nav.disconnectApps',
  'Connected apps': 'labib.app.nav.connectedApps', 'Paired devices': 'labib.app.nav.pairedDevices', 'Same Wi-Fi without Tailscale': 'labib.app.nav.sameWifi',
  'How to set up Tailscale': 'labib.app.nav.tailscaleHow', 'Allow computer use': 'labib.app.nav.allowComputer', 'Live view': 'labib.app.nav.liveView',
  'Work in the background': 'labib.app.nav.background', "Show the bot's cursor": 'labib.app.nav.cursor', 'Live view quality': 'labib.app.nav.liveQuality',
  'Signed in': 'labib.acct.signedIn', 'Your computers': 'labib.acct.computers', 'Where your bots work': 'labib.acct.where.title',
  'Fix your computer': 'labib.app.nav.fix', 'Your plan': 'labib.acct.yourPlan', Plans: 'labib.app.nav.plans', Teams: 'labib.acct.teams',
  People: 'labib.team.people', 'AI sign-ins': 'labib.app.nav.logins', 'Plan and seats': 'labib.app.nav.seats',
  'Where are your bots now?': 'labib.app.nav.import', 'Bots to bring': 'labib.app.nav.trBots', 'Shared skills': 'labib.app.nav.trSkills',
  'Groups to bring': 'labib.app.nav.trGroups', Vault: 'labib.app.nav.trVault', 'Git and GitHub': 'labib.app.nav.trGit',
  'Files on your Mac': 'labib.app.nav.trFiles', 'What stays on your Mac': 'labib.app.nav.trSecrets', 'Telegram bot': 'labib.app.nav.telegram',
  'Bot token': 'labib.app.nav.botToken', 'Allowed users': 'labib.app.nav.allowedUsers', 'Saved items': 'labib.app.nav.vault',
  'Custom connectors': 'labib.app.nav.connectors', 'Plan limits': 'labib.usage.limits', 'What the bots used': 'labib.usage.used',
  Activity: 'labib.usage.activity', 'By model': 'labib.usage.byModel', 'By agent': 'labib.usage.byAgent', Version: 'labib.app.nav.version',
  Links: 'labib.app.nav.links', Credits: 'labib.app.nav.credits', 'What’s new': 'labib.app.nav.whatsNew', Permissions: 'labib.app.nav.permissions',
  'Speech model': 'labib.app.nav.speechModel', 'All speech models': 'labib.app.nav.allSpeech', 'Which language?': 'labib.app.nav.language',
  'Voice model': 'labib.app.nav.voiceModel', 'All voice models': 'labib.app.nav.allVoice', Voice: 'labib.app.nav.voice',
  'Answer voice messages with voice': 'labib.app.nav.telegramVoice', Storage: 'labib.app.nav.storage', 'Space used': 'labib.app.storage.title',
  'Keep files in chats': 'labib.app.storage.keepFiles', 'Keep logs': 'labib.app.storage.keepLogs',
};

/**
 * A settings title the search finds and the page shows (`SettingsGroup`, `SettingRow`), in the window's language: the
 * English one stays the anchor both land on; a title already in Arabic, or one Labib doesn't know, is said as it is.
 */
export function navTitleWords(title: string, lang: Lang = getLocale()): string {
  const key = lang === 'ar' ? NAV_TITLES[title] : undefined;
  return key ? t(key) : title;
}
