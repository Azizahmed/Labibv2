/**
 * Profile rows in Settings › Providers' agent list: more than one account of Claude Code, Codex, OpenCode or Google Antigravity.
 * Each profile is the same agent with a config folder of its own (its own login, settings and sessions), like Synara's
 * Claude profiles. Under an agent that has them come its profiles (ProviderItem), then the folders found on this Mac
 * (Synara's, `~/.claude-*`, `~/.codex-*`) with Add, which keeps them as they are, already signed in; then "Add
 * profile", which makes an empty folder and opens its login (in Terminal, or Antigravity's own in the browser; LABIB: OpenCode's in the app, with a link and a code).
 */
import { useEffect, useState } from 'react';
import { Plus, X } from '../../components/ui/icons';
import { isOpenCodeSignIn, type FoundProfile, type Provider } from '@appubot/protocol';
import { Badge, Button, Icon, Input, cn } from '../../components/ui';
import { call } from '../../lib/actions';
import { TERMINAL } from '../../lib/platform';
import { byId, pushToast, setState, upsertBy, useStore } from '../../lib/store';
import { ProviderMark } from './ProviderRow';
import { useCloudLink } from '../cloud/cloudClient';
import { CloudSignInDialog, SignInDialog } from '../cloud/CloudAgentLogin';
import { deviceSignIn } from '@appubot/chat-core';
import { SETTINGS_ROW, SETTINGS_ROW_DESCRIPTION, SETTINGS_ROW_TITLE } from '../settings/sections/shared';
// LABIB: the rows in the interface's language (labib.ft.pf.*), names kept whole, logical indent
import { t } from '../../lib/i18n';
import { iso } from '@labib/ui/appWords';

// LABIB: a source's label is `labib.ft.pf.source.<source>`
const sourceLabel = (s: FoundProfile['source']): string => t(`labib.ft.pf.source.${s}`);
/** a profile row: indented under its agent */
export const PROFILE_ROW = cn(SETTINGS_ROW, 'ps-9'); // LABIB: ps

/** `~` for the home folder in a path shown to the user. */
export function shortPath(path: string, home?: string): string {
  return home && (path === home || path.startsWith(`${home}/`)) ? `~${path.slice(home.length)}` : path;
}

function added(p: Provider): void {
  setState((s) => ({ providers: upsertBy(s.providers, p, byId) }));
}

/** Profile folders on this Mac not added yet, looked for again whenever a profile comes or goes. */
export function useFoundProfiles(): FoundProfile[] {
  const profileCount = useStore((s) => s.providers.filter((p) => p.profile).length);
  const [found, setFound] = useState<FoundProfile[]>([]);
  useEffect(() => {
    let live = true;
    void call('providers.profiles', {}, { errorTitle: t('labib.ft.pf.lookFailed') /* LABIB: Arabic */ }).then((r) => { if (live && r) setFound(r.found); });
    return () => { live = false; };
  }, [profileCount]);
  return found;
}

/** A profile folder found on this Mac: Add keeps it as it is (already signed in). */
export function FoundProfileRow({ found: f, base }: { found: FoundProfile; base: Provider }) {
  const home = useStore((s) => s.system?.homeDir);
  const [busy, setBusy] = useState(false);
  return (
    <div className={cn(PROFILE_ROW, 'flex items-center gap-3')}>
      <ProviderMark provider={{ id: f.of, name: f.name }} size={28} className="opacity-60" />
      <div className="min-w-0 flex-1">
        <div className="flex min-w-0 items-center gap-2">
          <span className={cn('max-w-[55%] shrink-0 truncate text-fg-2', SETTINGS_ROW_TITLE)} title={f.name}>{f.name}</span>
          {/* LABIB: Arabic; the path kept whole */}
          <Badge tone="neutral" className="shrink-0">{sourceLabel(f.source)}</Badge>
          <span className="min-w-0 truncate text-note text-muted">{t('labib.ft.pf.notAdded')}</span>
        </div>
        <p className={cn('selectable mt-0.5 truncate font-mono text-note', SETTINGS_ROW_DESCRIPTION)} title={f.home}>{iso(shortPath(f.home, home))}</p>
      </div>
      <Button
        size="xs" variant="outline" icon={Plus} loading={busy}
        onClick={async () => {
          setBusy(true);
          const p = await call('providers.addProfile', { of: f.of, name: f.name, home: f.home }, { errorTitle: t('labib.ft.pf.addFailed', { name: iso(f.name) }), success: t('labib.ft.pf.added', { agent: iso(base.name), name: iso(f.name) }) }); // LABIB: Arabic
          setBusy(false);
          if (p) added(p);
        }}
      >
        {t('labib.ft.pf.add') /* LABIB: Arabic */}
      </Button>
    </div>
  );
}

/** "Add profile" under an agent: a name, then a new empty profile whose login opens (in Terminal, or the agent's own in the browser). */
export function AddProfileRow({ base }: { base: Provider }) {
  const [open, setOpen] = useState(false);
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  // on the cloud computer its login runs there for this Mac (CloudAgentLogin), never on the cloud's own screen
  const onCloud = useCloudLink((s) => s.computer === 'cloud');
  const [signIn, setSignIn] = useState<Provider | null>(null);
  const submit = async () => {
    const n = name.trim();
    if (!n) return;
    setBusy(true);
    const p = await call('providers.addProfile', { of: base.id, name: n }, { errorTitle: t('labib.ft.pf.addProfileFailed') /* LABIB: Arabic */ });
    if (p) {
      added(p);
      if (base.id === 'opencode' || (onCloud && deviceSignIn(p))) setSignIn(p); // LABIB: OpenCode
      else {
        // LABIB: Arabic (the agent's sign-in words, as its row says them)
        const r = await call('providers.authenticate', { id: p.id }, { errorTitle: t('labib.ft.pf.logInFailed', { name: iso(p.name) }) });
        if (r) pushToast({ title: r.ok ? t('labib.agent.logInTitle', { name: iso(p.name) }) : t('labib.agent.finishLogIn'), body: r.message, level: 'info' });
      }
      setName('');
      setOpen(false);
    }
    setBusy(false);
  };

  // LABIB: OpenCode's own account first; its row offers the other plans
  const dialog = !signIn ? null : base.id === 'opencode'
    ? <SignInDialog provider={signIn} method={signIn.authMethods.find((m) => isOpenCodeSignIn(m.id))} onClose={() => setSignIn(null)} />
    : <CloudSignInDialog provider={signIn} onClose={() => setSignIn(null)} />;
  if (!open) {
    return (
      <>
      {dialog}
      <button
        type="button"
        onClick={() => setOpen(true)}
        className={cn(PROFILE_ROW, 'flex w-full items-center gap-3 text-start text-copy text-muted hover:bg-fg/2 hover:text-fg')}
      >
        <span className="ab-pill flex size-7 shrink-0 items-center justify-center rounded-[10px] border border-dashed border-[color-mix(in_srgb,var(--ab-fg)_22%,transparent)]">
          <Icon icon={Plus} size={14} />
        </span>
        {/* LABIB: minimal single-line add-profile action */}
        <span className="truncate">{t('labib.ft.pf.addProfile', { name: iso(base.name) })}</span>
      </button>
      </>
    );
  }
  return (
    <form className={cn(PROFILE_ROW, 'flex items-center gap-2')} onSubmit={(e) => { e.preventDefault(); void submit(); }}>
      <ProviderMark provider={base} size={28} />
      <Input
        // LABIB: Arabic
        value={name} autoFocus dir="auto" maxLength={40} placeholder={t('labib.ft.pf.namePlaceholder')} aria-label={t('labib.ft.pf.nameLabel')} className="min-w-0 flex-1"
        onChange={(e) => setName(e.target.value)}
        onKeyDown={(e) => { if (e.key === 'Escape') { setOpen(false); setName(''); } }}
      />
      <Button type="submit" size="xs" variant="secondary" icon={Plus} disabled={!name.trim()} loading={busy} title={base.builtin && base.id !== 'opencode' ? t('labib.ft.pf.addsIn', { terminal: iso(TERMINAL) }) : t('labib.ft.pf.adds')}>
        {t('labib.ft.pf.addLogIn') /* LABIB: Arabic */}
      </Button>
      <Button size="icon-sm" variant="ghost" icon={X} aria-label={t('labib.ft.pf.cancel')} onClick={() => { setOpen(false); setName(''); }} />
    </form>
  );
}
