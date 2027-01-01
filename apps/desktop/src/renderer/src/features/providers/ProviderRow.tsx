import { useState } from 'react';
import { Download, Globe, KeyRound, LogIn, LogOut, MoreHorizontal, RefreshCw, Terminal } from '../../components/ui/icons';
import { FREE_MODELS_ACCOUNT, providerBase, type AuthMethod, type Provider } from '@appubot/protocol';
import { deviceSignIn, providerLogin, signsInHere } from '@appubot/chat-core';
import { Badge, Button, Menu, cn, type MenuItem } from '../../components/ui';
import { call, confirm } from '../../lib/actions';
import { TERMINAL } from '../../lib/platform';
import { computerPhrase, thisMachineWords, useThisComputer } from '../cloud/thisComputer';
import { pushToast, setState } from '../../lib/store';

import { KeysDialog } from './KeysDialog';
import { CloudLoginButton, CloudSignInDialog, SignInDialog, signInOnDesktop } from '../cloud/CloudAgentLogin';
import { useCloudLink } from '../cloud/cloudClient';
// LABIB: an agent's Install and Log in in the window's language (labib.agent.*: setup's AI step shows them too)
import { t } from '@appubot/chat-core';
import { authMethodWords, iso } from '@labib/ui/onboarding';
import { loginViewWords } from './loginWords'; // LABIB: the status badge in the interface's language
import { forgetChoices } from './useChoices';

export { ProviderLogo, ProviderMark } from './providerLogos';

/**
 * Re-check install, version and login (all agents, or `ids`); the list comes back whole. `signIn` also starts those of
 * `ids` that can't be asked whether they are signed in, to see.
 */
export async function refreshProviders(ids?: string[], signIn = false): Promise<void> {
  const list = await call('providers.refresh', ids ? { ids, ...(signIn ? { signIn } : {}) } : {}, { errorTitle: t('labib.agentLogin.refreshFailed') });
  if (list) {
    forgetChoices((id) => !ids || ids.includes(id));
    setState({ providers: list });
  }
}

/**
 * The status on the name line: "Logged in · s***@example.com · Max" (green), "Not logged in" (amber), "Not installed",
 * "Installed" when the login can't be told, "Error".
 */
export function ProviderStatusBadge({ provider, className }: { provider: Provider; className?: string }) {
  const v = loginViewWords(providerLogin(provider)); // LABIB: in the interface's language (labib.ft.login.*)
  const text = v.kind === 'logged_in' && v.detail ? `${v.label} · ${v.detail}` : v.label;
  return (
    <Badge tone={v.tone} className={cn('min-w-0', className)}>
      <span className="truncate" title={v.detail ? `${v.label} · ${v.detail}` : undefined}>{text}</span>
    </Badge>
  );
}

/**
 * The row's actions (its status is ProviderStatusBadge): Install when missing; Log in when logged out (quieter when
 * the login can't be told), a menu of its logins when it has several; a login that is a key opens `KeysDialog`; when
 * logged in, a ⋯ menu with Log in again, Log out if the agent can be signed out from here, and Remove saved key. Then
 * a per-agent refresh, which also starts an agent that can't be asked whether it is signed in, to see. `compact`
 * (onboarding's agent cards) keeps only Install / Log in.
 */
export function ProviderActions({ provider: p, className, compact }: { provider: Provider; className?: string; compact?: boolean }) {
  const [busy, setBusy] = useState<'install' | 'auth' | 'refresh' | null>(null);
  /** on the cloud computer an install goes straight on into the sign-in (one press) */
  const [signIn, setSignIn] = useState(false);
  const [keysFor, setKeysFor] = useState<AuthMethod | null>(null);
  /** this computer's agent signing in to its account in the app (`SignInDialog`), with the login it runs */
  const [hereFor, setHereFor] = useState<{ method: AuthMethod | undefined } | null>(null);
  const v = providerLogin(p);
  const methods = p.authMethods;
  // on the cloud computer: Claude Code's token from this Mac, Codex's device code, or the cloud desktop
  const onCloud = useCloudLink((s) => s.computer === 'cloud');
  const computer = useThisComputer();

  const install = async () => {
    setBusy('install');
    // on an AppuBot Cloud computer the install runs there and the call ends when it is done (a minute or two)
    const r = await call('providers.install', { id: p.id }, { errorTitle: t('labib.agent.installFailed', { name: iso(p.name) }), timeoutMs: 15 * 60_000 });
    if (r && onCloud && r.ok && deviceSignIn(p)) { await refreshProviders([p.id]); setSignIn(true); }
    else if (r && r.terminal) pushToast({ title: t('labib.agent.installingTitle', { name: iso(p.name) }), body: r.output.slice(-240) || t('labib.agent.installSteps', { terminal: iso(TERMINAL) }), level: 'info' });
    // installed by AppuBot itself (its own download or its maker's installer): the row reads "Not logged in" now
    else if (r) pushToast({ title: t(r.ok ? 'labib.agent.installedNow' : 'labib.agent.notInstalledNow', { name: iso(p.name) }), body: r.output.slice(-240), level: r.ok ? 'success' : 'warning' });
    setBusy(null);
  };
  const login = async (m: AuthMethod | undefined = methods[0]) => {
    if (m?.vars?.length) return setKeysFor(m);
    if (signsInHere(p, m)) return setHereFor({ method: m });
    // LABIB: OpenCode's own menu, on the cloud computer's screen; a company's shared one takes no one's sign-in
    if (onCloud) return useCloudLink.getState().team ? setHereFor({ method: m }) : void signInOnDesktop(p, m);
    setBusy('auth');
    const r = await call('providers.authenticate', { id: p.id, methodId: m?.id }, { errorTitle: t('labib.agent.logInFailed', { name: iso(p.name) }) });
    if (r) pushToast({ title: r.ok ? t('labib.agent.logInTitle', { name: iso(p.name) }) : t('labib.agent.finishLogIn'), body: r.message ?? t('labib.agent.logInSteps', { terminal: iso(TERMINAL) }), level: 'info' });
    setBusy(null);
  };
  const logout = () =>
    confirm({
      title: t('labib.agentLogin.logOut.title', { name: iso(p.name) }),
      // LABIB: OpenCode's default account goes on with the free models
      body: p.id === 'opencode' ? t('labib.accounts.signOutFree') : onCloud
        ? t('labib.agentLogin.logOut.cloud', { name: iso(p.name), computer: computerPhrase(computer) })
        : t('labib.agentLogin.logOut.here', { name: iso(p.name), machine: thisMachineWords(), terminal: iso(TERMINAL) }),
      confirmLabel: t('labib.agentLogin.menu.logOut'),
      danger: true,
      onConfirm: async () => {
        const r = await call('providers.logout', { id: p.id }, { errorTitle: t('labib.agentLogin.logOut.failed', { name: iso(p.name) }) });
        if (r) pushToast({ title: t(r.ok ? 'labib.agentLogin.logOut.done' : 'labib.agentLogin.logOut.failed', { name: iso(p.name) }), body: r.message, level: r.ok ? 'success' : 'warning' });
      },
    });
  const clearKeys = () =>
    confirm({
      title: t('labib.agentLogin.removeKey.title', { name: iso(p.name) }),
      body: t('labib.agentLogin.removeKey.line', { name: iso(p.name) }),
      confirmLabel: t('labib.agentLogin.removeKey.confirm'),
      danger: true,
      onConfirm: async () => { await call('providers.clearKeys', { id: p.id }, { errorTitle: t('labib.agentLogin.removeKey.failed', { name: iso(p.name) }) }); },
    });
  /** each login, for the menu of an agent that has several */
  // LABIB: each login in the window's language (authMethodWords: the core's English, said by the login's id)
  const loginItems: MenuItem[] = methods.map((m) => {
    const w = authMethodWords(m);
    return {
      label: w.name,
      icon: m.vars?.length ? KeyRound : m.kind === 'terminal' && !signsInHere(p, m) ? Terminal : Globe,
      ...(w.hint ? { hint: w.hint } : {}),
      onSelect: () => void login(m),
    };
  });
  // LABIB: OpenCode's plans, each signed in to by name, on a cloud computer too
  const manyPlans = providerBase(p.id) === 'opencode' && loginItems.length > 0;
  const loginButton = (variant: 'secondary' | 'ghost') => onCloud && !manyPlans ? (
    <CloudLoginButton provider={p} variant={variant} onKeys={setKeysFor} />
  ) : methods.length > 1 ? (
    <Menu
      className="min-w-[220px]"
      items={loginItems}
      trigger={(tr) => <Button {...tr} size="sm" variant={variant} icon={LogIn} loading={busy === 'auth'}>{t('labib.agent.logIn')}</Button>}
    />
  ) : (
    <Button size="sm" variant={variant} icon={LogIn} loading={busy === 'auth'} onClick={() => void login()}>{t('labib.agent.logIn')}</Button>
  );

  // LABIB: OpenCode reads as ready with nobody signed in (its free models), so its plans are offered here, on a cloud
  // computer too; and an account menu with nothing in it isn't shown (it opened as an empty box)
  const onFree = manyPlans && p.auth?.account === FREE_MODELS_ACCOUNT && !p.keysSaved.length;
  const accountItems: MenuItem[] = [
    ...(onCloud && !manyPlans ? [] : manyPlans || methods.length > 1 ? loginItems.map((it) => ({ ...it, label: t('labib.agentLogin.menu.logInWith', { method: iso(it.label) }) })) : [{ label: t('labib.agentLogin.menu.logInAgain'), icon: LogIn, onSelect: () => void login() }]),
    // some CLIs (Copilot) have no sign-out command we can run
    ...(p.canLogOut ? [{ label: t('labib.agentLogin.menu.logOut'), icon: LogOut, danger: true, onSelect: logout }] : []),
    ...(p.keysSaved.length ? [{ label: t('labib.agentLogin.menu.removeKey'), icon: KeyRound, danger: true, onSelect: clearKeys }] : []),
  ];

  return (
    <div className={cn('flex min-w-0 items-center gap-1.5', className)}>
      {signIn ? <CloudSignInDialog provider={p} onClose={() => setSignIn(false)} /> : null}
      {v.kind === 'not_installed' ? (
        <Button size="sm" variant="secondary" icon={Download} loading={busy === 'install' || !!p.installing} onClick={() => void install()}>{t(p.installing ? 'labib.agent.installing' : onCloud && deviceSignIn(p) ? 'labib.agent.installAndLogIn' : 'labib.agent.install')}</Button>
      ) : v.login === 'primary' ? loginButton('secondary') : null}
      {v.login === 'secondary' ? loginButton('ghost') : null}
      {v.kind === 'logged_in' && !compact && onFree ? (
        <Menu
          className="min-w-[260px]"
          items={loginItems}
          trigger={(tr) => <Button {...tr} size="sm" variant="secondary" icon={LogIn} loading={busy === 'auth'}>{t('labib.agent.logIn')}</Button>}
        />
      ) : v.kind === 'logged_in' && !compact && accountItems.length ? (
        <Menu
          className="min-w-[200px]"
          items={accountItems}
          trigger={(tr) => <Button {...tr} size="icon-sm" variant="ghost" icon={MoreHorizontal} aria-label={t('labib.agentLogin.menu.account', { name: p.name })} title={t('labib.agentLogin.menu.accountTitle')} loading={busy === 'auth'} />}
        />
      ) : null}
      {!compact ? (
        <Button
          size="icon-sm" variant="ghost" icon={RefreshCw} aria-label={t('labib.agent.checkName', { name: p.name })} title={t('labib.agent.checkAgain')}
          loading={busy === 'refresh'}
          onClick={async () => { setBusy('refresh'); await refreshProviders([p.id], !p.auth && !p.builtin); setBusy(null); }}
        />
      ) : null}
      {keysFor ? <KeysDialog provider={p} method={keysFor} onClose={() => setKeysFor(null)} /> : null}
      {hereFor ? <SignInDialog provider={p} method={hereFor.method} onClose={() => setHereFor(null)} /> : null}
    </div>
  );
}
