/**
 * The phone's team screens without React (getstream.io/blog/build-grok-bot, the owner's model for the phone): the
 * Threads list, the Team grid, a bot's approval level, its plugins (the catalogue's skills, its apps), its routines
 * (taught ones and scheduled ones), hiring a bot from the catalogue, and "Teach as a routine".
 *
 * Everything runs on Labib's own backend and data model:
 * - a thread is a `Thread` of a bot (group threads stay in Groups);
 * - the approval level is the bot's permission mode (`Bot.modeId`): the computer's four choices, Ask first (`default`),
 *   Accept edits (`acceptEdits`), Auto (`auto`) and Full access (`bypassPermissions`), each on its engine's own ids;
 * - a plugin is one of the catalogue's skills on the bot (`skills.save`, named by its id, as hiring saves them), or one
 *   of the apps connected on the computer, on or off for the bot (`Bot.appsOff`);
 * - a routine the person teaches from a message is a skill (`routine-…`) the bot writes itself with its own
 *   `save_skill` tool: its description says when to run it, its body the steps, and the agent follows a skill whenever a
 *   prompt matches its description. Scheduled routines are the computer's `Routine`s (cron);
 * - hiring is the desktop's: `@labib/catalogue`'s starter, `pickStarter`, `hireDraft`, then `runHire` (all or nothing).
 */
import {
  DEFAULT_FACE, WEEKDAYS, categoryOf, hireDraft, initialHire, langFor, parseApp, pickStarter, planTeam, runHire, setApproval,
  skillDraft, skillSaveParams, starterCards,
  type Approval, type Catalogue, type Category, type FaceLine, type GatewayCall, type Hired, type Lang, type RoutineWhen,
  type StarterCard,
} from '@labib/catalogue';
import { cronToSpec, isDefaultThreadTitle } from '@appubot/chat-core';
import { engineName, fullAccessWarns } from '@labib/outward';
import { PERMISSION_CHOICES, engineModeId, permissionChoiceOf, providerBase, shownPreview, stripMarkdown, type Bot, type Group, type Message, type PermissionChoice, type Routine, type Skill, type Thread } from '@appubot/protocol';

/* ---------- threads ---------- */

export type Presence = 'working' | 'needs-you' | null;

export interface ThreadRow {
  thread: Thread;
  bot: Bot;
  /** the thread's own name, when it has one (not "New thread", not just the bot's name) */
  title: string;
  /** its latest words, plain */
  preview: string;
  presence: Presence;
  unread: boolean;
  /** the bot's current thread: what a message to the bot goes to */
  current: boolean;
  at: number;
}

const activeAt = (t: Thread): number => Math.max(t.updatedAt, t.lastActiveAt ?? 0);

/**
 * Every bot's threads, the latest first: where the person gives work, watches it and approves it. A room's threads are
 * the Groups tab's; a thread with nothing said in it yet is left out unless it is working.
 */
export function threadRows(
  threads: readonly Thread[], bots: readonly Bot[], o: { unread: Readonly<Record<string, true>>; waiting: ReadonlySet<string> },
): ThreadRow[] {
  const byId = new Map(bots.map((b) => [b.id, b]));
  const current = new Map<string, Thread>();
  for (const t of threads) {
    if (t.source === 'group' || t.source === 'channel') continue;
    const held = current.get(t.botId);
    if (!held || activeAt(t) > activeAt(held) || (activeAt(t) === activeAt(held) && t.createdAt > held.createdAt)) current.set(t.botId, t);
  }
  const rows: ThreadRow[] = [];
  for (const t of threads) {
    const bot = byId.get(t.botId);
    if (!bot || t.source === 'group') continue;
    const preview = stripMarkdown(shownPreview(t.lastMessagePreview) ?? '').replace(/\s+/g, ' ').trim();
    const presence: Presence = o.waiting.has(t.id) || t.status === 'waiting' ? 'needs-you' : t.status === 'running' ? 'working' : null;
    if (!preview && !presence) continue;
    const title = isDefaultThreadTitle(t.title) || t.title.trim() === bot.name ? '' : t.title.trim();
    rows.push({ thread: t, bot, title, preview, presence, unread: !!o.unread[t.id], current: current.get(t.botId)?.id === t.id, at: activeAt(t) });
  }
  return rows.sort((a, b) => b.at - a.at || (a.thread.id < b.thread.id ? -1 : 1));
}

/** "now", "5 min", "3 h", "2 d", else the date: how long ago, short (the words come from the caller). */
export function agoParts(ts: number, now = Date.now()): { unit: 'now' | 'min' | 'h' | 'd' | 'date'; n: number } {
  const s = Math.max(0, Math.round((now - ts) / 1000));
  if (s < 60) return { unit: 'now', n: 0 };
  const m = Math.floor(s / 60);
  if (m < 60) return { unit: 'min', n: m };
  const h = Math.floor(m / 60);
  if (h < 24) return { unit: 'h', n: h };
  const d = Math.floor(h / 24);
  return d < 7 ? { unit: 'd', n: d } : { unit: 'date', n: 0 };
}

/* ---------- the role line ---------- */

/**
 * What an agent or a team does, in a few words (wave 2 item 3, as the computer's sidebar has it): its role line, or,
 * until it has written one, the start of its job (its first five words, "…" when there is more); '' with neither.
 * The Team grid shows it under each agent's name, and the Groups tab under each team's, in place of the last message.
 */
export function roleLine(x: { role?: string; job?: string }): string {
  const role = x.role?.replace(/\s+/g, ' ').trim();
  if (role) return role;
  const words = (x.job ?? '').replace(/\s+/g, ' ').trim().split(' ').filter(Boolean);
  return words.length > 5 ? `${words.slice(0, 5).join(' ')}…` : words.join(' ');
}

/* ---------- the Team grid's pinned row ---------- */

/** tiles in a row of the Team grid */
export const TEAM_COLUMNS = 2;

/**
 * The Team grid split as the computer's sidebar is (the owner's call, 2026-11-30): the pinned bots on top (the pin is the
 * computer's, `Bot.pinned`), the Office manager first (`SystemInfo.officeManagerId`) and the others in the order they
 * were made, in rows of two, a short row centred; then every other bot as before.
 */
export function teamPinned<R extends { bot: Pick<Bot, 'id' | 'pinned'> }>(
  rows: readonly R[], managerId: string | undefined, perRow = TEAM_COLUMNS,
): { pinned: { tiles: R[]; centred: boolean }[]; rest: R[] } {
  const pins = rows.filter((r) => r.bot.pinned);
  const at = managerId ? pins.findIndex((r) => r.bot.id === managerId) : -1;
  const ordered = at > 0 ? [pins[at]!, ...pins.slice(0, at), ...pins.slice(at + 1)] : pins;
  const pinned: { tiles: R[]; centred: boolean }[] = [];
  for (let i = 0; i < ordered.length; i += perRow) {
    const tiles = ordered.slice(i, i + perRow);
    pinned.push({ tiles, centred: tiles.length < perRow });
  }
  return { pinned, rest: rows.filter((r) => !r.bot.pinned) };
}

/* ---------- approval level ---------- */

/**
 * How a bot runs: one of the four permission choices, as on the computer (protocol `PERMISSION_CHOICES`, stored as
 * Claude Code's ids): `default` (Ask first), `acceptEdits` (Accept edits), `auto` (Auto) or `bypassPermissions` (Full access).
 */
export type Level = PermissionChoice;
export const LEVELS: readonly Level[] = PERMISSION_CHOICES;

/**
 * A bot's level from its mode (any engine's id for a choice). No mode: the mode its engine starts on, Claude Code's
 * ask (Ask first) and Codex's auto review (Auto); any other agent ran on its own before it had a choice (the agent
 * runtime's `toOfferedMode`). A mode that is none of the four (an old plan) is moved to Auto on the computer.
 */
export function levelOf(bot: Pick<Bot, 'providerId' | 'modeId'>): Level {
  const choice = permissionChoiceOf(bot.modeId);
  if (choice) return choice;
  if (bot.modeId) return 'auto';
  const base = providerBase(bot.providerId);
  return base === 'claude-code' ? 'default' : 'auto';
}

/** The mode id for a level on the bot's agent: Codex's own ids, Claude Code's for every other (the core maps them). */
export function modeFor(level: Level, providerId: string): string {
  return engineModeId(providerId, level);
}

/** The New agent page's name for a level (`@labib/catalogue` `Approval`). */
const APPROVAL_OF: Record<Level, Approval> = { default: 'ask', acceptEdits: 'edits', auto: 'auto', bypassPermissions: 'full' };

/* ---------- hiring ---------- */

/** An agent engine a new bot can run on (`providers.list`). */
export interface Engine { id: string; installed: boolean; enabled: boolean; /** as the computer lists it */ name?: string }

/** The engine a hire starts on: the computer's default when it can run, else the first that can (the desktop's `defaultEngine`). */
export function engineFor(providers: readonly Engine[], defaultProviderId: string | undefined): string | undefined {
  const usable = providers.filter((p) => p.installed && p.enabled);
  return usable.find((p) => p.id === defaultProviderId)?.id ?? usable[0]?.id;
}

/**
 * The engine hiring `card` starts on, as `hireStarter` picks it: the starter's own Claude Code or Codex when this
 * computer can run it (`pickStarter`), else `engineFor`. The level's warning is about this engine.
 */
export function hireEngineOf(card: StarterCard, providers: readonly Engine[], defaultProviderId: string | undefined): string | undefined {
  const available = providers.filter((p) => p.installed && p.enabled).map((p) => p.id);
  return pickStarter(initialHire('en'), card, available).providerId ?? engineFor(providers, defaultProviderId);
}

/**
 * The warning under Full access for an engine whose terminal commands skip the countdown (Codex, Cursor, Grok,
 * Copilot, an agent the person added), with the engine's name when known; null when there is nothing to warn about
 * (it asks, its engine is held, or the engine isn't known yet).
 */
export function ownLevelWarning(level: Level, providerId: string | undefined, providers: readonly Engine[] = []): { engine?: string } | null {
  if (!fullAccessWarns(providerId, level === 'bypassPermissions')) return null;
  const engine = providers.find((p) => p.id === providerId)?.name || engineName(providerId);
  return engine ? { engine } : {};
}

export interface Hireable {
  card: StarterCard;
  /** a bot with this starter's name (in either language) is already on the team */
  hired: boolean;
}

/** The catalogue's starters to hire, in `lang`, each marked when a bot of that name is already on the team. */
export function hireables(c: Catalogue, lang: Lang, bots: readonly Pick<Bot, 'name'>[]): Hireable[] {
  const names = new Set(bots.map((b) => b.name.trim().toLowerCase()));
  return starterCards(c, lang).map((card) => {
    const entry = c.starters.find((e) => e.id === card.id);
    const all = Object.values(entry?.body.starter.faces ?? {}).map((f) => f!.name.trim().toLowerCase());
    return { card, hired: all.some((n) => names.has(n)) };
  });
}

/** No agent on the computer can run a new bot. */
export class NoEngine extends Error {
  constructor() { super('no agent engine can run a new bot'); this.name = 'NoEngine'; }
}

/**
 * Hire one starter as the desktop does from its new-agent page: the starter picked (its name, role, face, skills,
 * engine), the approval level chosen, the soul composed, then the bot and its skills made all or nothing.
 */
export async function hireStarter(o: {
  catalogue: Catalogue; starterId: string; lang: Lang; level: Level; call: GatewayCall;
  providers: readonly Engine[]; defaultProviderId: string | undefined;
}): Promise<Hired & { botId: string }> {
  const engine = engineFor(o.providers, o.defaultProviderId);
  if (!engine) throw new NoEngine();
  const card = starterCards(o.catalogue, o.lang).find((c) => c.id === o.starterId);
  if (!card) throw new Error(`the catalogue has no starter ${o.starterId}`);
  const available = o.providers.filter((p) => p.installed && p.enabled).map((p) => p.id);
  const page = setApproval(pickStarter(initialHire(o.lang), card, available), APPROVAL_OF[o.level]);
  const { bot } = hireDraft(page, o.catalogue, { availableProviders: available });
  const hired = await runHire({ bots: [bot], group: undefined }, o.call, engine);
  return { ...hired, botId: hired.botIds[bot.key]! };
}

/* ---------- teams (catalogue) ---------- */

export interface TeamMemberCard {
  name: string;
  role: string;
  face: FaceLine;
  skillsCount: number;
}

export interface TeamCard {
  id: string;
  lang: Lang;
  title: string;
  description: string;
  room: string | undefined;
  tags: string[];
  category: Category;
  members: TeamMemberCard[];
}

export interface HireableTeam {
  card: TeamCard;
  hired: boolean;
}

/** Catalogue teams in `lang`, each marked when its room (or all of its members) already exists. */
export function hireableTeams(
  c: Catalogue,
  lang: Lang,
  groups: readonly Pick<Group, 'name'>[],
  bots: readonly Pick<Bot, 'name'>[],
): HireableTeam[] {
  const groupNames = new Set(groups.map((g) => g.name.trim().toLowerCase()));
  const botNames = new Set(bots.map((b) => b.name.trim().toLowerCase()));
  return c.teams.map((entry) => {
    const l = langFor(entry, lang);
    const face = entry.body.team.faces[l]!;
    const members: TeamMemberCard[] = entry.body.team.agents.map((a, i) => ({
      name: face.agents[i]!.name,
      role: face.agents[i]!.role,
      face: a.face ?? DEFAULT_FACE,
      skillsCount: a.skills.length,
    }));
    const roomNames = Object.values(entry.body.team.faces)
      .map((f) => f?.room?.trim().toLowerCase())
      .filter((r): r is string => !!r);
    const hired = roomNames.length > 0
      ? roomNames.some((r) => groupNames.has(r))
      : members.every((m) => botNames.has(m.name.trim().toLowerCase()));
    return {
      card: {
        id: entry.id,
        lang: l,
        title: face.title,
        description: face.description,
        room: face.room,
        tags: [...entry.tags],
        category: categoryOf(entry.tags),
        members,
      },
      hired,
    };
  });
}

/** Hire a complete catalogue team (bots, their skills, knowledge, routines, and group room) all or nothing. */
export async function hireTeam(o: {
  catalogue: Catalogue; teamId: string; lang: Lang; level: Level; call: GatewayCall;
  providers: readonly Engine[]; defaultProviderId: string | undefined;
}): Promise<Hired & { groupId: string | undefined; firstBotId: string | undefined }> {
  const engine = engineFor(o.providers, o.defaultProviderId);
  if (!engine) throw new NoEngine();
  const entry = o.catalogue.teams.find((t) => t.id === o.teamId);
  if (!entry) throw new Error(`the catalogue has no team ${o.teamId}`);
  const available = o.providers.filter((p) => p.installed && p.enabled).map((p) => p.id);
  const plan = planTeam(o.catalogue, entry, langFor(entry, o.lang), { availableProviders: available });
  const bots = plan.bots.map((b) => ({
    ...b,
    create: { ...b.create, modeId: modeFor(o.level, b.providerId ?? engine) },
  }));
  const hired = await runHire({ bots, group: plan.group }, o.call, engine);
  return {
    ...hired,
    groupId: hired.groupId,
    firstBotId: bots[0] ? hired.botIds[bots[0].key] : undefined,
  };
}

/* ---------- plugins ---------- */

/** A routine taught as a skill: its name starts so (or teach mode wrote it). */
export const ROUTINE_PREFIX = 'routine-';
export const isRoutineSkill = (s: Pick<Skill, 'name' | 'source'>): boolean => s.name.startsWith(ROUTINE_PREFIX) || s.source === 'taught';

export interface Plugin {
  /** the skill's name on the bot (a catalogue skill's id) */
  id: string;
  title: string;
  description: string;
  tags: string[];
  /** on this bot now */
  added: boolean;
  /** one of the catalogue's (else a skill the bot or the person wrote) */
  catalogue: boolean;
}

/** The marketplace: every skill of the catalogue in `lang`, marked when the bot has it. */
export function marketplace(c: Catalogue, lang: Lang, botSkills: readonly Pick<Skill, 'name'>[]): Plugin[] {
  const have = new Set(botSkills.map((s) => s.name));
  return c.skills.map((e) => {
    const l = e.languages.includes(lang) ? lang : e.languages[0]!;
    const face = e.body.faces[l]!;
    return { id: e.id, title: face.title, description: face.content.description, tags: [...e.tags], added: have.has(e.id), catalogue: true };
  });
}

/** The marketplace's shelves: its skills' tags, the most used first. */
export function shelves(plugins: readonly Plugin[]): string[] {
  const count = new Map<string, number>();
  for (const p of plugins) for (const t of p.tags) count.set(t, (count.get(t) ?? 0) + 1);
  return [...count.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([t]) => t);
}

/** The plugins a bot has: the catalogue's skills by their title, then the other skills it has (routines apart). */
export function pluginsOf(c: Catalogue | undefined, lang: Lang, botSkills: readonly Skill[]): Plugin[] {
  const known = new Map((c ? marketplace(c, lang, botSkills) : []).map((p) => [p.id, p]));
  return botSkills.filter((s) => !isRoutineSkill(s)).map((s) => known.get(s.name) ?? {
    id: s.name, title: s.name.replace(/-/g, ' '), description: s.description, tags: [], added: true, catalogue: false,
  });
}

/** `skills.save` for one of the catalogue's skills on a bot (what hiring saves for a starter's skills). */
export const addPluginParams = (c: Catalogue, botId: string, skillId: string, lang: Lang) => skillSaveParams(botId, skillDraft(c, skillId, lang));

/** The bot's apps list once one app is switched on or off for it. */
export function appsOffWith(appsOff: readonly string[], slug: string, on: boolean): string[] {
  const rest = appsOff.filter((s) => s !== slug);
  return on ? rest : [...rest, slug];
}

/* ---------- a brief (the marketplace: what a skill or a ready agent is) ---------- */

/** Words by key (the screen's `t`), and a plural by key and count (its `tn`). */
type Say = (key: string, params?: Record<string, string | number>) => string;
type SayN = (key: string, count: number) => string;

/** A ready agent's routine schedule in the person's words: "Every Sunday at 09:00", "When you ask". */
export function whenWords(w: RoutineWhen, t: Say, tn: SayN): string {
  switch (w.kind) {
    case 'daily': return t('when.daily', { time: w.time });
    case 'workdays': return t('when.workdays', { time: w.time });
    case 'weekly': return t('when.weekly', { day: t('when.dayNames').split(',')[WEEKDAYS.indexOf(w.day)] ?? w.day, time: w.time });
    case 'monthly': return t('when.monthly', { day: w.day, time: w.time });
    case 'every': return tn('when.every', w.hours);
    case 'request': return t('when.request');
  }
}

/** An app or site a ready agent connects to, by its name ("Google Calendar", "X in your browser"); else its slug or domain. */
export function appWords(app: string, t: Say): string {
  const known = (key: string): string | undefined => { const said = t(key); return said === key ? undefined : said; };
  const need = parseApp(app);
  if (!need) return app;
  if (need.kind === 'site') return t('brief.site', { name: known(`app.site.${need.domain}`) ?? need.domain });
  return known(`app.name.${need.slug}`) ?? need.slug.replace(/_direct$/, '').replace(/^./, (c) => c.toUpperCase());
}

/* ---------- routines ---------- */

export interface RoutineRow {
  id: string;
  kind: 'taught' | 'scheduled';
  name: string;
  /** taught: when it runs (its description); scheduled: what it sends */
  detail: string;
  /** scheduled ones */
  routine?: Routine;
}

/** A taught routine's name as the person reads it: `routine-weekly-report` reads "Weekly report". */
export function routineTitle(name: string): string {
  const words = name.replace(new RegExp(`^${ROUTINE_PREFIX}`), '').replace(/-/g, ' ').trim();
  return words ? words[0]!.toUpperCase() + words.slice(1) : name;
}

/** A bot's routines: the ones taught (skills) first, then the scheduled ones. */
export function routineRows(botId: string, skills: readonly Skill[], routines: readonly Routine[]): RoutineRow[] {
  const taught = skills.filter(isRoutineSkill).map((s): RoutineRow => ({
    id: `skill:${s.name}`, kind: 'taught', name: routineTitle(s.name), detail: s.description.replace(/^(Routine|روتين)\s*[:：]\s*/i, '').trim(),
  }));
  const scheduled = routines.filter((r) => r.botId === botId).map((r): RoutineRow => ({ id: `routine:${r.id}`, kind: 'scheduled', name: r.name, detail: r.prompt, routine: r }));
  return [...taught, ...scheduled];
}

/** A schedule in a few words, from the caller's words for each kind (`{time}`, `{days}`, `{day}`). */
export function scheduleWords(cron: string, w: { hourly: string; daily: string; weekdays: string; days: string; monthly: string; custom: string }, dayNames: readonly string[]): string {
  const spec = cronToSpec(cron);
  const time = 'hour' in spec ? `${String(spec.hour).padStart(2, '0')}:${String(spec.minute).padStart(2, '0')}` : '';
  switch (spec.kind) {
    case 'hourly': return w.hourly.replace('{time}', `:${String(spec.minute).padStart(2, '0')}`);
    case 'daily': return w.daily.replace('{time}', time);
    case 'weekdays': return w.weekdays.replace('{time}', time);
    case 'days': return w.days.replace('{days}', spec.days.map((d) => dayNames[d] ?? String(d)).join('، ')).replace('{time}', time);
    case 'monthly': return w.monthly.replace('{day}', String(spec.day)).replace('{time}', time);
    case 'custom': return w.custom.replace('{cron}', spec.cron);
  }
}

/* ---------- teach as a routine ---------- */

/** The words of a message, plain (its text parts). */
export function messageWords(m: Pick<Message, 'parts'>): string {
  return m.parts.map((p) => (p.type === 'text' ? p.text : '')).join('\n').trim();
}

/** The person's request a long-pressed message belongs to: that message when it is theirs, else the last of theirs before it. */
export function requestFor(messages: readonly Message[], messageId: string): Message | undefined {
  const at = messages.findIndex((m) => m.id === messageId);
  if (at < 0) return undefined;
  for (let i = at; i >= 0; i--) if (messages[i]!.role === 'user' && messages[i]!.via !== 'routine') return messages[i];
  return undefined;
}

const clip = (s: string, n: number): string => {
  const one = s.replace(/\s+/g, ' ').trim();
  if (one.length <= n) return one;
  const cut = one.slice(0, n - 1);
  const space = cut.lastIndexOf(' ');
  return `${(space > n / 2 ? cut.slice(0, space) : cut).trimEnd()}…`;
};

/** A routine's skill name from what the person called it: `routine-` and a slug of its Latin words, else of the time. */
export function routineSlug(name: string, now = Date.now()): string {
  const words = name.normalize('NFKD').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 32).replace(/-+$/, '');
  return `${ROUTINE_PREFIX}${words.length >= 2 ? words : now.toString(36)}`;
}

export interface TeachDraft {
  /** what the person calls it */
  name: string;
  /** when it should run: the request it came from */
  trigger: string;
}

/** What the teach sheet starts with, from the long-pressed message. */
export function teachDraft(messages: readonly Message[], messageId: string): TeachDraft {
  const req = requestFor(messages, messageId);
  const words = req ? messageWords(req) : '';
  return { name: clip(words, 40), trigger: clip(words, 160) };
}

/**
 * What the phone sends the bot to teach it a routine: read the conversation up to the message, write the workflow as a
 * trigger and ordered steps, and keep it with `save_skill` under `skill` so a later prompt that matches runs it.
 */
export function teachPrompt(lang: Lang, d: TeachDraft & { skill: string; upTo: string }): string {
  const upTo = clip(d.upTo, 200);
  const trigger = clip(d.trigger, 200);
  if (lang === 'ar') {
    return [
      `علّم نفسك هذا كروتين اسمه «${d.name.trim()}».`,
      `اقرأ محادثتنا حتى هذه الرسالة: «${upTo}»، ولخّص ما فعلناه في سير عمل: متى يُشغَّل (المُشغِّل)، ثم الخطوات بالترتيب.`,
      `المُشغِّل: ${trigger}`,
      `احفظه بأداة save_skill باسم ${d.skill}، ووصفه يبدأ بـ «روتين: » ثم المُشغِّل، ثم قل لي في سطر واحد ما حفظته. ومن الآن، كلما طابق طلبٌ هذا المُشغِّل فاتبع هذه الخطوات.`,
    ].join('\n');
  }
  return [
    `Teach yourself this as a routine called “${d.name.trim()}”.`,
    `Read our conversation up to this message: “${upTo}”, and turn what we did into a workflow: when to run it (the trigger), then the steps in order.`,
    `Trigger: ${trigger}`,
    `Save it with your save_skill tool as ${d.skill}, its description starting “Routine: ” and then the trigger, then tell me in one line what you saved. From now on, when a prompt matches that trigger, follow those steps.`,
  ].join('\n');
}
