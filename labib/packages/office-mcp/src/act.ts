/**
 * What the Office manager does. Everything that changes something is a card the person accepts first (`askPerson`),
 * and applies with the core's own services only after "Allow". What is not here is as deliberate as what is: no way to
 * answer a request, to accept a card, to read a key, or to turn on Full access.
 */
import { currentChat, type MethodParams } from '@appubot/protocol';
import { HireFailed, descriptionOf, langFor, planTeam, runHire, titleOf, type Catalogue, type GatewayCall, type Lang } from '@labib/catalogue';
import { askPerson, managerName, refusal } from './cards';
import { CARD_TEXT } from './cardText';
import { officeLang } from './manager';
import { findBot, modeWord, type ModeWord } from './read';
import { fence, hasHiddenChars, redact, clip, plain } from './redact';
import { SETTING_KEYS, isSettingKey, type SettingDef } from './settings';
import type { CallerContext, OfficeCore } from './core';
import type { SafetyArea } from './spec';
import { whenOf } from '@labib/tasks/bridge';

type Args = Record<string, unknown>;
const str = (v: unknown): string => (typeof v === 'string' ? v : '');

/* ------------------------------------------------------------------ talking */

const REPLY_CHARS = 6000;

/**
 * Says something to any bot and, with `wait`, holds for its reply (at most `waitMs`). AppuBot's own `message_bot` path
 * does the sending (its hop limit and its rule against answering a bot that waits for you both apply).
 */
export async function message(core: OfficeCore, a: CallerContext, args: Args, waitMs: number): Promise<string> {
  const to = findBot(core.s, str(args.bot));
  const text = str(args.text);
  if (args.wait === false) {
    const r = await core.s.agentBridge.messageBot(a, { bot: to.id, text, wait: false });
    return fence('reply', JSON.stringify({ state: 'sent', from: to.name, conversation: r.threadId, note: `Its reply will be in that conversation: office_read gets it later.` }, null, 2));
  }
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<'timeout'>((resolve) => { timer = setTimeout(() => resolve('timeout'), waitMs); });
  const sending = core.s.agentBridge.messageBot(a, { bot: to.id, text, wait: true });
  // when we stop waiting, a later failure of the send is not ours to report
  sending.catch(() => undefined);
  const r = await Promise.race([sending, timeout]).finally(() => clearTimeout(timer));
  if (r === 'timeout' || r.timedOut) {
    const chat = currentChat(core.s.threads.list({ botId: to.id, limit: 100_000 }), to.id);
    return fence('reply', JSON.stringify({ state: 'still_running', from: to.name, ...(chat ? { conversation: chat.id } : {}), note: 'It is still working: its reply will stay in its chat and office_read gets it later.' }, null, 2));
  }
  if (r.later) return fence('reply', JSON.stringify({ state: 'waiting', from: to.name, conversation: r.threadId, note: 'As many agents work on this cloud computer now as the plan allows, you among them. It starts when one finishes and its answer comes to you here by itself: tell the person you are waiting for it, and end your turn.' }, null, 2));
  if (r.reply === '(stopped before answering)') return fence('reply', JSON.stringify({ state: 'stopped', from: to.name, conversation: r.threadId }, null, 2));
  return fence('reply', JSON.stringify({ state: 'answered', from: to.name, conversation: r.threadId, reply: clip(redact(plain(r.reply ?? '')), REPLY_CHARS) }, null, 2));
}

/** Shows the person a text as the manager's own message in the chat its turn runs in (no turn of its own is started). */
export function present(core: OfficeCore, a: CallerContext, markdown: string): string {
  const text = markdown.trim();
  if (!text) throw new Error('There is nothing to show.');
  if (hasHiddenChars(text)) throw new Error('That text holds hidden or direction-changing characters. Leave them out and show it again.');
  core.s.chat.appendPart(a.threadId, { type: 'text', text, said: true });
  return 'Shown in the chat.';
}

/* ----------------------------------------------------------------- settings */

export function settingList(core: OfficeCore): string {
  const s = core.s.settings.get();
  const rows = Object.entries(SETTING_KEYS).map(([key, def]) => ({ key, now: def.current(s), what: def.describe }));
  return fence('settings', JSON.stringify(rows, null, 2));
}

export async function settingSuggest(core: OfficeCore, a: CallerContext, args: Args): Promise<string> {
  const key = str(args.key);
  if (!isSettingKey(key)) {
    throw new Error(`"${key}" is not a preference you may suggest. setting_list names them; approval modes are safety_mode, and keys, the vault, addresses and the phone link are the person's own.`);
  }
  const def = SETTING_KEYS[key];
  const settings = core.s.settings.get();
  const { shown, patch } = def.parse(args.value, { providers: core.s.providers.list() });
  const was = def.current(settings);
  if (was === shown) return `${key} is already ${shown}.`;
  const lang = officeLang(core);
  const say = CARD_TEXT[lang];
  const ar = def.ar as SettingDef['ar'];
  const word = (v: string) => (lang === 'ar' ? ar.words?.[v] ?? v : v);
  const d = await askPerson(core, a, say.setting(managerName(core, a, lang)), [say.settingLine(lang === 'ar' ? ar.label : key, word(shown), word(was)), '', lang === 'ar' ? ar.describe : def.describe]);
  if (d !== 'allowed') return refusal(d, key);
  core.s.settings.update(patch);
  return `Done: ${key} is now ${shown}.`;
}

/* ------------------------------------------------------------------- safety */

/** The four approval modes by their names in the app. */
const MODE_NAME: Record<ModeWord, string> = { 'ask-first': 'Ask first', 'accept-edits': 'Accept edits', auto: 'Auto', 'full-access': 'Full access' };

/** Words that mean "no questions asked": never suggested, whatever the person's wording. */
const FULL_ACCESS_WORDS = /bypass|full|yolo|danger|unrestrict|allow[\s_-]?all|skip|never[\s_-]?ask|no[\s_-]?ask/i;

export function safetyList(core: OfficeCore): string {
  const s = core.s.settings.get();
  return fence('safety', JSON.stringify({
    bots: core.s.bots.list().map((b) => ({ id: b.id, name: b.name, engine: b.providerId, approval_mode: modeWord(b.providerId, b.modeId) })),
    new_bots_start_with: modeWord(s.defaultProviderId, s.defaultModeId),
    modes: {
      'ask-first': 'Ask first: asks the person before it changes files or runs commands',
      'accept-edits': 'Accept edits: changes files freely, asks before anything else',
      auto: 'Auto: goes ahead with safe actions on its own and asks the person about the rest',
      'full-access': 'Full access: runs everything without asking (only the person turns it on)',
    },
  }, null, 2));
}

export async function safetyMode(core: OfficeCore, a: CallerContext, args: Args): Promise<string> {
  const mode = str(args.mode).trim().toLowerCase();
  if (FULL_ACCESS_WORDS.test(mode)) throw new Error('Full access is only ever turned on by the person themselves, in the agent\'s settings. The only mode you can suggest is "auto" (Auto), for a bot on Full access.');
  if (!['auto', 'approve for me', 'approve-for-me'].includes(mode)) throw new Error('The only approval mode you can suggest is "auto" (Auto), for a bot on Full access.');
  const who = str(args.bot).trim();
  const lang = officeLang(core);
  const say = CARD_TEXT[lang];
  const proposer = managerName(core, a, lang);
  if (['default', 'new bots', 'defaults'].includes(who.toLowerCase())) {
    const s = core.s.settings.get();
    const was = modeWord(s.defaultProviderId, s.defaultModeId);
    // only Full access is made safer: Ask first and Accept edits are not moved to Auto
    if (was !== 'full-access') return `New bots already start on ${MODE_NAME[was]}: not Full access, so there is nothing to make safer.`;
    const d = await askPerson(core, a, say.safety(proposer), [say.newBotsAuto]);
    if (d !== 'allowed') return refusal(d, "the mode new bots start on");
    core.s.settings.update({ defaultModeId: 'auto' });
    return 'Done: new bots start on Auto.';
  }
  const bot = findBot(core.s, who);
  const was = modeWord(bot.providerId, bot.modeId);
  if (was !== 'full-access') return `${bot.name} is already on ${MODE_NAME[was]}: not Full access, so there is nothing to make safer.`;
  const d = await askPerson(core, a, say.safety(proposer), [say.botAuto(bot.name)]);
  if (d !== 'allowed') return refusal(d, `${bot.name}'s approval mode`);
  // the bot may have been deleted while the card waited: a stale card changes nothing
  if (!core.s.bots.get(bot.id)) return `${bot.name} is gone: nothing was changed.`;
  core.s.bots.update(bot.id, { modeId: 'auto' });
  return `Done: ${bot.name} is on Auto.`;
}

/** the page's name in the manager's answer (its card names it in the person's language) */
const PAGES: Record<SafetyArea, string> = CARD_TEXT.en.pages;

export async function safetyOpen(core: OfficeCore, a: CallerContext, area: SafetyArea): Promise<string> {
  const say = CARD_TEXT[officeLang(core)];
  const d = await askPerson(core, a, say.openPage(managerName(core, a)), [`• ${say.pages[area]}`, '', say.openPageNote]);
  if (d !== 'allowed') return refusal(d, 'the page');
  core.deps.showApp?.(a.threadId);
  return `The person agreed: Labib is in front. Tell them to open Settings, ${PAGES[area]}. You cannot type or see anything there: it is theirs.`;
}

/* ------------------------------------------------------------------- hiring */

export type CatalogueLoader = () => Catalogue;

export function catalogueTeams(core: OfficeCore, load: CatalogueLoader): string {
  const lang = officeLang(core);
  const c = load();
  return fence('teams', JSON.stringify(c.teams.map((t) => ({ id: t.id, title: titleOf(t, lang), for: descriptionOf(t, lang), languages: t.languages })), null, 2));
}

/** The core's own services as the gateway calls hiring makes (`runHire`'s `GatewayCall`), with no gateway between. */
function hireCall(core: OfficeCore): GatewayCall {
  return (async (method: string, params: unknown) => {
    switch (method) {
      case 'bots.create': { const { greet: _greet, ...fields } = params as MethodParams<'bots.create'>; return core.s.bots.create(fields); }
      case 'skills.save': { const p = params as MethodParams<'skills.save'>; return core.s.skills.save(p.botId, p.name, p.description ?? '', p.body); }
      case 'groups.create': return core.s.groups.create(params as MethodParams<'groups.create'>);
      case 'bots.delete': { const p = params as MethodParams<'bots.delete'>; return core.s.bots.delete(p.id, p.deleteWorkspace ?? false); }
      case 'groups.delete': return core.s.groups.delete((params as MethodParams<'groups.delete'>).id);
      // a ready agent's parts: what it starts knowing goes into its memory, and its scheduled routines are made
      case 'bots.memory.get': return core.s.bots.getMemory((params as MethodParams<'bots.memory.get'>).id);
      case 'bots.memory.set': { const p = params as MethodParams<'bots.memory.set'>; return core.s.bots.setMemory(p.id, p.memory); }
      case 'routines.create': return core.s.routines.create(params as MethodParams<'routines.create'>);
      default: throw new Error(`hiring does not use ${method}`);
    }
  }) as GatewayCall;
}

export async function hireTeam(core: OfficeCore, a: CallerContext, args: Args, load: CatalogueLoader): Promise<string> {
  const c = load();
  const want = str(args.team).trim().toLowerCase();
  const entry = c.teams.find((t) => t.id.toLowerCase() === want) ?? c.teams.find((t) => t.id.toLowerCase().startsWith(want));
  if (!entry) throw new Error(`No team "${str(args.team)}". catalogue_teams lists them.`);
  const lang: Lang = langFor(entry, args.lang === 'ar' || args.lang === 'en' ? args.lang : officeLang(core));
  const available = core.s.providers.list().filter((p) => p.installed && p.enabled).map((p) => p.id);
  const plan = planTeam(c, entry, lang, { availableProviders: available });
  const lines = [
    `• ${plan.title}`, `  ${plan.description}`, '',
    ...plan.bots.map((b) => `• ${b.name}: ${b.role}${b.skills.length ? ` (${b.skills.map((s) => s.id).join(', ')})` : ''}`),
    ...(plan.group ? ['', CARD_TEXT[officeLang(core)].room(plan.group.name)] : []),
  ];
  const d = await askPerson(core, a, CARD_TEXT[officeLang(core)].hire(managerName(core, a)), lines);
  if (d !== 'allowed') return refusal(d, 'the team');
  try {
    const hired = await runHire({ bots: plan.bots, group: plan.group }, hireCall(core), core.s.settings.get().defaultProviderId);
    const names = plan.bots.map((b) => `${b.name} (${hired.botIds[b.key]})`);
    return `Hired ${plan.title}: ${names.join(', ')}${hired.groupId ? `. The room is ${plan.group?.name} (${hired.groupId}).` : '.'}`;
  } catch (e) {
    if (e instanceof HireFailed) {
      return `Hiring failed at ${e.step} and what was made has been taken back${e.leftover.length ? ` (except: ${e.leftover.join(', ')})` : ''}: ${e.message}`;
    }
    throw e;
  }
}

/* --------------------------------------------------------- bots and routines */

/** A new bot: AppuBot's own card (`create_bot`'s) shows it, and nothing is made until the person allows it. */
export async function createBot(core: OfficeCore, a: CallerContext, args: Args): Promise<string> {
  const r = await core.s.agentBridge.createBot(a, {
    name: str(args.name),
    ...(typeof args.job === 'string' ? { job: args.job } : {}),
    ...(typeof args.instructions === 'string' ? { instructions: args.instructions } : {}),
    ...(typeof args.agent_id === 'string' ? { providerId: args.agent_id } : {}),
    ...(typeof args.computer_use === 'boolean' ? { computerUse: args.computer_use } : {}),
  });
  return `Made ${r.bot.name} (${r.bot.id}).`;
}

/** A routine for any bot: AppuBot's own card (`create_routine`'s), with the schedule the person may adjust. */
export async function createRoutine(core: OfficeCore, a: CallerContext, args: Args): Promise<string> {
  const bot = findBot(core.s, str(args.bot));
  const r = await core.s.agentBridge.createRoutine(a, {
    botId: bot.id, name: str(args.name), prompt: str(args.prompt), schedule: str(args.schedule),
    ...(args.deliver_to === 'thread' || args.deliver_to === 'notify' ? { deliverTo: args.deliver_to } : {}),
  });
  return `Made the routine "${r.name}" for ${bot.name} (${r.id}): ${r.when}.`;
}

/** Changes to one bot, every one of them on a card (AppuBot's own `update_bot` cards only the ones that grant power). */
export async function updateBot(core: OfficeCore, a: CallerContext, args: Args): Promise<string> {
  const bot = findBot(core.s, str(args.bot));
  const patch: MethodParams<'bots.update'>['patch'] = {};
  const rows: string[] = [];
  const say = CARD_TEXT[officeLang(core)];
  const none = (t: string | undefined) => t?.trim() || say.none;
  if (typeof args.name === 'string' && args.name.trim() && args.name.trim() !== bot.name) {
    // Labib's own agent keeps its name (item 49): only the Office manager calls these tools, so the caller is that bot
    if (bot.id === a.botId) throw new Error('Your name is Labib’s own and stays as it is: nothing was changed.');
    patch.name = args.name.trim(); rows.push(say.rows.name(patch.name, bot.name));
  }
  if (typeof args.job === 'string' && args.job !== bot.job) { patch.job = args.job; rows.push(say.rows.job(none(args.job), none(bot.job))); }
  if (typeof args.instructions === 'string' && args.instructions !== bot.instructions) { patch.instructions = args.instructions; rows.push(say.rows.instructions(none(args.instructions), none(bot.instructions))); }
  if (typeof args.color === 'string' && args.color !== bot.color) { patch.color = args.color; rows.push(say.rows.color(args.color, bot.color)); }
  if (typeof args.pinned === 'boolean' && args.pinned !== bot.pinned) { patch.pinned = args.pinned; rows.push(say.pinned(args.pinned)); }
  const chat = currentChat(core.s.threads.list({ botId: bot.id, limit: 100_000 }), bot.id);
  if (typeof args.effort === 'string' && args.effort !== bot.effort) {
    const efforts = chat?.efforts ?? [];
    if (efforts.length && !efforts.some((e) => e.id === args.effort)) throw new Error(`No effort "${args.effort}". Efforts: ${efforts.map((e) => e.id).join(', ')}`);
    patch.effort = args.effort; rows.push(say.rows.effort(args.effort, bot.effort));
  }
  if (typeof args.model_id === 'string' && args.model_id !== (bot.modelId ?? '')) {
    const models = chat?.models ?? [];
    if (args.model_id && !models.some((m) => m.id === args.model_id)) {
      throw new Error(models.length ? `${bot.name}'s engine has no model "${args.model_id}". Its models: ${models.map((m) => m.id).join(', ')}` : `${bot.name}'s engine has not listed its models yet`);
    }
    patch.modelId = args.model_id; rows.push(say.rows.model(args.model_id || `(${say.engineOwn})`, bot.modelId ?? say.engineOwn));
  }
  if (!rows.length) return `Nothing to change for ${bot.name}.`;
  const d = await askPerson(core, a, say.change(managerName(core, a), bot.name), rows.map((r) => clip(r, 600)));
  if (d !== 'allowed') return refusal(d, bot.name);
  if (!core.s.bots.get(bot.id)) return `${bot.name} is gone: nothing was changed.`;
  core.s.bots.update(bot.id, patch);
  return `Done: ${bot.name} changed (${Object.keys(patch).join(', ')}).`;
}


/* ------------------------------------------------------------------ My tasks */

/** the core's tasks, or why there are none (a computer without My tasks) */
function tasksOf(core: OfficeCore): NonNullable<OfficeCore['s']['tasks']> {
  if (!core.s.tasks) throw new Error('My tasks aren’t on this computer.');
  return core.s.tasks;
}

/** The person's My tasks as data: what the bots wrote in them is fenced like any other words from elsewhere. */
export function tasksList(core: OfficeCore, a: CallerContext, done: boolean): string {
  const items = tasksOf(core).list({ dismissed: false }, { role: 'agent', agent: a }).items.filter((t) => done || t.status !== 'done');
  const botName = (id?: string) => (id ? core.s.bots.get(id)?.name ?? id : undefined);
  const rows = items.map((t) => ({
    id: t.id,
    title: clip(redact(plain(t.title)), 300),
    state: t.status,
    priority: t.priority,
    ...(t.due ? { due: t.due } : {}),
    ...(t.time ? { time: t.time } : {}),
    ...(t.duration ? { minutes: t.duration } : {}),
    assignedTo: t.assignee.kind === 'bot' ? `bot: ${botName(t.assignee.id)}` : 'the person',
    ...(t.team ? { team: t.team } : {}),
    ...(t.parentId ? { subtaskOf: t.parentId } : {}),
    ...(t.blockedBy.length ? { waitsOn: t.blockedBy } : {}),
    ...(t.source.kind === 'bot' ? { capturedBy: botName(t.source.id), kept: t.review === 'kept' } : {}),
  }));
  return fence('tasks', JSON.stringify({ count: rows.length, tasks: rows }, null, 2));
}

/** A task for the person from a conversation, with the priority and day the manager suggests (decision 4). */
export function taskCapture(core: OfficeCore, a: CallerContext, args: Args): string {
  const title = str(args.title).trim();
  if (hasHiddenChars(title) || hasHiddenChars(str(args.notes))) throw new Error('The task has hidden or direction-changing characters.');
  const t = tasksOf(core).add({
    title,
    ...(str(args.notes) ? { notes: str(args.notes) } : {}),
    ...(args.priority ? { priority: args.priority as 'urgent' | 'high' | 'normal' | 'low' } : {}),
    ...(str(args.due) ? { due: str(args.due) } : {}),
    ...whenOf({
      ...(str(args.time) ? { time: str(args.time) } : {}),
      ...(typeof args.minutes === 'number' ? { minutes: args.minutes } : {}),
      ...(str(args.end) ? { end: str(args.end) } : {}),
    }) as { time?: string; duration?: number },
  }, { role: 'agent', agent: a });
  const at = t.due ? `, due ${t.due}${t.time ? ` at ${t.time}${t.duration ? ` for ${t.duration} min` : ''}` : ''}` : '';
  return `Added to the person's My tasks as captured by you (${t.id}), priority ${t.priority}${at} as your suggestion. They keep or dismiss it; tell them in your reply.`;
}
