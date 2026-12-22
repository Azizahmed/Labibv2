/**
 * Learning from conversations in the main process (`CoreDeps.learning`, from `@labib/wiring/main`).
 *
 * It watches the chats through the core's own services: each finished turn and each reaction is read for signals
 * (signals.ts). A chat with one waits until it has been quiet (limits.ts), then one reflection runs on the bot's own
 * agent in a session of its own with no tools (runner.ts), over the chat's newest stretch with secrets hidden
 * (reflect.ts). It finds at most three lessons, none the memory already says, none holding a secret. What the person
 * stated themselves goes into the bot's memory, with a quiet line in the chat and Undo (a `system` part with `learned`).
 * What the bot worked out on its own, and every skill (one it saves itself with `save_skill` too, unless the person
 * taught it), waits: the line then has Keep, Edit and Discard, and nothing is written before Keep. Nothing of it is a
 * turn: the chat's own agent and session are never touched.
 *
 * It also counts how often each bot is corrected (corrections.ts), from the chats as they are: nothing of that is kept.
 *
 * Each bot has its switch, and there is one for every bot (Settings › Instructions); both live in `learning.json`.
 */
import { join } from 'node:path';
import { mkdirSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { APPUBOT_AI_PROVIDER_ID, type Bot, type LearnedItem as WireItem, type LearningState, type Message, type MethodParams, type MethodResult, type Part, type Thread } from '@appubot/protocol';
import { cleanEntry, entryKey, transcriptText, MEMORY_ENTRY_MAX } from '@appubot/chat-core';
import type { CreateSessionOptions, PromptBlock, PromptResult, SessionInfo, TurnOp } from '@appubot/agent-runtime';
import { WEEKS, WEEK_MS, byWeek, countRequests, type CorrectionWeek, type CountedMessage, type CountedRequest } from './corrections';
import { DEFAULT_LIMITS, Pending, mayReflect, recordReflection, type Limits } from './limits';
import { keepLessons, lessonText, parseReflection, reflectionPrompt, skillBody, trueQuote, windowText, type Lesson } from './reflect';
import { sidePrompt, type SideAnswer, type SideRequest } from './runner';
import { secretIn, secretInSteps } from './secrets';
import { isNegativeReaction, turnSignals, type MessageView, type Signal } from './signals';
import { LearningStore, type LearnedItem, type SkillText } from './store';
import { clip, oneLine } from './text';

/** What learning needs of the core (`CoreCtx` has all of it): kept to the few calls it makes. */
export interface LearningCore {
  paths: { dataDir: string; agentDir?: string };
  log: { info(msg: string, ...a: unknown[]): void; warn(msg: string, ...a: unknown[]): void };
  bus: { on(fn: (e: { event: string; payload: unknown }) => void): () => void };
  runtime: {
    createSession(opts: CreateSessionOptions): Promise<SessionInfo>;
    prompt(sessionId: string, blocks: PromptBlock[]): Promise<PromptResult>;
    setModel(sessionId: string, modelId: string): Promise<SessionInfo>;
    cancel(sessionId: string): Promise<void>;
    closeSession(sessionId: string): Promise<void>;
  };
  s: {
    chat: {
      onTurnCompleted(fn: (e: { threadId: string; message: Message; status: string }) => void): () => void;
      listenSession(sessionId: string, fn: (op: TurnOp) => void): () => void;
      isBusy(threadId: string): boolean;
      appendPart(threadId: string, part: Part): { messageId: string; partIndex: number };
      updatePart(threadId: string, messageId: string, partIndex: number, part: Part): void;
    };
    threads: {
      get(id: string): Thread | undefined;
      list(o?: { botId?: string; limit?: number }): Thread[];
      messages(id: string, o?: { before?: number; limit?: number }): Message[];
      findMessage(threadId: string, messageId: string): Message | undefined;
      appendPart(threadId: string, messageId: string, part: Part): { partIndex: number };
    };
    bots: {
      get(id: string): Bot | undefined;
      getMemory(id: string): { memory: string };
      setMemory(id: string, memory: string): unknown;
      remember(id: string, text: string): { added: boolean };
    };
    skills: {
      list(botId?: string): { name: string }[];
      get(botId: string, name: string): { description: string; body?: string };
      save(botId: string, name: string, description: string, body: string): unknown;
      delete(botId: string, name: string): unknown;
    };
    logins: { scopeOfBot(bot: Pick<Bot, 'memberId'>): string; loginEnv(scope: string): { loginHome?: string; loginScope?: string } };
    vault: {
      list(scope?: string): { items: { id: string; secrets: string[] }[] };
      reveal(id: string, field: 'password' | 'number' | 'cvc' | 'key', scope?: string): { value: string };
    };
  };
}

/** what the core reads and writes the switches and lessons through, when one Labib is on several computers */
export interface SyncedLearning {
  read(): Map<string, Record<string, unknown>>;
  get(k: string): Record<string, unknown> | undefined;
  write(changed: ReadonlyMap<string, Record<string, unknown> | undefined>): void;
  onWrite: ((k?: string) => void) | null;
}

export interface LearningHostApi {
  synced: SyncedLearning;
  get(p: MethodParams<'learning.get'>): MethodResult<'learning.get'>;
  update(p: MethodParams<'learning.update'>): MethodResult<'learning.update'>;
  undo(id: string): MethodResult<'learning.undo'>;
  /** a waiting lesson is written (`text`: in the person's own wording; a skill's: its steps) */
  keep(id: string, text?: string): MethodResult<'learning.keep'>;
  /** a waiting lesson is turned down: never suggested again */
  discard(id: string): MethodResult<'learning.discard'>;
  /** a skill the bot wants to save waits for the person (`saved`: it is there already, word for word) */
  propose(p: { botId: string; threadId: string; name: string; description: string; body: string }): 'waiting' | 'saved';
  /** whose lesson it is (memberAccess.ts) */
  botOf(id: string): string | undefined;
  stop(): void;
  /** for tests: reflect now on every chat that waits, whatever its quiet (the budget still holds) */
  flush(): Promise<void>;
  /** a reflection running now, and when the next one is due (labib/packages/hibernate stays awake for them) */
  activity(): { running: boolean; nextAt?: number };
}

export interface LearningOptions {
  limits?: Partial<Limits>;
  now?: () => number;
  /** how long a reflection may take before it is given up */
  timeoutMs?: number;
  /** what runs the reflection (tests may swap it; default: a side session on the bot's agent) */
  run?: (core: LearningCore, r: SideRequest) => Promise<SideAnswer>;
  /** whether the bots work on this computer now: where they don't (Labib's home is elsewhere), nothing is reflected on */
  runs?: () => boolean;
  /** the error a refused call throws (the core's `RpcError`, so the window reads its code and words) */
  fail?: (code: string, message: string) => Error;
}

/** the chats a bot learns from: its own chats with the user (the app, the phone, Telegram), not routines or rooms */
const LEARNS_IN = new Set<Thread['source']>(['desktop', 'mobile', 'channel']);
/** a reflection gives up after this long */
export const REFLECT_TIMEOUT_MS = 90_000;
/** the other chats read for an instruction given twice: this many, this many of their newest messages */
const OTHER_CHATS = 6;
const OTHER_MESSAGES = 40;
/** the chat's newest messages read for signals, and for a reflection */
const SIGNAL_MESSAGES = 12;
const WINDOW_MESSAGES = 60;
/** the corrections counter reads a chat this many messages at a time, and at most this many of its newest */
const COUNT_PAGE = 200;
const COUNT_MESSAGES = 5_000;

/**
 * Whether a bot learns from its conversations when its person hasn't said: yes, except on the included Claude credit
 * of a cloud computer (every reflection would spend the person's gift).
 */
export const defaultLearn = (bot: Pick<Bot, 'providerId'>): boolean => bot.providerId !== APPUBOT_AI_PROVIDER_ID;

const userText = (m: Message): string => m.parts.flatMap((p) => (p.type === 'text' ? [p.text] : [])).join('\n').trim();

/** a step failed and the reply said nothing after it */
function endsInFailedStep(parts: readonly Part[]): boolean {
  let last = -1;
  parts.forEach((p, i) => { if (p.type === 'tool_call' && p.status === 'failed') last = i; });
  return last >= 0 && !parts.slice(last).some((p) => p.type === 'text' && p.text.trim());
}

/** A message as the signals read it. */
export function viewOf(m: Message): MessageView {
  const failed = m.role === 'agent' && (
    m.status === 'error' || m.status === 'cancelled' ||
    m.parts.some((p) => p.type === 'system' && p.level === 'error') ||
    endsInFailedStep(m.parts)
  );
  return {
    id: m.id, role: m.role, createdAt: m.createdAt,
    text: m.role === 'user' ? userText(m) : transcriptText(m),
    ...(failed ? { failed: true } : {}),
    ...(m.role === 'user' && !m.from && ['desktop', 'mobile', 'channel'].includes(m.via) ? { byPerson: true } : {}),
  };
}

/** A message as the corrections counter reads it. */
export function countedOf(m: Message): CountedMessage {
  const v = viewOf(m);
  const mine = m.role === 'agent' ? m.reactions?.find((r) => r.by === 'user')?.emoji : undefined;
  return {
    ...v,
    ...(mine && isNegativeReaction(mine) ? { disliked: true } : {}),
    // a line of the app's own under no reply (what was learned, a note): the bot said nothing
    ...(m.role === 'agent' && m.status === 'complete' && m.parts.length > 0 && m.parts.every((p) => p.type === 'system' && p.level !== 'error') ? { note: true } : {}),
  };
}

/** The chat's line about a lesson: its words for apps that don't know `learned`, and the item it is about. */
export function learnedPart(item: Pick<LearnedItem, 'id' | 'kind' | 'text' | 'status' | 'undoneAt' | 'skill' | 'quote'>): Part {
  const skill = item.kind === 'skill';
  const said = item.status ? (skill ? 'Suggested skill' : 'Suggested lesson') : skill ? 'Learned a skill' : 'Learned';
  const end = item.status === 'discarded' ? ' (discarded)' : item.undoneAt ? ' (undone)' : '';
  return {
    type: 'system', level: 'info', text: `${said}: ${item.text}${end}`,
    learned: {
      id: item.id, ...(item.undoneAt ? { undone: true } : {}), ...(item.status ? { status: item.status } : {}),
      ...(item.skill ? { skill: item.skill } : {}), ...(item.status === 'waiting' && item.quote ? { quote: item.quote } : {}),
    },
  };
}

export function createLearningHost(core: LearningCore, o: LearningOptions = {}): LearningHostApi {
  const limits: Limits = { ...DEFAULT_LIMITS, ...o.limits };
  const now = o.now ?? Date.now;
  const fail = o.fail ?? ((code: string, message: string) => Object.assign(new Error(message), { code }));
  const run = o.run ?? ((c: LearningCore, r: SideRequest) => sidePrompt({ runtime: c.runtime, chat: c.s.chat }, r));
  const store = new LearningStore(core.paths.dataDir);
  const pending = new Pending(limits);
  const cwd = join(core.paths.agentDir ?? core.paths.dataDir, 'learning-probe');
  let timer: ReturnType<typeof setTimeout> | undefined;
  let stopped = false;
  /** reflections running now (labib/packages/hibernate asks) */
  let reflecting = 0;
  /** one reflection at a time, every bot together */
  let queue: Promise<void> = Promise.resolve();
  /** lines waiting for a chat's turn to end before they are posted (the lessons' ids) */
  const toPost = new Map<string, string[]>();
  /** the corrections counter: each chat's requests, until something is said or reacted to in it */
  const counted = new Map<string, { updatedAt: number; since: number; requests: CountedRequest[] }>();

  const itemOf = (id: string): LearnedItem | undefined => store.data.items.find((i) => i.id === id);
  /** a skill of the bot's as it is now */
  function skillNow(botId: string, name: string): SkillText | undefined {
    try {
      const s = core.s.skills.get(botId, name);
      return { description: s.description, body: s.body ?? '' };
    } catch { return undefined; }
  }
  const toWire = (i: LearnedItem): WireItem => {
    const before = i.proposal && i.skill ? skillNow(i.botId, i.skill) : undefined;
    return {
      id: i.id, botId: i.botId, ...(i.threadId ? { threadId: i.threadId } : {}), kind: i.kind, text: i.text,
      ...(i.skill ? { skill: i.skill } : {}), signals: i.signals, createdAt: i.createdAt, ...(i.undoneAt ? { undoneAt: i.undoneAt } : {}),
      ...(i.status ? { status: i.status } : {}), ...(i.quote ? { quote: i.quote } : {}),
      ...(i.proposal ? { proposal: { ...i.proposal, ...(before ? { before } : {}) } } : {}),
    };
  };

  const learns = (bot: Bot): boolean => store.data.enabled && (store.data.bots[bot.id]?.learn ?? defaultLearn(bot));
  const save = () => {
    try { store.save(); } catch (e) { core.log.warn('learning: saving learning.json failed', String(e)); }
    synced.onWrite?.();
  };
  /** the switches and what was learned, as records (the core's `DataSource`, docs/SYNC-PLAN.md); how much each copy reflects is its own */
  const synced: SyncedLearning = {
    onWrite: null,
    read: () => new Map<string, Record<string, unknown>>([
      ['all', { enabled: store.data.enabled }],
      ...Object.entries(store.data.bots).map(([id, b]) => [`bot:${id}`, { ...b }] as const),
      ...store.data.items.map((i) => [`item:${i.id}`, { ...i }] as const),
    ]),
    get: (k) => synced.read().get(k),
    write: (changed) => {
      for (const [k, r] of changed) {
        const id = k.slice(k.indexOf(':') + 1);
        if (k === 'all') {
          if (typeof r?.enabled === 'boolean') store.data.enabled = r.enabled;
          if (!store.data.enabled) { pending.clear(); clearTimeout(timer); }
        } else if (k.startsWith('bot:')) {
          if (typeof r?.learn === 'boolean') store.data.bots[id] = { learn: r.learn }; else delete store.data.bots[id];
        } else if (k.startsWith('item:')) {
          const rest = store.data.items.filter((i) => i.id !== id);
          const item = r as LearnedItem | undefined;
          store.data.items = item && typeof item.botId === 'string' && typeof item.text === 'string' ? [...rest, { ...item, id }].sort((a, b) => a.createdAt - b.createdAt) : rest;
        }
      }
      store.save();
    },
  };

  /* ------------------------------------------------------------------ watching */

  function threadOf(threadId: string): { thread: Thread; bot: Bot } | undefined {
    const thread = core.s.threads.get(threadId);
    if (!thread || !LEARNS_IN.has(thread.source)) return undefined;
    const bot = core.s.bots.get(thread.botId);
    return bot && learns(bot) ? { thread, bot } : undefined;
  }

  /** what the user said in the bot's other chats (their newest messages), for an instruction given twice */
  function othersSaid(bot: Bot, threadId: string): string[] {
    const out: string[] = [];
    for (const t of core.s.threads.list({ botId: bot.id, limit: OTHER_CHATS + 1 }).filter((t) => t.id !== threadId && LEARNS_IN.has(t.source)).slice(0, OTHER_CHATS)) {
      try {
        for (const m of core.s.threads.messages(t.id, { limit: OTHER_MESSAGES })) {
          const v = viewOf(m);
          if (v.byPerson && v.text) out.push(v.text);
        }
      } catch { /* gone meanwhile */ }
    }
    return out;
  }

  function arm(): void {
    if (stopped) return;
    clearTimeout(timer);
    const at = pending.nextAt();
    if (at === undefined) return;
    timer = setTimeout(() => { timer = undefined; void reflectDue(false); }, Math.max(0, at - now()));
    timer.unref?.();
  }

  const offTurn = core.s.chat.onTurnCompleted((e) => {
    try {
      const lines = toPost.get(e.threadId);
      if (lines) { toPost.delete(e.threadId); post(e.threadId, lines, e.message.id); }
      const at = threadOf(e.threadId);
      if (!at) return;
      pending.touch(e.threadId, now());
      const messages = core.s.threads.messages(e.threadId, { limit: SIGNAL_MESSAGES }).map(viewOf);
      const signals = turnSignals(messages, { others: () => othersSaid(at.bot, e.threadId) });
      if (signals.length) {
        pending.note(e.threadId, at.bot.id, signals, now());
        core.log.info(`learning: ${at.bot.name} noticed ${signals.map((s) => s.kind).join(', ')} in chat ${e.threadId}`);
      }
      arm();
    } catch (err) {
      core.log.warn('learning: reading a finished turn failed', String(err));
    }
  });

  const offBus = core.bus.on((e) => {
    try {
      if (e.event === 'message.reactions') {
        const p = e.payload as { threadId: string; messageId: string; reactions: { emoji: string; by: string }[] };
        counted.delete(p.threadId);
        const mine = p.reactions.find((r) => r.by === 'user');
        if (!mine || !isNegativeReaction(mine.emoji)) return;
        const at = threadOf(p.threadId);
        const msg = at && core.s.threads.findMessage(p.threadId, p.messageId);
        if (!at || !msg || msg.role !== 'agent') return;
        const signal: Signal = { kind: 'negative_reaction', messageId: msg.id, at: now(), evidence: `${mine.emoji} on: ${clip(oneLine(transcriptText(msg)), 140)}` };
        pending.note(p.threadId, at.bot.id, [signal], now());
        arm();
      } else if (e.event === 'message.created') {
        const m = e.payload as Message;
        counted.delete(m.threadId);
        if (pending.has(m.threadId)) { pending.touch(m.threadId, now()); arm(); }
      } else if (e.event === 'thread.deleted') {
        pending.drop((e.payload as { id: string }).id);
        counted.delete((e.payload as { id: string }).id);
      } else if (e.event === 'bot.deleted') {
        pending.dropBot((e.payload as { id: string }).id);
      }
    } catch (err) {
      core.log.warn('learning: reading an event failed', String(err));
    }
  });

  /* ---------------------------------------------------------------- reflecting */

  /** every chat that is quiet enough (or, `all`, every one waiting), one after another */
  function reflectDue(all: boolean): Promise<void> {
    const ids = all ? [...new Set([...pending.due(Number.POSITIVE_INFINITY)])] : pending.due(now());
    for (const id of ids) queue = queue.then(async () => { reflecting++; try { await reflectOn(id, all); } finally { reflecting--; } }).catch((e) => core.log.warn('learning: a reflection failed', String(e)));
    return queue.then(() => arm());
  }

  /** the Vault's values in the bot's scope, to keep out of the prompt and out of what is learned */
  function vaultValues(bot: Bot): string[] {
    try {
      const scope = core.s.logins.scopeOfBot(bot);
      const out: string[] = [];
      for (const item of core.s.vault.list(scope).items) {
        for (const field of item.secrets) {
          if (field !== 'password' && field !== 'number' && field !== 'cvc' && field !== 'key') continue;
          try { out.push(core.s.vault.reveal(item.id, field, scope).value); } catch { /* locked */ }
        }
      }
      return out;
    } catch {
      return [];
    }
  }

  async function reflectOn(threadId: string, forced: boolean): Promise<void> {
    if (stopped) return;
    const at = threadOf(threadId);
    const waiting = pending.get(threadId);
    if (!at || !waiting || o.runs?.() === false) { pending.drop(threadId); return; }
    const { thread, bot } = at;
    // a turn running (or one just started): the chat isn't quiet yet
    if (core.s.chat.isBusy(threadId)) { pending.touch(threadId, now()); return; }
    const verdict = mayReflect(store.data.budget, threadId, bot.id, now(), limits);
    if (!verdict.ok) {
      if (verdict.retryAt !== undefined && !forced) pending.postpone(threadId, verdict.retryAt);
      else { pending.drop(threadId); core.log.info(`learning: ${bot.name} skips chat ${threadId} (${verdict.reason})`); }
      return;
    }
    const { signals } = pending.take(threadId)!;
    const messages = core.s.threads.messages(threadId, { limit: WINDOW_MESSAGES });
    const known = vaultValues(bot);
    const since = store.data.budget.threads[threadId]?.until;
    const transcript = windowText(messages, { botName: bot.name, ...(since ? { since } : {}), known });
    if (!transcript) return;
    const mine = store.data.items.filter((i) => i.botId === bot.id);
    const memory = core.s.bots.getMemory(bot.id).memory;
    const prompt = reflectionPrompt({
      botName: bot.name, job: bot.job, memory, signals, transcript,
      undone: mine.filter((i) => i.undoneAt).map((i) => i.text).slice(-10),
      waiting: mine.filter((i) => i.status === 'waiting').map((i) => i.text).slice(-10),
    });
    const startedAt = now();
    const until = messages.at(-1)?.createdAt ?? startedAt;
    // counted whatever comes of it: a reflection that fails is not tried again and again
    store.data.budget = recordReflection(store.data.budget, threadId, bot.id, startedAt, until);
    save();
    mkdirSync(cwd, { recursive: true });
    let answer: SideAnswer;
    try {
      answer = await run(core, {
        providerId: thread.providerId || bot.providerId, cwd, prompt, timeoutMs: o.timeoutMs ?? REFLECT_TIMEOUT_MS,
        ...(bot.modelId ? { modelId: bot.modelId } : {}),
        login: core.s.logins.loginEnv(core.s.logins.scopeOfBot(bot)),
      });
    } catch (e) {
      core.log.info(`learning: ${bot.name}'s reflection on chat ${threadId} failed`, String(e));
      return;
    }
    if (stopped) return;
    const lessons = keepLessons(parseReflection(answer.text), {
      memory: core.s.bots.getMemory(bot.id).memory,
      earlier: mine.map((i) => i.text),
      // a skill that is there already: the bot itself changes it (`save_skill`), as it has read what it says
      skills: [...safeSkills(bot.id), ...mine.flatMap((i) => (i.status === 'waiting' && i.skill ? [i.skill] : []))],
      known,
    });
    const said = messages.map(viewOf).filter((m) => m.byPerson).map((m) => m.text);
    core.log.info(`learning: ${bot.name} reflected on chat ${threadId} (${signals.map((s) => s.kind).join(', ')}) in ${now() - startedAt} ms${answer.modelId ? ` on ${answer.modelId}` : ''}${answer.usage?.totalTokens ? `, ${answer.usage.totalTokens} tokens` : ''}: ${lessons.length} lesson(s)`);
    const made: LearnedItem[] = [];
    for (const l of lessons) {
      const item = write(bot, threadId, l, signals, said);
      if (item) made.push(item);
    }
    if (!made.length) return;
    store.data.items.push(...made);
    save();
    tell(threadId, made.map((i) => i.id));
  }

  /** the chat's lines about these lessons: now, or under the reply being written once it ends */
  function tell(threadId: string, ids: string[]): void {
    if (core.s.chat.isBusy(threadId)) toPost.set(threadId, [...new Set([...(toPost.get(threadId) ?? []), ...ids])]);
    else post(threadId, ids);
  }

  function safeSkills(botId: string): string[] {
    try { return core.s.skills.list(botId).map((s) => s.name); } catch { return []; }
  }

  /** a lesson as an item: written into the memory when the person stated it, else waiting for their yes; undefined when there was nothing to write */
  function write(bot: Bot, threadId: string, l: Lesson, signals: readonly Signal[], said: readonly string[]): LearnedItem | undefined {
    const kinds = [...new Set(signals.map((s) => s.kind))];
    const base = { id: `learn_${randomUUID()}`, botId: bot.id, threadId, signals: kinds, createdAt: now() };
    if (l.kind === 'skill') return { ...base, kind: 'skill', status: 'waiting', text: lessonText(l), skill: l.name, proposal: { description: l.description, body: skillBody(l) } };
    // the bot says they stated it: taken at its word only where a preference was heard in the chat
    if (l.inferred || !kinds.includes('preference')) {
      const quote = trueQuote(l.quote, said);
      return { ...base, kind: 'memory', status: 'waiting', text: l.text, ...(quote ? { quote } : {}) };
    }
    try {
      const entry = remember(bot.id, l.text);
      return entry === undefined ? undefined : { ...base, kind: 'memory', text: l.text, ...(entry ? { entry } : {}) };
    } catch (e) {
      core.log.warn(`learning: writing a lesson for ${bot.name} failed`, String(e));
      return undefined;
    }
  }

  /** a line into the bot's memory: the entry as it was written ('' when it can't be told apart), undefined when the memory said it already */
  function remember(botId: string, text: string): string | undefined {
    const before = core.s.bots.getMemory(botId).memory.split('\n');
    if (!core.s.bots.remember(botId, text).added) return undefined;
    return core.s.bots.getMemory(botId).memory.split('\n').find((line) => line.trim() && !before.includes(line) && entryKey(line) === entryKey(text))?.trim() ?? '';
  }

  /** the chat's quiet lines: under the reply that just ended (or the chat's last), else one note of their own */
  function post(threadId: string, ids: readonly string[], replyId?: string): void {
    if (!core.s.threads.get(threadId)) return;
    for (const id of ids) {
      const item = itemOf(id);
      if (!item) continue;
      try {
        const list = core.s.threads.messages(threadId, { limit: 1 });
        const last = list.at(-1);
        const onto = replyId ?? (last?.role === 'agent' ? last.id : undefined);
        if (onto && core.s.threads.findMessage(threadId, onto)) {
          const { partIndex } = core.s.threads.appendPart(threadId, onto, learnedPart(item));
          item.line = { threadId, messageId: onto, partIndex };
        } else {
          const { messageId, partIndex } = core.s.chat.appendPart(threadId, learnedPart(item));
          item.line = { threadId, messageId, partIndex };
        }
      } catch (e) {
        core.log.warn(`learning: telling chat ${threadId} what was learned failed`, String(e));
      }
    }
    save();
  }

  /** the chat's line says how its lesson stands now */
  function updateLine(item: LearnedItem): void {
    const line = item.line;
    const msg = line && core.s.threads.findMessage(line.threadId, line.messageId);
    const part = msg?.parts[line!.partIndex];
    if (line && part?.type === 'system' && part.learned?.id === item.id) core.s.chat.updatePart(line.threadId, line.messageId, line.partIndex, learnedPart(item));
  }

  /* ------------------------------------------------------------------ counting */

  /** the requests of a chat since `since`, from its messages */
  function requestsOf(t: Thread, since: number): CountedRequest[] {
    const had = counted.get(t.id);
    if (had && had.updatedAt === t.updatedAt && had.since <= since) return had.requests;
    const all: Message[] = [];
    let before: number | undefined;
    while (all.length < COUNT_MESSAGES) {
      const page = core.s.threads.messages(t.id, { limit: COUNT_PAGE, ...(before !== undefined ? { before } : {}) });
      all.unshift(...page);
      const first = page[0];
      if (page.length < COUNT_PAGE || !first || first.createdAt < since || first.createdAt === before) break;
      before = first.createdAt;
    }
    const requests = countRequests(all.map(countedOf)).filter((r) => r.at >= since);
    counted.set(t.id, { updatedAt: t.updatedAt, since, requests });
    return requests;
  }

  /** how often the bot was corrected, week by week, from its chats with people as they are now */
  function corrections(botId: string): CorrectionWeek[] {
    const at = now();
    const since = at - WEEKS * WEEK_MS;
    const requests: CountedRequest[] = [];
    for (const t of core.s.threads.list({ botId, limit: 100_000 })) {
      if (!LEARNS_IN.has(t.source) || t.updatedAt < since) continue;
      try { requests.push(...requestsOf(t, since)); } catch (e) { core.log.info(`learning: counting chat ${t.id} failed`, String(e)); }
    }
    return byWeek(requests, at);
  }

  /* ------------------------------------------------------------------- the API */

  function state(botId?: string, id?: string): LearningState {
    const bot = botId ? core.s.bots.get(botId) : undefined;
    const items = store.data.items.filter((i) => (!botId || i.botId === botId) && (!id || i.id === id)).slice().reverse()
      // what waits is never cut off by what was decided since
      .sort((a, b) => Number(b.status === 'waiting') - Number(a.status === 'waiting')).slice(0, 100).map(toWire);
    return {
      enabled: store.data.enabled,
      ...(bot ? { bot: { id: bot.id, learn: store.data.bots[bot.id]?.learn ?? defaultLearn(bot) } } : {}),
      items,
      ...(bot && !id ? { corrections: corrections(bot.id) } : {}),
    };
  }

  function require(id: string): LearnedItem {
    const item = itemOf(id);
    if (!item) throw fail('not_found', 'Nothing learned has that id.');
    return item;
  }

  /** the bot's Vault values, to keep them out of what a person's edit or the bot's skill says */
  const knownTo = (botId: string): string[] => { const bot = core.s.bots.get(botId); return bot ? vaultValues(bot) : []; };

  function keep(id: string, edited?: string): MethodResult<'learning.keep'> {
    const item = require(id);
    // decided already (another window, the phone): it stays as it is
    if (item.status !== 'waiting') return { ok: true, item: toWire(item) };
    const refuse = (why: string): Error => fail('invalid_params', `That holds ${why}, and nothing secret is ever learned. Take it out, or save it in the Vault.`);
    if (item.kind === 'skill') {
      if (!item.skill || !item.proposal) throw fail('invalid_params', 'This skill has no text to save.');
      const body = (edited ?? item.proposal.body).trim();
      if (!body) throw fail('invalid_params', 'The skill has no steps.');
      const why = secretInSteps(`${item.proposal.description}\n${body}`, knownTo(item.botId));
      if (why) throw refuse(why);
      const before = skillNow(item.botId, item.skill);
      core.s.skills.save(item.botId, item.skill, item.proposal.description, body);
      if (before) item.before = before;
    } else {
      const text = cleanEntry(edited ?? item.text);
      if (!text) throw fail('invalid_params', 'The lesson is empty.');
      if (text.length > MEMORY_ENTRY_MAX) throw fail('invalid_params', `A lesson is at most ${MEMORY_ENTRY_MAX} characters.`);
      const why = secretIn(text, knownTo(item.botId));
      if (why) throw refuse(why);
      const entry = remember(item.botId, text);
      if (entry !== '') item.entry = entry ?? ''; // '' in the item: the memory said it already
      item.text = text;
    }
    delete item.status;
    delete item.proposal;
    core.log.info(`learning: ${item.kind} kept for ${item.botId}${edited !== undefined ? ' (edited)' : ''}`);
    updateLine(item);
    save();
    return { ok: true, item: toWire(item) };
  }

  function discard(id: string): MethodResult<'learning.discard'> {
    const item = require(id);
    if (item.status === 'waiting') {
      item.status = 'discarded';
      item.undoneAt = now();
      delete item.proposal;
      updateLine(item);
      save();
    }
    return { ok: true, item: toWire(item) };
  }

  function propose(p: { botId: string; threadId: string; name: string; description: string; body: string }): 'waiting' | 'saved' {
    const description = oneLine(p.description);
    const body = p.body.trim();
    if (!body) throw fail('invalid_params', 'The skill has no steps.');
    const why = secretInSteps(`${description}\n${body}`, knownTo(p.botId));
    if (why) throw fail('invalid_params', `The skill holds ${why}. Leave it out and say where to get it instead (the Vault).`);
    const is = skillNow(p.botId, p.name);
    if (is && is.description === description && is.body.trim() === body) return 'saved';
    const text = description ? `${p.name}: ${clip(description, 200)}` : p.name;
    // the same skill again before the person answered: the newer text waits in its place
    const waits = store.data.items.find((i) => i.botId === p.botId && i.skill === p.name && i.status === 'waiting');
    const item: LearnedItem = waits ?? { id: `learn_${randomUUID()}`, botId: p.botId, threadId: p.threadId, kind: 'skill', text, skill: p.name, signals: [], createdAt: now(), status: 'waiting' };
    item.text = text;
    item.proposal = { description, body };
    if (!waits) store.data.items.push(item);
    save();
    if (item.line?.threadId === p.threadId) updateLine(item);
    else tell(p.threadId, [item.id]);
    return 'waiting';
  }

  function undo(id: string): MethodResult<'learning.undo'> {
    const item = require(id);
    // an app that only knows Undo: nothing was written, so it turns the suggestion down
    if (item.status === 'waiting') return { ...discard(id), removed: false };
    let removed = false;
    if (!item.undoneAt) {
      try {
        if (item.kind === 'memory' && item.entry === '') {
          // the memory said it before it was kept: that line isn't this lesson's to take
        } else if (item.kind === 'memory') {
          const memory = core.s.bots.getMemory(item.botId).memory;
          const key = entryKey(item.entry ?? item.text);
          const lines = memory.split('\n');
          const kept = lines.filter((l) => !(l.trim() && (l.trim() === item.entry || entryKey(l) === key)));
          if (kept.length !== lines.length) { core.s.bots.setMemory(item.botId, kept.join('\n')); removed = true; }
        } else if (item.skill) {
          if (item.before) core.s.skills.save(item.botId, item.skill, item.before.description, item.before.body);
          else core.s.skills.delete(item.botId, item.skill);
          removed = true;
        }
      } catch (e) {
        core.log.info(`learning: undoing ${item.id} found nothing to take out`, String(e));
      }
      item.undoneAt = now();
      delete item.before;
      updateLine(item);
      save();
    }
    return { ok: true, item: toWire(item), removed };
  }

  return {
    synced,
    get: (p) => state(p?.botId, p?.id),
    update(p) {
      if (p.enabled !== undefined) {
        store.data.enabled = p.enabled;
        if (!p.enabled) { pending.clear(); clearTimeout(timer); }
      }
      if (p.botId && p.learn !== undefined) {
        if (!core.s.bots.get(p.botId)) throw fail('not_found', 'No such bot.');
        store.data.bots[p.botId] = { learn: p.learn };
        if (!p.learn) pending.dropBot(p.botId);
      }
      save();
      return state(p.botId);
    },
    undo,
    keep,
    discard,
    propose,
    botOf: (id) => itemOf(id)?.botId,
    stop() {
      stopped = true;
      clearTimeout(timer);
      offTurn();
      offBus();
      pending.clear();
    },
    flush: () => reflectDue(true),
    activity: () => {
      const nextAt = stopped ? undefined : pending.nextAt();
      return { running: reflecting > 0, ...(nextAt !== undefined ? { nextAt } : {}) };
    },
  };
}
