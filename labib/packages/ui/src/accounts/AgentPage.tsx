/**
 * One agent's page in Settings › Agents (contract 4B), for Claude Code, Codex and OpenCode: its name, status and how many bots
 * use it; its accounts (up to 20: Add account and its sign-in, each with its name, email, the faces of the bots on it,
 * signed in or not, passed over until when, its limit bars, OpenCode's plans, and a `…` menu to rename it, use it for
 * every bot, sign it out or remove it); the pool's switch (Claude Code and Codex, whose limits Labib reads well);
 * its API key; its version and updates; and for Claude Code the cache and context settings that are real
 * (`agents.tuning.*`), each with its Default. On a team's computer the accounts are the viewer's own (the owner's
 * decision, 2026-12-01): a member adds, signs in, names, removes and pools theirs, and sees the computer's own settings
 * (key, runtime, cache) read-only; an admin also sees which other members have signed in (never a login) and, once, the
 * note of a computer moved off the retired shared logins. Drawn with the settings page's own parts (`kit`, from
 * apps/desktop's Providers.tsx) and reaching the computer through `bridge`.
 */
import { useEffect, useRef, useState, type ComponentType, type ReactNode } from 'react';
import { t, tn } from '@appubot/chat-core';
import { isPoolAgent } from '@appubot/protocol';
import type { AccountsMember, AgentAccount, AgentTuning, AuthMethod, Bot, DeviceLogin, MethodParams, MethodResult, Provider } from '@appubot/protocol';
import { BotAvatar } from '../BotAvatar';
import { useLang } from '../lang';
import { authMethodWords } from '../onboarding/agentLogin';
import './accounts.css';
import {
  COMPACT_SIZES, accountMenu, accountName, addState, agentStatus, agentUse, apiKeyMethod, botsElsewhere, facesOf, hasTuning, isReturnAddress, keySaved,
  limitBars, onFreeModels, planLogins, runtimeOf, signInStep, sizeText, skippedText, ttlPatch, tuningPatch, tuningView,
  type AccountAction, type AccountsList, type LimitBar, type Tr, type TuningPatch, type TuningView,
} from './model';

type AccountsMethod =
  | 'accounts.list' | 'accounts.dismissNotice' | 'accounts.add' | 'accounts.remove' | 'accounts.rename' | 'accounts.pool' | 'agents.tuning.get' | 'agents.tuning.set'
  | 'providers.deviceLogin.start' | 'providers.deviceLogin.code' | 'providers.deviceLogin.finish' | 'providers.deviceLogin.cancel' | 'providers.clearKeys'
  | 'providers.logout' | 'bots.update';

export interface AccountsBridge {
  /** a call with the app's error toast (undefined when it failed) */
  call<M extends AccountsMethod>(method: M, params: MethodParams<M>, opts?: { errorTitle?: string; success?: string }): Promise<MethodResult<M> | undefined>;
  confirm(o: { title: string; body: string; confirmLabel: string; danger?: boolean; onConfirm: () => void | Promise<void> }): void;
  /** the computer's events (`accounts.updated`, `provider.login`); returns the unsubscribe */
  onEvent(fn: (event: string, payload: unknown) => void): () => void;
  openExternal(url: string): void;
  copy(text: string): void;
  /** Settings › Agents' own Check for updates and Update (`providers.checkUpdates`, `providers.update`) */
  checkUpdates(): Promise<void>;
  update(p: Provider): Promise<void>;
  /** this computer catches a sign-in that returns to the computer on screen (a cloud computer's), where it can */
  catchRelay?: (relay: NonNullable<DeviceLogin['relay']>) => Promise<string>;
  cancelRelay?: (port: number) => void;
}

/* eslint-disable @typescript-eslint/no-explicit-any -- the app's own components, whose prop types live there */
export interface AccountsKit {
  SettingsGroup: ComponentType<{ title?: string; description?: ReactNode; action?: ReactNode; bare?: boolean; children: ReactNode }>;
  SettingsCard: ComponentType<{ children: ReactNode; className?: string }>;
  SettingRow: ComponentType<{ title: ReactNode; description?: ReactNode; children?: ReactNode }>;
  Segmented: ComponentType<any>;
  Button: ComponentType<any>;
  Input: ComponentType<any>;
  Select: ComponentType<any>;
  Switch: ComponentType<{ checked: boolean; onChange: (v: boolean) => void; disabled?: boolean; label?: string }>;
  Badge: ComponentType<{ tone?: 'neutral' | 'success' | 'warning' | 'danger' | 'accent'; className?: string; children: ReactNode }>;
  Menu: ComponentType<any>;
  Spinner: ComponentType<{ size?: number }>;
  Icon: ComponentType<any>;
  /** the agent's logo */
  ProviderMark: ComponentType<{ provider: Pick<Provider, 'id' | 'name'>; size?: number }>;
  /** the agent's existing key dialog (`providers.setKeys`) */
  KeysDialog: ComponentType<{ provider: Provider; method: AuthMethod; onClose: () => void }>;
  icons: { plus: unknown; more: unknown; back: unknown; copy: unknown; check: unknown; external: unknown; update: unknown; download: unknown; pencil: unknown; trash: unknown; login: unknown; logout: unknown; agents: unknown };
  row: string;
  rowTitle: string;
  rowDescription: string;
}
/* eslint-enable @typescript-eslint/no-explicit-any */

export interface AgentPageProps {
  kit: AccountsKit;
  bridge: AccountsBridge;
  /** the agent (`claude-code`, `codex`, `opencode`), as the window holds it */
  provider: Provider;
  bots: readonly Bot[];
  defaultProviderId?: string;
  /** a team's member: their own accounts and pool are theirs to change; the computer's settings (key, runtime, cache) only show */
  readOnly: boolean;
  /** this computer's own window: a sign-in opens its page in this computer's browser */
  here: boolean;
  onBack: () => void;
  /** tests: what the computer would answer, drawn at once */
  initial?: { list?: AccountsList; tuning?: AgentTuning; signing?: { id: string; login?: DeviceLogin } };
}

const cx = (...c: (string | false | undefined)[]): string => c.filter(Boolean).join(' ');
const tr: Tr = (key, params) => t(key, params);

/** An account's limit bars: each window's name, a bar of what's used, the share and when it resets. */
function Bars({ bars }: { bars: LimitBar[] }) {
  return (
    <div className="lb-acc-bars">
      {bars.map((b) => (
        <div key={b.id} className="lb-acc-bar text-note">
          <span className="truncate text-muted" title={b.label}>{b.label}</span>
          <span aria-hidden className="lb-acc-track">
            <span className="lb-acc-fill" data-tone={b.tone} style={{ inlineSize: `${b.used}%`, minInlineSize: b.used > 0 ? 2 : 0 }} />
          </span>
          <span className={cx('whitespace-nowrap tabular-nums', b.tone === 'ok' ? 'text-fg-2' : b.tone === 'out' ? 'text-danger' : 'text-attention')}>
            {tr('labib.accounts.bar.used', { n: String(b.used) })}{b.resets ? <span className="text-muted"> · {b.resets}</span> : null}
          </span>
        </div>
      ))}
    </div>
  );
}

/** The faces of the bots on an account, overlapping, "+2" past four; every name in the tooltip. */
function Faces({ account, bots }: { account: AgentAccount; bots: readonly Bot[] }) {
  const { faces, more, names } = facesOf(account, bots);
  if (!faces.length) return <span className="text-note text-muted">{tr('labib.accounts.noBots')}</span>;
  return (
    <span className="lb-acc-faces" title={tr('labib.accounts.usedByNames', { names })} aria-label={tr('labib.accounts.usedByNames', { names })}>
      {faces.map((b) => (
        <span key={b.id} className="lb-acc-face"><BotAvatar bot={b} size={22} still /></span>
      ))}
      {more ? <span className="lb-acc-more text-note text-muted tabular-nums">{tr('labib.accounts.more', { n: String(more) })}</span> : null}
    </span>
  );
}

/** A sign-in under its account: starting, then the link and its code or a field to paste back, then done or failed. */
function SignInPanel({ kit, bridge, name, login, error, here, onRetry, onClose, onSent }: {
  kit: AccountsKit; bridge: AccountsBridge; name: string; login: DeviceLogin | undefined; error?: string; here: boolean;
  onRetry: () => void; onClose: () => void; onSent: (l: DeviceLogin) => void;
}) {
  const step = error ? { kind: 'failed' as const, message: error } : signInStep(login, here);
  const [pasted, setPasted] = useState('');
  const [sending, setSending] = useState(false);
  const [copied, setCopied] = useState(false);
  const send = async () => {
    const text = pasted.trim();
    if (!text || sending || !login) return;
    setSending(true);
    const r = isReturnAddress(text)
      ? await bridge.call('providers.deviceLogin.finish', { id: login.id, url: text }, { errorTitle: tr('labib.accounts.err.signIn') })
      : await bridge.call('providers.deviceLogin.code', { id: login.id, code: text }, { errorTitle: tr('labib.accounts.err.signIn') });
    setSending(false);
    if (r) { setPasted(''); onSent(r); }
  };
  return (
    <div role="status" aria-live="polite" className={cx(kit.row, 'lb-acc-signin flex flex-col gap-3')}>
      <div className="flex items-center justify-between gap-3">
        <span className={kit.rowTitle}>{tr('labib.accounts.login.title', { name })}</span>
        <kit.Button size="xs" variant="ghost" onClick={onClose}>{step.kind === 'done' ? tr('labib.accounts.login.close') : tr('labib.accounts.cancel')}</kit.Button>
      </div>
      {step.kind === 'starting' ? (
        <p className="flex items-center gap-2 text-copy text-muted"><kit.Spinner size={14} /> {tr('labib.accounts.login.starting')}</p>
      ) : step.kind === 'done' ? (
        <p className="flex items-center gap-2 text-copy text-success"><kit.Icon icon={kit.icons.check} size={16} /> {tr('labib.accounts.login.done')}</p>
      ) : step.kind === 'failed' ? (
        <div className="flex flex-col items-start gap-2">
          <p className="selectable text-copy text-danger">{tr('labib.accounts.login.failed')}{step.message ? <> <bdi className="text-muted">{step.message}</bdi></> : null}</p>
          <kit.Button size="xs" variant="outline" onClick={onRetry}>{tr('labib.accounts.login.retry')}</kit.Button>
        </div>
      ) : (
        <div className="flex flex-col gap-2.5">
          <p className={kit.rowDescription}>{step.browser ? tr('labib.accounts.login.browser') : tr('labib.accounts.login.link')}</p>
          {step.url ? (
            <div className="flex flex-wrap items-center gap-2">
              <kit.Button size="xs" variant="primary" icon={kit.icons.external} onClick={() => bridge.openExternal(step.url!)}>{tr('labib.accounts.login.open')}</kit.Button>
              <bdi dir="ltr" className="selectable min-w-0 max-w-full truncate font-mono text-note text-muted" title={step.url}>{step.url}</bdi>
            </div>
          ) : null}
          {step.code ? (
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-copy text-fg-2">{tr('labib.accounts.login.code')}</span>
              <bdi dir="ltr" className="lb-acc-code selectable ab-pill rounded-control-sm bg-surface-2 font-mono text-fg">{step.code}</bdi>
              <kit.Button size="xs" variant="outline" icon={copied ? kit.icons.check : kit.icons.copy} onClick={() => { bridge.copy(step.code!); setCopied(true); }}>
                {copied ? tr('labib.accounts.login.copied') : tr('labib.accounts.login.copy')}
              </kit.Button>
            </div>
          ) : null}
          {step.paste ? (
            <form className="flex flex-wrap items-center gap-2" onSubmit={(e) => { e.preventDefault(); void send(); }}>
              <kit.Input
                /* typed, a code or an address reads left to right in a monospace face; empty, its placeholder is in the window's language */
                dir={pasted ? 'ltr' : 'auto'} autoComplete="off" spellCheck={false} className={cx('lb-acc-field flex-1 text-copy', !!pasted && 'font-mono')} value={pasted}
                aria-label={step.paste === 'code' ? tr('labib.accounts.login.paste') : tr('labib.accounts.login.address')}
                placeholder={step.paste === 'address' ? 'http://localhost:…' : tr('labib.accounts.login.paste')}
                onChange={(e: { target: { value: string } }) => setPasted(e.target.value)}
              />
              <kit.Button type="submit" size="xs" variant="secondary" loading={sending} disabled={!pasted.trim()}>{tr('labib.accounts.login.send')}</kit.Button>
            </form>
          ) : (
            <p className="flex items-center gap-2 text-note text-muted"><kit.Spinner size={12} /> {tr('labib.accounts.login.waiting')}</p>
          )}
        </div>
      )}
    </div>
  );
}

/** An account's name, edited in place (Enter saves, Escape cancels). */
function RenameField({ kit, value, onSave, onCancel }: { kit: AccountsKit; value: string; onSave: (v: string) => void; onCancel: () => void }) {
  const [name, setName] = useState(value);
  const save = () => { const n = name.trim(); if (n && n !== value) onSave(n); else onCancel(); };
  return (
    <kit.Input
      value={name} autoFocus maxLength={60} dir="auto" aria-label={tr('labib.accounts.name')} className="h-7 w-56 text-copy"
      onChange={(e: { target: { value: string } }) => setName(e.target.value)}
      onBlur={save}
      onKeyDown={(e: { key: string }) => { if (e.key === 'Enter') save(); if (e.key === 'Escape') onCancel(); }}
    />
  );
}

/** One account: its name, default or not, signed in or not, passed over until when, its email, its plans, its bars; faces and `…`. */
function AccountRow({ kit, account: a, provider, bots, readOnly, others, now, lang, renaming, signingNow, onAction, onRenameDone, onSignIn }: {
  kit: AccountsKit; account: AgentAccount; provider: Provider; bots: readonly Bot[]; readOnly: boolean; others: boolean; now: number; lang: 'en' | 'ar';
  renaming: boolean; signingNow: boolean; onAction: (action: AccountAction) => void; onRenameDone: (label?: string) => void; onSignIn: (methodId?: string) => void;
}) {
  const name = accountName(tr, a);
  const skipped = skippedText(tr, a, now, lang);
  const bars = limitBars(tr, a.limit, now, lang);
  const free = onFreeModels(a);
  const plans = signingNow ? [] : planLogins(provider, a).map((m) => {
    const w = authMethodWords(m, lang);
    return { label: tr('labib.agentLogin.menu.logInWith', { method: `\u2068${w.name}\u2069` }), icon: kit.icons.login, ...(w.hint ? { hint: w.hint } : {}), onSelect: () => onSignIn(m.id) };
  });
  const ACTIONS: Record<AccountAction, { label: string; icon: unknown; danger?: boolean }> = {
    rename: { label: tr('labib.accounts.rename'), icon: kit.icons.pencil },
    useForAll: { label: tr('labib.accounts.useForAll'), icon: kit.icons.agents },
    signOut: { label: tr('labib.accounts.signOut'), icon: kit.icons.logout, danger: true },
    remove: { label: tr('labib.accounts.remove'), icon: kit.icons.trash, danger: true },
  };
  const items = accountMenu(a, readOnly, others).map((m) => ({ ...ACTIONS[m], onSelect: () => onAction(m) }));
  // a signed-in OpenCode account can take one more plan
  const menu = a.signedIn && items.length ? [...plans, ...items] : items;
  return (
    <div className={cx(kit.row, 'flex items-start gap-3')} data-account={a.id}>
      <span aria-hidden className="mt-0.5 flex size-7 shrink-0 items-center justify-center rounded-full bg-surface-2 text-note font-semibold text-fg-2 tabular-nums">{a.n}</span>
      <div className="min-w-0 flex-1">
        <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
          {renaming
            ? <RenameField kit={kit} value={name} onSave={(v) => onRenameDone(v)} onCancel={() => onRenameDone()} />
            : <span className={cx(kit.rowTitle, 'min-w-0 truncate')} title={name}><bdi>{name}</bdi></span>}
          {a.isDefault ? <kit.Badge tone="neutral">{tr('labib.accounts.default')}</kit.Badge> : null}
          <kit.Badge tone={a.signedIn ? 'success' : free ? 'neutral' : 'warning'}>{a.signedIn ? tr('labib.accounts.signedIn') : free ? tr('labib.accounts.free') : tr('labib.accounts.signedOut')}</kit.Badge>
          {skipped ? <span title={tr('labib.accounts.skippedTitle')}><kit.Badge tone="accent">{skipped}</kit.Badge></span> : null}
        </div>
        {a.email && a.email !== name ? <p className={cx(kit.rowDescription, 'mt-0.5 truncate')}><bdi dir="ltr" className="selectable">{a.email}</bdi></p> : null}
        {a.plans?.length ? <p className={cx(kit.rowDescription, 'mt-0.5')}>{tr('labib.accounts.plans', { plans: a.plans.map((x) => `\u2068${x}\u2069`).join(lang === 'ar' ? '، ' : ', ') })}</p> : null}
        {free ? <p className={cx(kit.rowDescription, 'mt-0.5')}>{tr('labib.accounts.freeNote')}</p> : null}
        {bars.length ? <Bars bars={bars} /> : null}
      </div>
      <div className="flex shrink-0 items-center gap-2 pt-0.5">
        <Faces account={a} bots={bots} />
        {readOnly || a.signedIn || signingNow ? null : plans.length > 1 ? (
          <kit.Menu className="min-w-[260px]" items={plans} trigger={(p: object) => <kit.Button {...p} size="xs" variant="outline">{tr('labib.accounts.signIn')}</kit.Button>} />
        ) : <kit.Button size="xs" variant="outline" onClick={() => onSignIn()}>{tr('labib.accounts.signIn')}</kit.Button>}
        {menu.length ? (
          <kit.Menu
            className="min-w-[200px]"
            items={menu}
            trigger={(p: object) => <kit.Button {...p} size="icon-sm" variant="ghost" icon={kit.icons.more} aria-label={tr('labib.accounts.menu', { name })} title={tr('labib.accounts.menu', { name })} />}
          />
        ) : null}
      </div>
    </div>
  );
}

/** A team's admin: the other members, each signed in or not and with how many accounts; never a login's email or name. */
function MembersGroup({ kit, members }: { kit: AccountsKit; members: AccountsMember[] }) {
  return (
    <kit.SettingsGroup title={tr('labib.accounts.members')} description={tr('labib.accounts.members.desc')} bare>
      <kit.SettingsCard>
        {members.length ? members.map((m) => (
          <div key={m.memberId} className={cx(kit.row, 'flex items-center gap-3')} data-member={m.memberId}>
            <span className={cx(kit.rowTitle, 'min-w-0 flex-1 truncate')} title={m.email}><bdi dir="ltr" className="selectable">{m.email}</bdi></span>
            <span className="shrink-0 text-note text-muted tabular-nums">{tn('labib.accounts.members.accounts', m.accounts)}</span>
            <kit.Badge tone={m.signedIn ? 'success' : 'warning'}>{m.signedIn ? tr('labib.accounts.signedIn') : tr('labib.accounts.signedOut')}</kit.Badge>
          </div>
        )) : <p className={cx(kit.row, 'text-copy text-muted')}>{tr('labib.accounts.members.none')}</p>}
      </kit.SettingsCard>
    </kit.SettingsGroup>
  );
}

/** The admins' one-time note: the computer was on the retired shared logins, and each person uses their own now. */
function MovedNotice({ kit, onDismiss }: { kit: AccountsKit; onDismiss: () => void }) {
  return (
    <div role="note" className="lb-acc-notice flex flex-col items-start gap-2 rounded-card p-4" data-notice="movedToOwn">
      <p className="text-copy font-semibold text-fg">{tr('labib.accounts.notice.movedToOwn.title')}</p>
      <p className="text-ui leading-5 text-fg-2">{tr('labib.accounts.notice.movedToOwn.body')}</p>
      <kit.Button size="xs" variant="outline" onClick={onDismiss}>{tr('labib.accounts.notice.dismiss')}</kit.Button>
    </div>
  );
}

/** A setting's own Default: back to Claude Code's (shown while it is set). */
function DefaultButton({ kit, show, onClick }: { kit: AccountsKit; show: boolean; onClick: () => void }) {
  if (!show) return null;
  return <kit.Button size="xs" variant="ghost" title={tr('labib.accounts.tuning.defaultTitle')} onClick={onClick}>{tr('labib.accounts.tuning.default')}</kit.Button>;
}

/** Claude Code's cache and context settings: prompt cache, compact before it expires, auto-compact, compact at. */
function TuningGroups({ kit, view, readOnly, onSet }: { kit: AccountsKit; view: TuningView; readOnly: boolean; onSet: (patch: TuningPatch) => void }) {
  const ttlLabel = { default: tr('labib.accounts.tuning.default'), '5m': tr('labib.accounts.cache.5m'), '1h': tr('labib.accounts.cache.1h') };
  const sizeLabel = view.window ? sizeText(tr, view.window) : tr('labib.accounts.tuning.claudeDefault');
  return (
    <>
      <kit.SettingsGroup title={tr('labib.accounts.cache')} description={readOnly ? undefined : tr('labib.accounts.tuning.restart')}>
        <kit.SettingRow title={tr('labib.accounts.cache.ttl')} description={tr('labib.accounts.cache.ttl.desc')}>
          {readOnly ? <span className="text-copy text-fg-2">{ttlLabel[view.ttl]}</span> : (
            <kit.Segmented
              label={tr('labib.accounts.cache.ttl')} value={view.ttl} onChange={(v: TuningView['ttl']) => onSet(ttlPatch(v))}
              options={(['default', '5m', '1h'] as const).map((v) => ({ value: v, label: ttlLabel[v] }))}
            />
          )}
        </kit.SettingRow>
        <kit.SettingRow
          title={tr('labib.accounts.cache.compact')}
          description={<>{tr('labib.accounts.cache.compact.desc')}{view.compactBlocked ? <span className="block text-attention">{tr('labib.accounts.cache.compact.needs')}</span> : null}</>}
        >
          {readOnly ? null : <DefaultButton kit={kit} show={view.set.compactBeforeExpiry} onClick={() => onSet(tuningPatch('compactBeforeExpiry', null))} />}
          <kit.Switch label={tr('labib.accounts.cache.compact')} checked={view.compactBeforeExpiry && !view.compactBlocked} disabled={readOnly || view.compactBlocked} onChange={(v) => onSet(tuningPatch('compactBeforeExpiry', v))} />
        </kit.SettingRow>
      </kit.SettingsGroup>
      <kit.SettingsGroup title={tr('labib.accounts.context')}>
        <kit.SettingRow title={tr('labib.accounts.context.auto')} description={tr('labib.accounts.context.auto.desc')}>
          {readOnly ? null : <DefaultButton kit={kit} show={view.set.autoCompact} onClick={() => onSet(tuningPatch('autoCompact', null))} />}
          <kit.Switch label={tr('labib.accounts.context.auto')} checked={view.autoCompact} disabled={readOnly} onChange={(v) => onSet(tuningPatch('autoCompact', v))} />
        </kit.SettingRow>
        <kit.SettingRow
          title={tr('labib.accounts.context.at')}
          description={<>{tr('labib.accounts.context.at.desc')}{view.windowBlocked ? <span className="block text-attention">{tr('labib.accounts.context.at.off')}</span> : null}</>}
        >
          {readOnly ? <span className="text-copy text-fg-2">{sizeLabel}</span> : (
            <>
              <DefaultButton kit={kit} show={view.set.autoCompactWindow} onClick={() => onSet(tuningPatch('autoCompactWindow', null))} />
              <kit.Select
                fit aria-label={tr('labib.accounts.context.at')} value={view.window ? String(view.window) : ''} disabled={view.windowBlocked}
                onChange={(e: { target: { value: string } }) => onSet(tuningPatch('autoCompactWindow', e.target.value ? Number(e.target.value) : null))}
              >
                <option value="">{tr('labib.accounts.tuning.claudeDefault')}</option>
                {COMPACT_SIZES.map((n) => <option key={n} value={String(n)}>{sizeText(tr, n)}</option>)}
              </kit.Select>
            </>
          )}
        </kit.SettingRow>
      </kit.SettingsGroup>
    </>
  );
}

export function AgentPage({ kit, bridge, provider: p, bots, defaultProviderId, readOnly, here, onBack, initial }: AgentPageProps) {
  const lang = useLang();
  const providerId = p.id;
  const [list, setList] = useState<AccountsList | undefined>(initial?.list);
  const [failed, setFailed] = useState(false);
  const [tuning, setTuning] = useState<AgentTuning | undefined>(initial?.tuning);
  const [adding, setAdding] = useState(false);
  const [renaming, setRenaming] = useState<string | null>(null);
  /** the account being signed in, and where its sign-in stands */
  const [signing, setSigning] = useState<{ id: string; methodId?: string; login?: DeviceLogin; error?: string } | null>(initial?.signing ?? null);
  /** a sign-out the agent refused, in its words */
  const [refused, setRefused] = useState<{ id: string; message: string } | null>(null);
  const [keysFor, setKeysFor] = useState<AuthMethod | null>(null);
  const [checking, setChecking] = useState(false);
  const [updating, setUpdating] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  const relayed = useRef<number | null>(null);

  const reload = async () => {
    const r = await bridge.call('accounts.list', { providerId }, { errorTitle: tr('labib.accounts.err.load') });
    if (r) { setList(r); setFailed(false); } else setFailed(true);
    setNow(Date.now());
  };
  useEffect(() => {
    if (!initial?.list) void reload();
    if (!initial?.tuning && hasTuning(providerId)) void bridge.call('agents.tuning.get', { providerId }, { errorTitle: tr('labib.accounts.err.load') }).then((r) => { if (r) setTuning(r); });
    // "Passed over until" and the bars' resets move with the clock
    const tick = setInterval(() => setNow(Date.now()), 60_000);
    return () => clearInterval(tick);
  }, [providerId]);
  // the computer says when its accounts change, and how a sign-in goes
  useEffect(() => bridge.onEvent((event, payload) => {
    if (event === 'accounts.updated' && (payload as { providerId?: string })?.providerId === providerId) void reload();
    if (event === 'provider.login') {
      const l = payload as DeviceLogin;
      setSigning((s) => (s && s.id === l.id ? { ...s, login: l } : s));
      if (l.state === 'done') void reload();
    }
  }), [providerId]);
  // a sign-in that comes back to the computer on screen (a cloud computer's): caught by this computer's browser
  const relay = signing?.login?.state === 'waiting' ? signing.login.relay : undefined;
  useEffect(() => {
    if (!relay || here || !bridge.catchRelay || relayed.current === relay.port || !signing) return;
    relayed.current = relay.port;
    const id = signing.id;
    bridge.catchRelay(relay)
      .then((url) => bridge.call('providers.deviceLogin.finish', { id, url }, { errorTitle: tr('labib.accounts.err.signIn') }))
      .then((l) => { if (l) setSigning((s) => (s?.id === id ? { ...s, login: l } : s)); })
      .catch(() => undefined);
  }, [relay?.port]);

  const startSignIn = async (id: string, methodId?: string) => {
    relayed.current = null;
    const at = { id, ...(methodId ? { methodId } : {}) };
    setSigning(at);
    const l = await bridge.call('providers.deviceLogin.start', { ...at, ...(here ? { here: true } : {}) }, { errorTitle: tr('labib.accounts.err.signIn') });
    setSigning((s) => (s?.id === id ? { ...at, ...(l ? { login: l } : { error: '' }) } : s));
  };
  const closeSignIn = () => {
    const l = signing?.login;
    if (relayed.current !== null) bridge.cancelRelay?.(relayed.current);
    relayed.current = null;
    if (l && (l.state === 'waiting' || l.state === 'starting')) void bridge.call('providers.deviceLogin.cancel', { id: l.id });
    setSigning(null);
  };
  const add = async () => {
    setAdding(true);
    const r = await bridge.call('accounts.add', { providerId }, { errorTitle: tr('labib.accounts.err.add') });
    setAdding(false);
    if (!r) return;
    relayed.current = null;
    setSigning(r.login ? { id: r.account.id, login: r.login } : { id: r.account.id, error: '' });
    setList((cur) => (cur && !cur.accounts.some((a) => a.id === r.account.id) ? { ...cur, accounts: [...cur.accounts, r.account] } : cur));
    void reload();
  };
  const rename = async (a: AgentAccount, label?: string) => {
    setRenaming(null);
    if (!label) return;
    const r = await bridge.call('accounts.rename', { id: a.id, label }, { errorTitle: tr('labib.accounts.err.rename') });
    if (r) setList((cur) => cur && { ...cur, accounts: cur.accounts.map((x) => (x.id === r.id ? r : x)) });
  };
  const remove = (a: AgentAccount) => {
    const name = accountName(tr, a);
    bridge.confirm({
      title: tr('labib.accounts.removeTitle', { name }), body: tr('labib.accounts.removeBody'), confirmLabel: tr('labib.accounts.remove'), danger: true,
      onConfirm: async () => {
        const r = await bridge.call('accounts.remove', { id: a.id }, { errorTitle: tr('labib.accounts.err.remove') });
        if (r) { if (signing?.id === a.id) closeSignIn(); setList((cur) => cur && { ...cur, accounts: cur.accounts.filter((x) => x.id !== a.id) }); }
      },
    });
  };
  const signOut = (a: AgentAccount) => {
    bridge.confirm({
      title: tr('labib.accounts.signOutTitle', { name: accountName(tr, a) }), confirmLabel: tr('labib.accounts.signOut'), danger: true,
      body: tr(onFreeModels({ ...a, signedIn: false }) ? 'labib.accounts.signOutFree' : 'labib.accounts.signOutBody'),
      onConfirm: async () => {
        setRefused(null);
        const r = await bridge.call('providers.logout', { id: a.id }, { errorTitle: tr('labib.accounts.err.signOut') });
        if (r && !r.ok) setRefused({ id: a.id, message: r.message ?? '' });
        void reload();
      },
    });
  };
  const useForAll = async (a: AgentAccount, ids: string[]) => {
    for (const [i, id] of ids.entries()) {
      const last = i === ids.length - 1;
      const r = await bridge.call('bots.update', { id, patch: { providerId: a.id } }, {
        errorTitle: tr('labib.accounts.err.move'), ...(last ? { success: tr('labib.accounts.useForAll.done', { agent: p.name, name: accountName(tr, a) }) } : {}),
      });
      if (!r) break;
    }
    void reload();
  };
  const dismissNotice = async () => {
    setList((cur) => cur && { ...cur, notice: undefined });
    await bridge.call('accounts.dismissNotice', { notice: 'movedToOwn' });
  };
  const setPool = async (on: boolean) => {
    setList((cur) => cur && { ...cur, pool: on });
    const r = await bridge.call('accounts.pool', { providerId, on }, { errorTitle: tr('labib.accounts.err.pool') });
    setList((cur) => cur && { ...cur, pool: r ? r.pool : !on });
  };
  const setTuningPatch = async (patch: TuningPatch) => {
    const r = await bridge.call('agents.tuning.set', { providerId, tuning: patch }, { errorTitle: tr('labib.accounts.err.tuning') });
    if (r) setTuning(r);
  };

  const use = agentUse(providerId, bots, defaultProviderId);
  const status = agentStatus(p);
  // every account here is the viewer's own: a team's member manages theirs as anyone does
  const addable = addState(list, false);
  const keyMethod = apiKeyMethod(p);
  const runtime = runtimeOf(p);
  const signingAccount = signing ? list?.accounts.find((a) => a.id === signing.id) : undefined;

  return (
    <div className="flex flex-col" data-agent-page={providerId}>
      <div className="flex flex-col gap-4">
        <button type="button" onClick={onBack} className="-ms-1 flex items-center gap-1 self-start rounded-md px-1 py-0.5 text-ui text-muted hover:text-fg focus-visible:outline-none focus-visible:shadow-[0_0_0_2px_var(--ab-ring)]">
          <kit.Icon icon={kit.icons.back} size={14} className="rtl:-scale-x-100" />{tr('labib.accounts.back')}
        </button>
        <div className="lb-acc-head flex items-center gap-3">
          <kit.ProviderMark provider={p} size={40} />
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="lb-acc-name"><bdi>{p.name}</bdi></h2>
              <kit.Badge tone={status.tone}>{tr(status.key)}</kit.Badge>
            </div>
            <p className="mt-0.5 text-ui text-muted">
              {use.isDefault ? <>{tr('labib.accounts.defaultFor')} · </> : null}{tn('labib.accounts.usedBy', use.bots)}
            </p>
          </div>
        </div>
        {readOnly ? <p className="lb-acc-note text-ui text-fg-2">{tr('labib.accounts.yours')}</p> : null}
        {list?.notice === 'movedToOwn' ? <MovedNotice kit={kit} onDismiss={() => void dismissNotice()} /> : null}
      </div>

      <kit.SettingsGroup
        title={tr('labib.accounts.section')}
        description={list ? <>
          {tr('labib.accounts.count', { n: String(list.accounts.length), max: String(list.max) })}
          {providerId === 'opencode' ? <> {tr('labib.accounts.plansNote')}</> : null}
          {addable === 'full' ? <> {tr('labib.accounts.addFull', { max: String(list.max) })}</> : null}
        </> : undefined}
        action={addable === 'hidden' ? undefined : (
          <kit.Button size="xs" variant="outline" icon={kit.icons.plus} loading={adding} disabled={addable === 'full'}
            title={addable === 'full' && list ? tr('labib.accounts.addFull', { max: String(list.max) }) : undefined} onClick={() => void add()}>
            {tr('labib.accounts.add')}
          </kit.Button>
        )}
        bare
      >
        <kit.SettingsCard>
          {!list ? (
            <p className={cx(kit.row, 'flex items-center gap-2 text-copy text-muted')}>{failed ? tr('labib.accounts.err.load') : <><kit.Spinner size={14} /> {tr('labib.accounts.loading')}</>}</p>
          ) : list.accounts.map((a) => (
            <div key={a.id}>
              <AccountRow
                kit={kit} account={a} provider={p} bots={bots} readOnly={false} others={botsElsewhere(list, a.id).length > 0} now={now} lang={lang}
                renaming={renaming === a.id} signingNow={signing?.id === a.id} onRenameDone={(label) => void rename(a, label)}
                onAction={(m) => {
                  if (m === 'rename') setRenaming(a.id);
                  else if (m === 'useForAll') void useForAll(a, botsElsewhere(list, a.id));
                  else if (m === 'signOut') signOut(a);
                  else remove(a);
                }}
                onSignIn={(methodId) => void startSignIn(a.id, methodId)}
              />
              {refused?.id === a.id ? <p role="alert" className={cx(kit.row, 'selectable text-ui text-danger')}>{tr('labib.accounts.err.signOut')}{refused.message ? <> <bdi className="text-muted">{refused.message}</bdi></> : null}</p> : null}
              {signing?.id === a.id ? (
                <SignInPanel
                  kit={kit} bridge={bridge} name={signingAccount ? accountName(tr, signingAccount) : ''} login={signing.login}
                  {...(signing.error !== undefined ? { error: signing.error } : {})} here={here}
                  onRetry={() => void startSignIn(a.id, signing.methodId)} onClose={closeSignIn} onSent={(l) => setSigning({ ...signing, login: l })}
                />
              ) : null}
            </div>
          ))}
        </kit.SettingsCard>
      </kit.SettingsGroup>

      {list && isPoolAgent(providerId) ? (
        <kit.SettingsGroup>
          <kit.SettingRow title={tr('labib.accounts.pool')} description={tr('labib.accounts.pool.desc')}>
            <kit.Switch label={tr('labib.accounts.pool')} checked={list.pool} onChange={(v) => void setPool(v)} />
          </kit.SettingRow>
        </kit.SettingsGroup>
      ) : null}

      {list?.members ? <MembersGroup kit={kit} members={list.members} /> : null}

      {keyMethod ? (
        <kit.SettingsGroup>
          <kit.SettingRow title={tr('labib.accounts.key')} description={keySaved(p, keyMethod) ? tr('labib.accounts.key.saved') : tr(`labib.accounts.key.none.${providerId}`)}>
            {readOnly ? null : keySaved(p, keyMethod) ? (
              <>
                <kit.Button size="xs" variant="ghost" onClick={() => bridge.confirm({
                  title: tr('labib.accounts.key.remove'), body: tr('labib.accounts.key.saved'), confirmLabel: tr('labib.accounts.key.remove'), danger: true,
                  onConfirm: async () => { await bridge.call('providers.clearKeys', { id: providerId }); },
                })}>{tr('labib.accounts.key.remove')}</kit.Button>
                <kit.Button size="xs" variant="outline" onClick={() => setKeysFor(keyMethod)}>{tr('labib.accounts.key.replace')}</kit.Button>
              </>
            ) : <kit.Button size="xs" variant="outline" onClick={() => setKeysFor(keyMethod)}>{tr('labib.accounts.key.paste')}</kit.Button>}
          </kit.SettingRow>
        </kit.SettingsGroup>
      ) : null}

      <kit.SettingsGroup title={tr('labib.accounts.runtime')}>
        <kit.SettingRow
          title={<>{tr('labib.accounts.runtime.version')} <bdi dir="ltr" className="font-mono text-note font-normal text-fg-2">{runtime.version ? `v${runtime.version}` : tr('labib.accounts.runtime.unknown')}</bdi></>}
          description={runtime.newer ? tr('labib.accounts.runtime.available', { version: `v${runtime.newer}` }) : undefined}
        >
          {readOnly ? null : (
            <>
              {runtime.canUpdate ? (
                <kit.Button size="xs" variant="primary" icon={kit.icons.download} loading={updating || runtime.updating}
                  onClick={async () => { setUpdating(true); await bridge.update(p); setUpdating(false); }}>
                  {updating || runtime.updating ? tr('labib.accounts.runtime.updating') : tr('labib.accounts.runtime.update')}
                </kit.Button>
              ) : null}
              <kit.Button size="xs" variant="outline" icon={kit.icons.update} loading={checking}
                onClick={async () => { setChecking(true); await bridge.checkUpdates(); setChecking(false); }}>
                {tr('labib.accounts.runtime.check')}
              </kit.Button>
            </>
          )}
        </kit.SettingRow>
      </kit.SettingsGroup>

      {hasTuning(providerId) && tuning ? <TuningGroups kit={kit} view={tuningView(tuning)} readOnly={readOnly} onSet={(patch) => void setTuningPatch(patch)} /> : null}

      {keysFor ? <kit.KeysDialog provider={p} method={keysFor} onClose={() => setKeysFor(null)} /> : null}
    </div>
  );
}
