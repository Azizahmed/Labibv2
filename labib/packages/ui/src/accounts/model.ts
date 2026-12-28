/**
 * The agent's page in Settings › Agents (contract 4B), as plain data: the header's line, the accounts' rows (a name,
 * an email only when the computer sent one, the faces of the bots on it, signed in or not, "Passed over until 14:30",
 * its limit bars), what Add and each `…` menu offer, Claude Code's cache and context settings as the page shows them,
 * and the sign-in's steps. Pure: AgentPage.tsx draws it, test/accounts.test.tsx checks it.
 */
import { ACCOUNTS_MAX, isOpenCodeSignIn, openCodeSignInName, providerBase, type AccountsMember, type AccountsNotice, type AgentAccount, type AgentTuning, type AuthMethod, type Bot, type DeviceLogin, type LimitWindow, type Provider, type ProviderLimits } from '@appubot/protocol';
import { carriesOn, classifyWindowMinutes, limitTone, providerLogin, windowLeft, windowOut, type LimitTone } from '@appubot/chat-core';

/** `t()` as the page uses it */
export type Tr = (key: string, params?: Record<string, string>) => string;
export type Lang = 'en' | 'ar';

/** what `accounts.list` answers (a team's admin also gets the other members' sign-ins, and a one-time note) */
export interface AccountsList { accounts: AgentAccount[]; pool: boolean; max: number; members?: AccountsMember[]; notice?: AccountsNotice | undefined }

/* ---------- the header ---------- */

/** whether new bots start on this agent, and how many bots run on it (on any of its accounts) */
export function agentUse(providerId: string, bots: readonly Pick<Bot, 'providerId'>[], defaultProviderId: string | undefined): { isDefault: boolean; bots: number } {
  return { isDefault: defaultProviderId === providerId, bots: bots.filter((b) => providerBase(b.providerId) === providerId).length };
}

/** the agent's status chip: connected (signed in), not signed in, not installed, error, installed */
export function agentStatus(p: Provider): { key: string; tone: 'success' | 'warning' | 'neutral' | 'danger' } {
  const v = providerLogin(p);
  if (v.kind === 'logged_in') return { key: 'labib.accounts.status.connected', tone: 'success' };
  if (v.kind === 'logged_out') return { key: 'labib.accounts.status.signedOut', tone: 'warning' };
  if (v.kind === 'not_installed') return { key: 'labib.accounts.status.notInstalled', tone: 'neutral' };
  if (v.kind === 'error') return { key: 'labib.accounts.status.error', tone: 'danger' };
  return { key: 'labib.accounts.status.installed', tone: 'neutral' };
}

/* ---------- the accounts ---------- */

/** Add is there for those who may change the accounts, and off at the most an agent can have */
export function addState(list: AccountsList | undefined, readOnly: boolean): 'hidden' | 'full' | 'on' {
  if (readOnly) return 'hidden';
  if (!list) return 'full';
  return list.accounts.length >= (list.max || ACCOUNTS_MAX) ? 'full' : 'on';
}

/** its name: the one given, its email, or "Account N" in the window's language */
export const accountName = (tr: Tr, a: Pick<AgentAccount, 'label' | 'autoLabel' | 'n'>): string => (a.autoLabel ? tr('labib.accounts.accountN', { n: String(a.n) }) : a.label);

export type AccountAction = 'rename' | 'useForAll' | 'signOut' | 'remove';
/**
 * what the `…` menu offers: Rename; Use for all my agents where some run on another account (`others`); Sign out where
 * signed in; Remove for any account but the default sign-in; nothing to a team's member
 */
export function accountMenu(a: Pick<AgentAccount, 'isDefault' | 'signedIn'>, readOnly: boolean, others = false): AccountAction[] {
  if (readOnly) return [];
  return ['rename', ...(others ? ['useForAll' as const] : []), ...(a.signedIn ? ['signOut' as const] : []), ...(a.isDefault ? [] : ['remove' as const])];
}

/** the bots that run on the agent's other accounts, which "Use for all my agents" would move here (none while the pool picks) */
export const botsElsewhere = (list: Pick<AccountsList, 'accounts' | 'pool'>, id: string): string[] =>
  (list.pool ? [] : [...new Set(list.accounts.flatMap((a) => (a.id === id ? [] : a.usedBy)))]);

/** OpenCode's own default sign-in with nobody signed in: it runs the free models, so nothing is missing */
export const onFreeModels = (a: Pick<AgentAccount, 'id' | 'signedIn'>): boolean => a.id === 'opencode' && !a.signedIn;

/** OpenCode's plans this account could still sign in to (each a link and a code); none for an agent with one kind of account */
export function planLogins(p: Pick<Provider, 'authMethods'>, a: Pick<AgentAccount, 'plans'>): AuthMethod[] {
  return p.authMethods.filter((m) => isOpenCodeSignIn(m.id) && !a.plans?.includes(openCodeSignInName(m.id)!));
}

/** the bots on it, as faces: the first few drawn, how many more, and every name for its tooltip */
export function facesOf<B extends Pick<Bot, 'id' | 'name'>>(a: Pick<AgentAccount, 'usedBy'>, bots: readonly B[], shown = 4): { faces: B[]; more: number; names: string } {
  const on = a.usedBy.flatMap((id) => bots.filter((b) => b.id === id));
  return { faces: on.slice(0, shown), more: Math.max(0, on.length - shown), names: on.map((b) => `\u2068${b.name}\u2069`).join('، ') }; // each name isolated (FSI … PDI): English names keep their order in Arabic
}

const locale = (lang: Lang): string => (lang === 'ar' ? 'ar-SA-u-nu-latn' : 'en-GB');

/** "14:30" today, "Tue 14:30" on another day, in Latin digits */
export function clockText(at: number, now: number, lang: Lang): string {
  const time = new Intl.DateTimeFormat(locale(lang), { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(at);
  if (new Date(at).toDateString() === new Date(now).toDateString()) return time;
  return `${new Intl.DateTimeFormat(locale(lang), { weekday: 'short' }).format(at)} ${time}`;
}

/** "Passed over until 14:30" while the pool passes it over (its last turn hit a usage limit) */
export function skippedText(tr: Tr, a: Pick<AgentAccount, 'skippedUntil'>, now: number, lang: Lang): string | undefined {
  return a.skippedUntil && a.skippedUntil > now ? tr('labib.accounts.skipped', { time: clockText(a.skippedUntil, now, lang) }) : undefined;
}

export interface LimitBar { id: string; label: string; used: number; tone: LimitTone; resets?: string }

/** the window's name: "5 hours", "Week"… in the window's language, else the agent's own ("Week · Opus") */
function barLabel(tr: Tr, w: LimitWindow): string {
  const kind = classifyWindowMinutes(w.minutes);
  return kind && !/·/.test(w.label) ? tr(`labib.accounts.bar.${kind}`) : w.label;
}

/** Its limit bars: each window's share used, its tone and when it resets; none for a login without plan limits. */
export function limitBars(tr: Tr, limit: ProviderLimits | undefined, now: number, lang: Lang): LimitBar[] {
  if (!limit || limit.status === 'unavailable' || limit.status === 'signed_out') return [];
  return limit.windows.map((w) => {
    const left = windowLeft(w, now);
    const out = windowOut(w, now);
    return {
      id: w.id, label: barLabel(tr, w), used: out ? 100 : Math.max(0, Math.min(100, Math.round(100 - left))),
      tone: limitTone(left, out, carriesOn(limit)),
      ...(w.resetsAt && w.resetsAt > now ? { resets: tr('labib.accounts.bar.resets', { time: clockText(w.resetsAt, now, lang) }) } : {}),
    };
  });
}

/* ---------- the sign-in ---------- */

export type SignInStep =
  | { kind: 'starting' }
  | { kind: 'waiting'; url?: string; code?: string; paste?: 'code' | 'address'; browser: boolean }
  | { kind: 'done' }
  | { kind: 'failed'; message?: string };

/**
 * Where a sign-in stands (`providers.deviceLogin.*`, `provider.login` events): starting; waiting with a link, a code to
 * enter there, or a field for the code (or the address the page ended on) to paste back; done; failed. `here`: this
 * computer's own window, where the agent opens its page in the browser itself.
 */
export function signInStep(login: DeviceLogin | undefined, here: boolean): SignInStep {
  if (!login || login.state === 'starting') return { kind: 'starting' };
  if (login.state === 'done') return { kind: 'done' };
  if (login.state === 'failed') return { kind: 'failed', ...(login.message ? { message: login.message } : {}) };
  const url = (login.prompt ? login.url : undefined) ?? login.relay?.url ?? login.url;
  const paste = login.prompt ? 'code' : login.relay ? 'address' : undefined;
  return { kind: 'waiting', ...(url ? { url } : {}), ...(login.code ? { code: login.code } : {}), ...(paste ? { paste } : {}), browser: here && !login.code };
}

/** a pasted text is the address the sign-in page ended on (`deviceLogin.finish`), else the code it showed (`deviceLogin.code`) */
export const isReturnAddress = (text: string): boolean => /^(https?:\/\/)?(localhost|127\.0\.0\.1|\[::1\])[:/]/i.test(text.trim());

/* ---------- API key, runtime ---------- */

/** the agent's own API-key login (its existing key setting), if it has one */
export function apiKeyMethod(p: Pick<Provider, 'authMethods'>): AuthMethod | undefined {
  return p.authMethods.find((m) => m.vars?.some((v) => /API_KEY$/.test(v.name)));
}
export function keySaved(p: Pick<Provider, 'keysSaved'>, m: AuthMethod): boolean {
  return !!m.vars?.some((v) => p.keysSaved.includes(v.name));
}

/** the version (the CLI's own when the update check read it), a newer one to offer, and whether it updates from here */
export function runtimeOf(p: Provider): { version?: string; newer?: string; canUpdate: boolean; updating: boolean } {
  const version = p.update?.current ?? p.version;
  const newer = p.updateAvailable && p.latestVersion ? p.latestVersion : undefined;
  return { ...(version ? { version } : {}), ...(newer ? { newer } : {}), canUpdate: !!newer && (!!p.registry || !!p.update?.via), updating: !!p.update?.running };
}

/* ---------- Claude Code's cache and context settings ---------- */

/** only Claude Code has settings Labib can set (protocol `AgentTuningSchema`) */
export const hasTuning = (providerId: string): boolean => providerId === 'claude-code';

/** the sizes "Compact chats at" offers, 100K to 1M (`CLAUDE_CODE_AUTO_COMPACT_WINDOW`) */
export const COMPACT_SIZES = [100_000, 200_000, 300_000, 400_000, 500_000, 750_000, 1_000_000] as const;
export const sizeText = (tr: Tr, n: number): string => (n >= 1_000_000 ? tr('labib.accounts.context.m') : tr('labib.accounts.context.k', { n: String(Math.round(n / 1000)) }));

export interface TuningView {
  ttl: 'default' | '5m' | '1h';
  compactBeforeExpiry: boolean;
  /** compacting before the cache expires needs the one-hour cache: off with five minutes set */
  compactBlocked: boolean;
  autoCompact: boolean;
  window?: number;
  /** a size to compact at means nothing with auto-compact off */
  windowBlocked: boolean;
  /** which settings are set (each has its own Default) */
  set: Record<keyof AgentTuning, boolean>;
}

export function tuningView(t: AgentTuning): TuningView {
  return {
    ttl: t.promptCacheTtl ?? 'default',
    compactBeforeExpiry: !!t.compactBeforeExpiry,
    compactBlocked: t.promptCacheTtl === '5m',
    autoCompact: t.autoCompact !== false,
    ...(t.autoCompactWindow ? { window: t.autoCompactWindow } : {}),
    windowBlocked: t.autoCompact === false,
    set: {
      promptCacheTtl: t.promptCacheTtl !== undefined, compactBeforeExpiry: t.compactBeforeExpiry !== undefined,
      autoCompact: t.autoCompact !== undefined, autoCompactWindow: t.autoCompactWindow !== undefined,
    },
  };
}

/** what `agents.tuning.set` gets for one setting: its new value, or null for Claude Code's default */
export type TuningPatch = { [K in keyof AgentTuning]?: NonNullable<AgentTuning[K]> | null };
export function tuningPatch<K extends keyof AgentTuning>(key: K, value: NonNullable<AgentTuning[K]> | null): TuningPatch {
  return { [key]: value } as TuningPatch;
}
/** the prompt cache's choice as a patch ('default' → null) */
export const ttlPatch = (v: TuningView['ttl']): TuningPatch => tuningPatch('promptCacheTtl', v === 'default' ? null : v);
