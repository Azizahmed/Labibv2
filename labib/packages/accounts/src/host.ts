/**
 * Shared agent accounts in the main process (`CoreDeps.accounts`, from `@labib/wiring/main` and the headless computer's
 * deps), contract 4.
 *
 * An account is a sign-in of Claude Code, Codex or OpenCode: the agent's own default sign-in is account 1, and its profiles
 * (`Provider.profile`, each a config folder of its own) follow, up to `ACCOUNTS_MAX`. Adding one makes a profile
 * (`providers.addProfile`) and starts its sign-in the way profiles already sign in (`providers.deviceLogin.start`).
 * Profiles made before stay as they are and show up here as accounts; bots pinned to one keep running on it.
 *
 * An OpenCode account holds several plans at once (`AgentAccount.plans`), and its default one runs the free models with
 * nobody signed in, which counts as signed out here. OpenCode has no pool: only its Go plan says how much is left.
 *
 * The pool (per agent, off by default): before each turn of a bot whose provider is the agent itself, `beforeTurn`
 * asks `pickAccount` (pool.ts) which account runs it, from the live plan limits (`LimitsService`). Another account
 * means another config folder, so its session can't be resumed: the thread's provider becomes that account and its
 * session id is dropped, and the core does what it does when a thread's provider changes (`ChatService.openSession`
 * starts a fresh session, and the turn opens with the bot's memory and the thread's recent turns,
 * `conversationPreface`). The chat gets a quiet line saying so, in the computer's language. A turn that fails on a
 * usage limit passes its account over until its reset.
 *
 * On a team's cloud computer every account is one member's own (the owner's decision, 2026-12-01; shared logins are
 * retired): an account belongs to the member who added it (`AccountsStore.ownerOf`, by member id), a member's bots run
 * only on that member's accounts, and the pool rotates only among them. A bot whose member has none signed in runs on
 * the member's own default sign-in, whose agent then asks them to sign in: it never borrows anyone else's. A member
 * manages their own accounts; an admin sees which members have signed in (`members`), never a login's email or name.
 * A computer that was on shared logins reads as each person's own (`SystemService`), and its admins get a one-time
 * note (`notice: 'movedToOwn'`). Accounts added while it shared belong to nobody: no bot runs on them.
 *
 * Claude Code's cache and context settings (tuning.ts) reach its sessions as environment variables (`sessionEnv`).
 * "Compact before the cache expires" is Labib's own: a chat of 200K tokens or more left idle on the one-hour cache is
 * sent `/compact` (`ChatService.compactIdle`, a hidden turn) a few minutes before its cache would expire.
 */
import { ACCOUNTS_MAX, ACCOUNT_AGENTS, FREE_MODELS_ACCOUNT, isAccountAgent, isPoolAgent, providerBase, type AccountsMember, type AccountsNotice, type AgentAccount, type AgentTuning, type Bot, type CloudTeamLogins, type DeviceLogin, type Part, type Provider, type ProviderLimits, type Thread } from '@appubot/protocol';
import { failureKind } from '@appubot/chat-core';
import { backAt, pickAccount, usedNow, type PoolAccount } from './pool';
import { AccountsStore } from './store';
import { accountN, langOf, notYoursLine, switchLine } from './text';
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
      addProfile(p: { of: string; name: string }, scope?: string): Promise<Provider>;
      renameProfile(id: string, name: string): Promise<Provider>;
      delete(id: string): Promise<{ ok: true }>;
    };
    limits: { list(scope?: string): ProviderLimits[] };
    logins: {
      scopeOfBot(bot: Pick<Bot, 'memberId'>): string;
      scopeOfMember(memberId: string | undefined): string;
      /** a team's computer: its logins setting (always `own` now); none elsewhere */
      mode(): CloudTeamLogins | undefined;
      /** the team's members the computer knows (their devices are paired) */
      members(): { id: string; email: string }[];
    };
    /** the computer was set to the retired shared logins (read as each person's own since) */
    system: { loginsWereShared?(): boolean };
    bots: { list(): Bot[]; get(id: string): Bot | undefined; update(id: string, patch: { providerId: string }): Bot };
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

/**
 * who asks: whose logins they work with (a team member's own scope), whether they may see emails (of the accounts they
 * see, which are their own on a team's computer), whether the call is from this computer's own window, and whether
 * they are a team's admin (who also sees which members have signed in)
 */
export interface AccountsViewer { scope: string; emails: boolean; here?: boolean; admin?: boolean; member?: string }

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
  list(providerId: string, viewer: AccountsViewer): { accounts: AgentAccount[]; pool: boolean; max: number; members?: AccountsMember[]; notice?: AccountsNotice };
  add(p: { providerId: string; label?: string }, viewer: AccountsViewer): Promise<{ account: AgentAccount; login?: DeviceLogin }>;
  remove(id: string, viewer: AccountsViewer): Promise<{ ok: true }>;
  rename(id: string, label: string, viewer: AccountsViewer): Promise<AgentAccount>;
  setPool(providerId: string, on: boolean, viewer: AccountsViewer): { pool: boolean };
  /** an admin closed the one-time note */
  dismissNotice(notice: AccountsNotice): { ok: true };
  /**
   * Whether a sign-in may run in a login scope: an agent's own default sign-in always (it is the scope's own); on a
   * team's computer a profile only in the scope of the member whose own it is. `providers.list(scope)` shows only those.
   */
  mayUse(providerId: string, scope: string): boolean;
  /** a team member made a profile (`providers.addProfile`): it is theirs */
  claim(providerId: string, memberId: string): void;
  /** the thread as a session of its bot may open it: off any account its bot's member doesn't own (back on their own sign-in) */
  ownThread(thread: Thread, bot: Bot): Thread;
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
  const emitAll = () => { for (const id of ACCOUNT_AGENTS) emit(id); };

  /* ---------- whose an account is (a team's computer) ---------- */

  const team = (): boolean => s.logins.mode() !== undefined;
  /** an agent's own default sign-in runs in any scope (it is that scope's own home); a profile, by its member's id */
  const mayUse = (id: string, scope: string): boolean => {
    if (id === providerBase(id) || !team()) return true;
    const owner = store.ownerOf(id);
    return !!owner && s.logins.scopeOfMember(owner) === scope;
  };

  const baseOf = (providerId: string): string => {
    if (!isAccountAgent(providerId)) throw o.fail('invalid_params', 'Only Claude Code, Codex and OpenCode have accounts here');
    return providerId;
  };

  /** the agent's sign-ins in a scope: its default one, then its profiles in the order they were added */
  const providersOf = (base: string, scope: string): Provider[] => {
    const list = s.providers.list(scope);
    const own = list.find((p) => p.id === base);
    // on a team's computer only the scope's member's own profiles: never another member's, never one nobody owns
    return [...(own ? [own] : []), ...list.filter((p) => p.profile?.of === base && mayUse(p.id, scope))];
  };

  /** in an account of the person's: OpenCode's free models (and a model server beside them) need none */
  const signedIn = (p: Provider): boolean => (p.auth ? p.auth.state === 'logged_in' && !p.auth.account?.split(', ').includes(FREE_MODELS_ACCOUNT) : p.authStatus === 'authenticated');
  const available = (p: Provider, lim: ProviderLimits | undefined): boolean =>
    p.installed !== false && p.enabled !== false && p.auth?.state !== 'logged_out' && lim?.status !== 'signed_out';

  /** the name the person gave it (none for one Labib named "Account N") */
  const givenName = (p: Provider, base: string, scope: string): string | undefined =>
    (p.id === base ? (scope ? store.defaultName(scope, base) : p.profileName) : store.isAutoLabel(p.id) ? undefined : p.profile?.name)?.trim() || undefined;

  /** the account a bot runs on: the profile it is pinned to, else (pooled) its last turn's, else the default sign-in */
  const accountOfBot = (b: Bot, base: string, ids: Set<string>): string | undefined => {
    if (providerBase(b.providerId) !== base) return undefined;
    if (b.providerId !== base) return b.providerId;
    // pool off: the default sign-in, except on a team's computer, where a member without one runs on their own account
    if (!store.agent(base, s.logins.scopeOfBot(b)).pool && !team()) return base;
    const last = store.lastRun(b.id);
    return last && ids.has(last) ? last : base;
  };

  const toAccounts = (base: string, viewer: AccountsViewer): AgentAccount[] => {
    const list = providersOf(base, viewer.scope);
    const ids = new Set(list.map((p) => p.id));
    const limits = s.limits.list(viewer.scope);
    // the bots that run in the viewer's scope: on a team's computer a member's own (another's never runs on these)
    const bots = s.bots.list().filter((b) => s.logins.scopeOfBot(b) === viewer.scope);
    return list.map((p, i): AgentAccount => {
      const n = i + 1;
      // OpenCode names its plans where it knows no email
      const email = signedIn(p) && (!p.auth?.plans || p.auth.account?.includes('@')) ? p.auth?.account : undefined;
      const given = givenName(p, base, viewer.scope);
      const shownEmail = viewer.emails ? email : undefined;
      const limit = limits.find((l) => l.providerId === p.id);
      const skippedUntil = store.skippedUntil(viewer.scope, p.id);
      return {
        id: p.id, providerId: base, label: given ?? shownEmail ?? `Account ${n}`,
        ...(shownEmail ? { email: shownEmail } : {}),
        ...(signedIn(p) && p.auth?.plans ? { plans: p.auth.plans } : {}),
        isDefault: p.id === base, signedIn: signedIn(p),
        usedBy: bots.filter((b) => accountOfBot(b, base, ids) === p.id).map((b) => b.id),
        ...(limit ? { limit } : {}),
        n, autoLabel: !given && !shownEmail,
        ...(skippedUntil ? { skippedUntil } : {}),
      };
    });
  };

  /** what a team's admin sees of the other members: signed in or not, and how many accounts; never a login */
  const membersOf = (base: string, viewer: AccountsViewer): AccountsMember[] => s.logins.members()
    .filter((m) => m.id !== viewer.member)
    .map((m) => {
      const list = providersOf(base, s.logins.scopeOfMember(m.id));
      return { memberId: m.id, email: m.email, signedIn: list.some(signedIn), accounts: list.length };
    });

  /** the admins' note, while no admin has closed it */
  const openNotice = (): AccountsNotice | undefined => {
    const n = store.notice('movedToOwn');
    return n && !n.dismissed && team() ? 'movedToOwn' : undefined;
  };

  /** a bot pinned to an account its member doesn't own goes back to its agent (its member's own sign-in) */
  const rehome = (b: Bot | undefined): void => {
    if (!b || !team() || mayUse(b.providerId, s.logins.scopeOfBot(b))) return;
    const base = providerBase(b.providerId);
    s.bots.update(b.id, { providerId: base });
    core.log.info(`accounts: ${b.name} was on an account that isn't its person's own; it runs on their own sign-in of ${base} now`);
  };

  /**
   * A team's computer that was on shared logins (`SystemService.loginsWereShared`): the admins' note, once; and every
   * bot on an account its member doesn't own goes back to its agent. Once only, a computer that was on each person's
   * own already gives the profiles its members made before accounts had owners to their members: a profile only one
   * member's bots run on is that member's. Profiles of the shared days stay nobody's.
   */
  const settle = (): void => {
    if (!team()) return;
    const wasShared = !!s.system.loginsWereShared?.();
    if (wasShared && store.raiseNotice('movedToOwn')) {
      core.log.info('accounts: this team computer was on shared logins; every member\'s bots now run on their own sign-ins');
      emitAll();
    }
    if (!store.ownersSettled()) {
      if (!wasShared) {
        const bots = s.bots.list();
        for (const p of s.providers.list('')) {
          if (!p.profile || store.ownerOf(p.id)) continue;
          const members = new Set(bots.filter((b) => b.providerId === p.id).map((b) => b.memberId));
          const [only] = [...members];
          if (members.size === 1 && only) store.setOwner(p.id, only);
        }
      }
      store.settleOwners();
    }
    for (const b of s.bots.list()) rehome(b);
  };

  const find = (id: string, viewer: AccountsViewer): AgentAccount => {
    const base = providerBase(id);
    const acc = isAccountAgent(base) ? toAccounts(base, viewer).find((a) => a.id === id) : undefined;
    if (!acc) throw o.fail('not_found', `Account not found: ${id}`);
    return acc;
  };

  /** an account's name in a chat everyone in it reads: the name given, else "Account N", never an email */
  const chatName = (base: string, id: string, scope: string, lang: 'en' | 'ar'): string => {
    const list = providersOf(base, scope);
    const i = list.findIndex((p) => p.id === id);
    const p = list[i];
    return (p && givenName(p, base, scope)) ?? accountN(lang, i >= 0 ? i + 1 : 1);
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
    // a bot made, moved to another account or given to another member: never on an account that isn't its member's
    if (e.event === 'bot.updated') { const b = e.payload as Bot; queueMicrotask(() => rehome(s.bots.get(b.id))); return; }
    // the computer's logins setting came (a team's computer, perhaps one that was shared)
    if (e.event === 'system.updated') { settle(); return; }
    if (e.event !== 'providers.updated' && e.event !== 'provider.updated' && e.event !== 'providers.limits') return;
    if (emitTimer) return;
    emitTimer = setTimeout(() => { emitTimer = undefined; emitAll(); }, 500);
    emitTimer.unref?.();
  });

  // the computer's logins setting is known at start on a computer that had one (its saved state)
  const settleTimer = setTimeout(settle, 0);
  settleTimer.unref?.();

  return {
    list(providerId, viewer) {
      const base = baseOf(providerId);
      const notice = viewer.admin ? openNotice() : undefined;
      return {
        accounts: toAccounts(base, viewer), pool: isPoolAgent(base) && store.agent(base, viewer.scope).pool, max: ACCOUNTS_MAX,
        ...(viewer.admin && team() ? { members: membersOf(base, viewer) } : {}),
        ...(notice ? { notice } : {}),
      };
    },

    async add(p, viewer) {
      const base = baseOf(p.providerId);
      // the viewer's own accounts (on a team's computer, a member's): counted, owned and signed in, in their scope
      if (team() && !viewer.member) throw o.fail('forbidden', 'Only a team member can add an account on a team’s computer: it is theirs.');
      const count = providersOf(base, viewer.scope).length;
      if (count >= ACCOUNTS_MAX) throw o.fail('limit', `${ACCOUNTS_MAX} accounts is the most an agent can have. Remove one first.`);
      const label = p.label?.trim();
      const profile = await s.providers.addProfile({ of: base, name: label || `Account ${count + 1}` }, viewer.scope);
      if (!label) store.setAutoLabel(profile.id, true);
      if (team() && viewer.member) store.setOwner(profile.id, viewer.member);
      let login: DeviceLogin | undefined;
      try {
        login = await s.deviceLogin.start(profile.id, undefined, viewer.scope, !!viewer.here);
      } catch (e) {
        core.log.warn(`accounts: starting ${profile.id}'s sign-in failed`, String(e));
      }
      emit(base);
      return { account: find(profile.id, viewer), ...(login ? { login } : {}) };
    },

    async remove(id, viewer) {
      const p = s.providers.list('').find((x) => x.id === id);
      if (p && isAccountAgent(p.id)) throw o.fail('invalid_params', 'The default sign-in can’t be removed. Sign it out instead.');
      // only one's own: another member's account reads as not there
      if (!p?.profile || !isAccountAgent(p.profile.of) || !mayUse(id, viewer.scope)) throw o.fail('not_found', `Account not found: ${id}`);
      await s.providers.delete(id);
      store.forget(id);
      emit(p.profile.of);
      return { ok: true };
    },

    async rename(id, label, viewer) {
      const base = providerBase(id);
      find(id, viewer);
      // a member's own default sign-in: their name for it (the agent's own name is the computer's)
      if (id === base && viewer.scope) store.setDefaultName(viewer.scope, base, label.trim());
      else await s.providers.renameProfile(id, label.trim());
      store.setAutoLabel(id, false);
      emit(base);
      return find(id, viewer);
    },

    setPool(providerId, on, viewer) {
      const base = baseOf(providerId);
      if (!isPoolAgent(base)) throw o.fail('invalid_params', 'Labib can’t tell how much is left on every OpenCode plan, so it doesn’t switch its accounts by itself.');
      // a member's pool is their own: it rotates their bots among their own accounts only
      store.setAgent(base, { pool: on }, viewer.scope);
      core.log.info(`accounts: the pool of ${base}${viewer.scope ? ` in ${viewer.scope}` : ''} is ${on ? 'on' : 'off'}`);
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

    dismissNotice(notice) {
      store.dismissNotice(notice);
      emitAll();
      return { ok: true };
    },

    mayUse,

    claim(providerId, memberId) {
      if (!team() || providerId === providerBase(providerId)) return;
      store.setOwner(providerId, memberId);
    },

    ownThread(thread, bot) {
      const scope = s.logins.scopeOfBot(bot);
      if (mayUse(thread.providerId, scope)) return thread;
      // another member's account, or one nobody owns: the chat goes to the agent itself, the bot's member's own sign-in
      const base = providerBase(thread.providerId);
      const next = s.threads.update(thread.id, { providerId: base, acpSessionId: undefined }, false);
      const lang = langOf(core.deps.systemLanguage?.());
      s.chat.appendPart(thread.id, { type: 'system', level: 'info', text: notYoursLine(lang, chatName(base, base, scope, lang)) });
      core.log.info(`accounts: ${bot.name}'s thread ${thread.id} leaves ${thread.providerId}, which isn't its person's own, for ${base}`);
      return next;
    },

    beforeTurn(thread0, bot) {
      clearCompact(thread0.id);
      // never on an account that isn't the bot's member's own, whatever the bot or the chat was set to
      const thread = this.ownThread(thread0, bot);
      // on a backup model (another account of the agent can be one): the chat service put it there, and takes it back
      if (thread.fallback) return thread;
      const base = providerBase(bot.providerId);
      // only a bot on the agent itself is pooled: one pinned to an account (a profile) stays on it
      if (!isAccountAgent(base) || bot.providerId !== base || providerBase(thread.providerId) !== base) return thread;
      const scope = s.logins.scopeOfBot(bot);
      let next = thread;
      if (!isPoolAgent(base) || !store.agent(base, scope).pool) {
        // the pool went off: the chat goes back to the default sign-in (a new session, primed like any other); a team
        // member whose own default sign-in isn't signed in runs on the first of their own accounts that is, if any
        let target = base;
        if (team()) {
          const own = providersOf(base, scope);
          const def = own.find((p) => p.id === base);
          if (!def || !signedIn(def)) {
            const cur = own.find((p) => p.id === thread.providerId);
            target = cur && signedIn(cur) ? cur.id : own.find(signedIn)?.id ?? base;
          }
        }
        if (thread.providerId !== target) next = s.threads.update(thread.id, { providerId: target, acpSessionId: undefined }, false);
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
      clearTimeout(settleTimer);
      if (emitTimer) clearTimeout(emitTimer);
      for (const id of [...compactTimers.keys()]) clearCompact(id);
    },
  };
}
