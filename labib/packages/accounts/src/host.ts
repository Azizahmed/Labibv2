/**
 * Shared agent accounts in the main process (`CoreDeps.accounts`, from `@labib/wiring/main` and the headless computer's
 * deps), contract 4.
 *
 * An account is a sign-in of Claude Code or Codex: the agent's own default sign-in is account 1, and its profiles
 * (`Provider.profile`, each a config folder of its own) follow, up to `ACCOUNTS_MAX`. Adding one makes a profile
 * (`providers.addProfile`) and starts its sign-in the way profiles already sign in (`providers.deviceLogin.start`).
 * Profiles made before stay as they are and show up here as accounts; bots pinned to one keep running on it.
 *
 * The pool (per agent, off by default): before each turn of a bot whose provider is the agent itself, `beforeTurn`
 * asks `pickAccount` (pool.ts) which account runs it, from the live plan limits (`LimitsService`). Another account
 * means another config folder, so its session can't be resumed: the thread's provider becomes that account and its
 * session id is dropped, and the core does what it does when a thread's provider changes (`ChatService.openSession`
 * starts a fresh session, and the turn opens with the bot's memory and the thread's recent turns,
 * `conversationPreface`). The chat gets a quiet line saying so, in the computer's language. A turn that fails on a
 * usage limit passes its account over until its reset.
 *
 * On a team's cloud computer the accounts are the computer's: its admin (who pairs as `owner`) adds and removes them
 * and sees their emails, members' bots run on them (`handlers.ts` checks the roles). On `own` logins each member's
 * default sign-in stays their own (it is read in their scope, as before).
 *
 * Claude Code's cache and context settings (tuning.ts) reach its sessions as environment variables (`sessionEnv`).
 * "Compact before the cache expires" is Labib's own: a chat of 200K tokens or more left idle on the one-hour cache is
 * sent `/compact` (`ChatService.compactIdle`, a hidden turn) a few minutes before its cache would expire.
 */
import { ACCOUNTS_MAX, isPoolAgent, providerBase, type AgentAccount, type AgentTuning, type Bot, type DeviceLogin, type Part, type Provider, type ProviderLimits, type Thread } from '@appubot/protocol';
import { failureKind } from '@appubot/chat-core';
import { backAt, pickAccount, usedNow, type PoolAccount } from './pool';
import { AccountsStore } from './store';
import { accountN, langOf, switchLine } from './text';
import { IDLE_COMPACT_AFTER_MS, IDLE_COMPACT_LATEST_MS, IDLE_COMPACT_MIN_TOKENS, applyTuning, oneHourCache, tuningEnv } from './tuning';

/** a limit error whose reset nobody knows passes the account over this long */
export const SKIP_UNKNOWN_MS = 60 * 60_000;

/** What the pool needs of the core (`CoreCtx` has all of it). */
export interface AccountsCore {
  paths: { dataDir: string };
  log: { info(msg: string, meta?: unknown): void; warn(msg: string, meta?: unknown): void };
  bus: {
    emit(event: 'accounts.updated', payload: { providerId: string }): void;
    on(fn: (e: { event: string; payload: unknown }) => void): () => void;
  };
  deps: { systemLanguage?: () => string | undefined };
  s: {
    providers: {
      list(scope?: string): Provider[];
      addProfile(p: { of: string; name: string }): Promise<Provider>;
      renameProfile(id: string, name: string): Promise<Provider>;
      delete(id: string): Promise<{ ok: true }>;
    };
    limits: { list(scope?: string): ProviderLimits[] };
    logins: { scopeOfBot(bot: Pick<Bot, 'memberId'>): string };
    bots: { list(): Bot[]; get(id: string): Bot | undefined };
    threads: { get(id: string): Thread | undefined; update(id: string, patch: Partial<Thread>, touch?: boolean): Thread };
    chat: {
      appendPart(threadId: string, part: Part): unknown;
      onTurnCompleted(fn: (e: { threadId: string; message: { parts: Part[] }; status: string }) => void): () => void;
      restartAgents(match: (providerId: string) => boolean): void;
      compactIdle(threadId: string): Promise<boolean>;
    };
    deviceLogin: { start(id: string, methodId: string | undefined, scope: string, here: boolean): Promise<DeviceLogin> };
  };
}

/** who asks: whose logins they work with (a member's own on `own`), whether they may see emails, and whether the call is from this computer's own window */
export interface AccountsViewer { scope: string; emails: boolean; here?: boolean }

export interface AccountsOptions {
  /** the core's error, with a code the apps read (`RpcError`) */
  fail: (code: string, message: string) => Error;
  /** tests: compact after this much idle time instead of 52 minutes, and give up after `compactLatestMs` */
  compactAfterMs?: number;
  compactLatestMs?: number;
  compactMinTokens?: number;
}

type TuningPatch = { [K in keyof AgentTuning]?: AgentTuning[K] | null };

export interface AccountsHostApi {
  list(providerId: string, viewer: AccountsViewer): { accounts: AgentAccount[]; pool: boolean; max: number };
  add(p: { providerId: string; label?: string }, viewer: AccountsViewer): Promise<{ account: AgentAccount; login?: DeviceLogin }>;
  remove(id: string): Promise<{ ok: true }>;
  rename(id: string, label: string, viewer: AccountsViewer): Promise<AgentAccount>;
  setPool(providerId: string, on: boolean): { pool: boolean };
  tuning(providerId: string): AgentTuning;
  setTuning(providerId: string, patch: TuningPatch): AgentTuning;
  /** the thread as this turn runs it: on another account when the pool moved it (its session then starts afresh) */
  beforeTurn(thread: Thread, bot: Bot): Thread;
  /** what a session of this provider gets in its environment (Claude Code's settings) */
  sessionEnv(providerId: string): Record<string, string>;
  stop(): void;
}

export function createAccountsHost(core: AccountsCore, o: AccountsOptions): AccountsHostApi {
  const store = new AccountsStore(core.paths.dataDir, (m) => core.log.warn(m));
  const s = core.s;
  const compactAfter = o.compactAfterMs ?? IDLE_COMPACT_AFTER_MS;
  const compactLatest = o.compactLatestMs ?? IDLE_COMPACT_LATEST_MS;
  const compactMin = o.compactMinTokens ?? IDLE_COMPACT_MIN_TOKENS;
  const compactTimers = new Map<string, ReturnType<typeof setTimeout>>();
  let emitTimer: ReturnType<typeof setTimeout> | undefined;

  const emit = (providerId: string) => core.bus.emit('accounts.updated', { providerId });

  const baseOf = (providerId: string): string => {
    if (!isPoolAgent(providerId)) throw o.fail('invalid_params', 'Only Claude Code and Codex have accounts here');
    return providerId;
  };

  /** the agent's sign-ins in a scope: its default one, then its profiles in the order they were added */
  const providersOf = (base: string, scope: string): Provider[] => {
    const list = s.providers.list(scope);
    const own = list.find((p) => p.id === base);
    return [...(own ? [own] : []), ...list.filter((p) => p.profile?.of === base)];
  };

  const signedIn = (p: Provider): boolean => (p.auth ? p.auth.state === 'logged_in' : p.authStatus === 'authenticated');
  const available = (p: Provider, lim: ProviderLimits | undefined): boolean =>
    p.installed !== false && p.enabled !== false && p.auth?.state !== 'logged_out' && lim?.status !== 'signed_out';

  /** the name the person gave it (none for one Labib named "Account N") */
  const givenName = (p: Provider, base: string): string | undefined =>
    (p.id === base ? p.profileName : store.isAutoLabel(p.id) ? undefined : p.profile?.name)?.trim() || undefined;

  /** the account a bot runs on: the profile it is pinned to, else (pooled) its last turn's, else the default sign-in */
  const accountOfBot = (b: Bot, base: string, ids: Set<string>): string | undefined => {
    if (providerBase(b.providerId) !== base) return undefined;
    if (b.providerId !== base) return b.providerId;
    if (!store.agent(base).pool) return base;
    const last = store.lastRun(b.id);
    return last && ids.has(last) ? last : base;
  };

  const toAccounts = (base: string, viewer: AccountsViewer): AgentAccount[] => {
    const list = providersOf(base, viewer.scope);
    const ids = new Set(list.map((p) => p.id));
    const limits = s.limits.list(viewer.scope);
    const bots = s.bots.list();
    return list.map((p, i): AgentAccount => {
      const n = i + 1;
      const email = signedIn(p) ? p.auth?.account : undefined;
      const given = givenName(p, base);
      const shownEmail = viewer.emails ? email : undefined;
      const limit = limits.find((l) => l.providerId === p.id);
      const skippedUntil = store.skippedUntil(viewer.scope, p.id);
      return {
        id: p.id, providerId: base, label: given ?? shownEmail ?? `Account ${n}`,
        ...(shownEmail ? { email: shownEmail } : {}),
        isDefault: p.id === base, signedIn: signedIn(p),
        usedBy: bots.filter((b) => accountOfBot(b, base, ids) === p.id).map((b) => b.id),
        ...(limit ? { limit } : {}),
        n, autoLabel: !given && !shownEmail,
        ...(skippedUntil ? { skippedUntil } : {}),
      };
    });
  };

  const find = (id: string, viewer: AccountsViewer): AgentAccount => {
    const base = providerBase(id);
    const acc = isPoolAgent(base) ? toAccounts(base, viewer).find((a) => a.id === id) : undefined;
    if (!acc) throw o.fail('not_found', `Account not found: ${id}`);
    return acc;
  };

  /** an account's name in a chat everyone in it reads: the name given, else "Account N", never an email */
  const chatName = (base: string, id: string, scope: string, lang: 'en' | 'ar'): string => {
    const list = providersOf(base, scope);
    const i = list.findIndex((p) => p.id === id);
    const p = list[i];
    return (p && givenName(p, base)) ?? accountN(lang, i >= 0 ? i + 1 : 1);
  };

  /** when an account that just failed on its limit is back: its used-up windows' reset, else its soonest one */
  const skipUntil = (lim: ProviderLimits | undefined, now: number): number => {
    const ws = lim?.windows ?? [];
    const out = ws.filter((w) => usedNow(w, now) >= 100 && w.resetsAt && w.resetsAt > now).map((w) => w.resetsAt!);
    if (out.length) return Math.max(...out);
    const full = lim ? backAt({ id: lim.providerId, available: true, limits: lim }, now) : Infinity;
    if (Number.isFinite(full) && full > now) return full;
    const soon = ws.map((w) => w.resetsAt ?? 0).filter((at) => at > now);
    return soon.length ? Math.min(...soon) : now + SKIP_UNKNOWN_MS;
  };

  /* ---------- compacting before the cache expires ---------- */

  const clearCompact = (threadId: string) => {
    const t = compactTimers.get(threadId);
    if (t) clearTimeout(t);
    compactTimers.delete(threadId);
  };

  const compactLater = (threadId: string, endedAt: number) => {
    clearCompact(threadId);
    if (!store.agent('claude-code').tuning.compactBeforeExpiry) return;
    const timer = setTimeout(() => {
      compactTimers.delete(threadId);
      void compactNow(threadId, endedAt);
    }, compactAfter);
    timer.unref?.();
    compactTimers.set(threadId, timer);
  };

  const compactNow = async (threadId: string, endedAt: number): Promise<void> => {
    const tuning = store.agent('claude-code').tuning;
    const t = s.threads.get(threadId);
    const bot = t && s.bots.get(t.botId);
    if (!t || !bot || !tuning.compactBeforeExpiry || providerBase(t.providerId) !== 'claude-code') return;
    // a turn since (it reset the cache's clock), a chat still small, or a computer that slept past the cache
    if (t.status === 'running' || !t.acpSessionId || (t.context?.used ?? 0) < compactMin || Date.now() - endedAt > compactLatest) return;
    const lim = s.limits.list(s.logins.scopeOfBot(bot)).find((l) => l.providerId === t.providerId);
    if (!oneHourCache(tuning, lim)) return;
    try {
      const done = await s.chat.compactIdle(threadId);
      if (done) core.log.info(`accounts: compacted ${threadId} (${t.context?.used} tokens) before its cache expired`);
    } catch (e) {
      core.log.warn(`accounts: compacting ${threadId} failed`, String(e));
    }
  };

  /* ---------- turns ---------- */

  const offTurns = s.chat.onTurnCompleted((e) => {
    const t = s.threads.get(e.threadId);
    if (!t) return;
    const base = providerBase(t.providerId);
    if (!isPoolAgent(base)) return;
    const bot = s.bots.get(t.botId);
    if (e.status === 'error') {
      const words = e.message.parts.map((p) => (p.type === 'system' && p.level === 'error' ? p.text : '')).join(' ');
      if (bot && failureKind(words) === 'limit') {
        const scope = s.logins.scopeOfBot(bot);
        const now = Date.now();
        const until = skipUntil(s.limits.list(scope).find((l) => l.providerId === t.providerId), now);
        store.skip(scope, t.providerId, until);
        core.log.info(`accounts: ${t.providerId} hit a usage limit; the pool passes it over until ${new Date(until).toISOString()}`);
        emit(base);
      }
      return;
    }
    if (base === 'claude-code') compactLater(t.id, Date.now());
  });

  // an agent's sign-ins or limits moved: its accounts did too (at most one event per agent each half second)
  const offBus = core.bus.on((e) => {
    if (e.event !== 'providers.updated' && e.event !== 'provider.updated' && e.event !== 'providers.limits') return;
    if (emitTimer) return;
    emitTimer = setTimeout(() => { emitTimer = undefined; emit('claude-code'); emit('codex'); }, 500);
    emitTimer.unref?.();
  });

  return {
    list(providerId, viewer) {
      const base = baseOf(providerId);
      return { accounts: toAccounts(base, viewer), pool: store.agent(base).pool, max: ACCOUNTS_MAX };
    },

    async add(p, viewer) {
      const base = baseOf(p.providerId);
      // the computer's accounts (a team's are its admin's to add): counted, and signed in, in the computer's own scope
      const count = providersOf(base, '').length;
      if (count >= ACCOUNTS_MAX) throw o.fail('limit', `${ACCOUNTS_MAX} accounts is the most an agent can have. Remove one first.`);
      const label = p.label?.trim();
      const profile = await s.providers.addProfile({ of: base, name: label || `Account ${count + 1}` });
      if (!label) store.setAutoLabel(profile.id, true);
      let login: DeviceLogin | undefined;
      try {
        login = await s.deviceLogin.start(profile.id, undefined, '', !!viewer.here);
      } catch (e) {
        core.log.warn(`accounts: starting ${profile.id}'s sign-in failed`, String(e));
      }
      emit(base);
      return { account: find(profile.id, viewer), ...(login ? { login } : {}) };
    },

    async remove(id) {
      const p = s.providers.list('').find((x) => x.id === id);
      if (p && isPoolAgent(p.id)) throw o.fail('invalid_params', 'The default sign-in can’t be removed. Sign it out instead.');
      if (!p?.profile || !isPoolAgent(p.profile.of)) throw o.fail('not_found', `Account not found: ${id}`);
      await s.providers.delete(id);
      store.forget(id);
      emit(p.profile.of);
      return { ok: true };
    },

    async rename(id, label, viewer) {
      const base = providerBase(id);
      find(id, viewer);
      await s.providers.renameProfile(id, label.trim());
      store.setAutoLabel(id, false);
      emit(base);
      return find(id, viewer);
    },

    setPool(providerId, on) {
      const base = baseOf(providerId);
      store.setAgent(base, { pool: on });
      core.log.info(`accounts: the pool of ${base} is ${on ? 'on' : 'off'}`);
      emit(base);
      return { pool: on };
    },

    tuning(providerId) {
      return { ...store.agent(baseOf(providerId)).tuning };
    },

    setTuning(providerId, patch) {
      const base = baseOf(providerId);
      if (base !== 'claude-code' && Object.values(patch).some((v) => v !== undefined)) {
        throw o.fail('invalid_params', 'Only Claude Code has cache and context settings Labib can set.');
      }
      const before = store.agent(base).tuning;
      const next = applyTuning(before, patch);
      store.setAgent(base, { tuning: next });
      // what its sessions start with changed: running chats start again, resuming their conversation
      if (JSON.stringify(tuningEnv(before)) !== JSON.stringify(tuningEnv(next))) s.chat.restartAgents((id) => providerBase(id) === base);
      if (!next.compactBeforeExpiry) for (const id of [...compactTimers.keys()]) clearCompact(id);
      emit(base);
      return { ...next };
    },

    beforeTurn(thread, bot) {
      clearCompact(thread.id);
      const base = providerBase(bot.providerId);
      // only a bot on the agent itself is pooled: one pinned to an account (a profile) stays on it
      if (!isPoolAgent(base) || bot.providerId !== base || providerBase(thread.providerId) !== base) return thread;
      const scope = s.logins.scopeOfBot(bot);
      let next = thread;
      if (!store.agent(base).pool) {
        // the pool went off: the chat goes back to the default sign-in (a new session, primed like any other)
        if (thread.providerId !== base) next = s.threads.update(thread.id, { providerId: base, acpSessionId: undefined }, false);
      } else {
        const limits = s.limits.list(scope);
        const accounts: PoolAccount[] = providersOf(base, scope).map((p) => {
          const lim = limits.find((l) => l.providerId === p.id);
          const skipped = store.skippedUntil(scope, p.id);
          return { id: p.id, available: available(p, lim), ...(lim ? { limits: lim } : {}), ...(skipped ? { skippedUntil: skipped } : {}) };
        });
        const model = thread.modelId ? thread.models.find((m) => m.id === thread.modelId) ?? { id: thread.modelId } : undefined;
        const choice = pickAccount(accounts, thread.providerId, Date.now(), model);
        if (choice.id !== thread.providerId && choice.reason) {
          const lang = langOf(core.deps.systemLanguage?.());
          const from = chatName(base, thread.providerId, scope, lang);
          const to = chatName(base, choice.id, scope, lang);
          next = s.threads.update(thread.id, { providerId: choice.id, acpSessionId: undefined }, false);
          s.chat.appendPart(thread.id, { type: 'system', level: 'info', text: switchLine(lang, { to, from, reason: choice.reason, ...(choice.window ? { window: choice.window } : {}) }) });
          core.log.info(`accounts: ${bot.name}'s thread ${thread.id} moves from ${thread.providerId} to ${choice.id} (${choice.reason})`);
        }
      }
      if (store.setLastRun(bot.id, next.providerId)) emit(base);
      return next;
    },

    sessionEnv(providerId) {
      return providerBase(providerId) === 'claude-code' ? tuningEnv(store.agent('claude-code').tuning) : {};
    },

    stop() {
      offTurns();
      offBus();
      if (emitTimer) clearTimeout(emitTimer);
      for (const id of [...compactTimers.keys()]) clearCompact(id);
    },
  };
}
