/**
 * What the core and the agents send in English, said in the window's language on AppuBot's own screens (strings in
 * ./strings.ts). English is returned exactly as it came; in Arabic each known word is said by its key, and something
 * Labib doesn't know yet (an agent's own mode or effort, a tool's own sentence) keeps the agent's word, or, where a
 * plain Arabic word always fits (a step the bot is on), says that instead of English.
 */
import { getLocale, t } from '@appubot/chat-core';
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
