import { Fragment, useState } from 'react';
import { ArrowUp, Download, Globe, HardDrive, Pencil, Plus, RefreshCw, Trash2 } from '../../../components/ui/icons';
import type { ModelEndpoint, Provider, RegistryAgent } from '@appubot/protocol';
import { providerLogin } from '@appubot/chat-core';
import { Badge, Button, Icon, Input, Switch, cn } from '../../../components/ui';
import { call, confirm, toastCallError } from '../../../lib/actions';
import { updateAgent, updateFailureText, type AgentUpdateResult } from '../../providers/agentUpdates';
import { optimisticCall } from '../../../lib/optimistic';
// LABIB: this computer's name comes from settingsWords' here(), in the interface's language
import { native } from '../../../lib/native';
import { byId, pushToast, setState, upsertBy, useStore } from '../../../lib/store';
import { ProviderActions, ProviderMark, ProviderStatusBadge, refreshProviders } from '../../providers/ProviderRow';
import { AddCustomDialog, type AddCustomStep } from '../../providers/AddCustomDialog';
import { DeleteButton } from '../../../components/rare/DeleteButton';
import { reloadEndpoints, useEndpoints } from '../../providers/endpoints';
import { RegistryCatalog, useRegistry, type Registry } from '../../providers/RegistryCatalog';
import { AddProfileRow, FoundProfileRow, PROFILE_ROW, useFoundProfiles } from '../../providers/ProfilesGroup';
import { ACP_REGISTRY, PROFILE_HOME_ENV } from '@appubot/protocol';
import { settingAnchorId } from '../nav';
import { cloudAgentsNote } from '../../cloud/CloudAgentLogin'; // LABIB: the note in the interface's language
import { SETTINGS_ROW, SETTINGS_ROW_DESCRIPTION, SETTINGS_ROW_TITLE, SettingsCard, SettingsEmptyState, SettingsGroup } from './shared';
// LABIB: an agent's own page (contract 4B, @labib/ui accounts): its accounts and pool, key, version, cache and context
import { AgentPage, openAgentPage, useAgentPage, type AccountsBridge, type AccountsKit } from '@labib/ui/accounts';
import { isAccountAgent } from '@appubot/protocol';
import { Check, Copy, ExternalLink, LogIn, LogOut, MoreHorizontal, ChevronLeft, Users } from '../../../components/ui/icons';
import { Menu, Select, Spinner } from '../../../components/ui';
import { SettingRow, SettingsSegmented } from './shared';
import { KeysDialog } from '../../providers/KeysDialog';
import { gateway } from '../../../lib/gateway';
import { t } from '../../../lib/i18n';
import { useCloudLink } from '../../cloud/cloudClient';
import { useCloud } from '../../cloud/cloudAccount';
// LABIB: the page in the interface's language (labib.set.prov.*, العربية 6)
import { dateWords, here as hereWords, keep, st, stn } from '../settingsWords';

// LABIB: what the agent's page draws with, and how it reaches the computer on screen
const LABIB_ACCOUNTS_KIT: AccountsKit = {
  SettingsGroup, SettingsCard, SettingRow, Segmented: SettingsSegmented, Button, Input, Select, Switch, Badge, Menu, Spinner, Icon, ProviderMark, KeysDialog,
  icons: { plus: Plus, more: MoreHorizontal, back: ChevronLeft, copy: Copy, check: Check, external: ExternalLink, update: ArrowUp, download: Download, pencil: Pencil, trash: Trash2, login: LogIn, logout: LogOut, agents: Users },
  row: SETTINGS_ROW, rowTitle: SETTINGS_ROW_TITLE, rowDescription: SETTINGS_ROW_DESCRIPTION,
};
const LABIB_ACCOUNTS_BRIDGE: AccountsBridge = {
  call, confirm, onEvent: (fn) => gateway().onAny(fn), openExternal: (url) => void native().openExternal(url), copy: (text) => void navigator.clipboard.writeText(text),
  checkUpdates: () => checkUpdates(), update: (p) => updateProvider(p),
  ...(native().authRelay ? { catchRelay: (r) => native().authRelay!(r), cancelRelay: (port) => void native().authRelayCancel?.(port).catch(() => undefined) } : {}),
};
/** LABIB: a team's member, on the team's computer: their own accounts are theirs to manage; the computer's settings only show */
function useTeamMember(): boolean {
  const team = useCloudLink((s) => (s.computer === 'cloud' ? s.team : undefined));
  return useCloud((s) => !!team && s.view?.teams?.find((x) => x.team.id === team)?.team.role === 'member');
}

/** where an agent that only installs with npm sends someone without Node.js */
const NODE_DOWNLOAD = 'https://nodejs.org/en/download';

function upsertParams(p: Provider, patch: Partial<Provider> = {}) {
  const next = { ...p, ...patch };
  return {
    id: next.id, name: next.name, description: next.description, command: next.command, args: next.args,
    env: next.env, icon: next.icon, enabled: next.enabled, installHint: next.installHint,
  };
}

async function setEnabled(p: Provider, enabled: boolean): Promise<void> {
  await optimisticCall('providers.upsert', upsertParams(p, { enabled }), [{ kind: 'patch', coll: 'providers', id: p.id, fields: { enabled } }], {
    errorTitle: st('couldNotUpdate', { name: keep(p.name) }), answered /* LABIB: in the interface's language */: (x) => ({ coll: 'providers', entity: x }),
  });
}

function removeProvider(p: Provider, baseName?: string): void {
  confirm({
    // LABIB: in the interface's language
    title: st('prov.removeQ', { name: keep(p.name) }),
    body: p.profile
      ? st('prov.removeProfile', { agent: baseName ? keep(baseName) : st('prov.theAgent'), ...hereWords() })
      : st('prov.removeBody'),
    confirmLabel: st('remove'),
    danger: true,
    onConfirm: async () => {
      // LABIB: in the interface's language (العربية 6)
      const res = await call('providers.delete', { id: p.id }, { errorTitle: st('couldNotRemove', { name: keep(p.name) }), success: st('removed', { name: keep(p.name) }) });
      if (res) setState((s) => ({ providers: s.providers.filter((x) => x.id !== p.id) }));
    },
  });
}

/** Look for newer versions of every agent (npm, Homebrew, the ACP registry); says what it found. */
async function checkUpdates(): Promise<void> {
  const list = await call('providers.checkUpdates', {}, { errorTitle: st('couldNotCheck') }); // LABIB: in the interface's language
  if (!list) return;
  setState({ providers: list });
  const out = list.filter((p) => p.updateAvailable);
  const failed = list.find((p) => p.update?.error);
  // LABIB: in the interface's language
  pushToast(out.length
    ? { title: out.length === 1 ? st('prov.updateFor', { name: keep(out[0]!.name) }) : stn('prov.updates', out.length), level: 'info' }
    : failed
      // LABIB: in the interface's language (العربية 6)
      ? { title: st('prov.notEvery'), body: `${failed.name}: ${failed.update!.error}`, level: 'warning' }
      : { title: st('prov.upToDate'), level: 'success' });
}

/** Update an agent to its newest version (`providers.update` waits for the install, which can take minutes). */
async function updateProvider(p: Provider): Promise<void> {
  let r: AgentUpdateResult;
  try { r = await updateAgent(p); } catch (e) { toastCallError(e, st('couldNotUpdate', { name: keep(p.name) })); return; } // LABIB: in the interface's language
  // the agent's own update notice, when it's up, already tells the outcome
  if (useStore.getState().toasts.some((t) => t.id === `agent-update:${p.id}`)) return;
  // LABIB: in the interface's language
  pushToast(r.ok
    ? { title: st('prov.updated', { name: keep(p.name) }), body: r.message, level: 'success' }
    : { title: st('couldNotUpdate', { name: keep(p.name) }), body: updateFailureText(r), level: r.message && !r.output ? 'warning' : 'error' });
}

/**
 * The newer version to offer, if any: the gateway's check (`updateAvailable`), else, for an agent from the ACP
 * registry, the catalog's newer entry (seen before the first check runs).
 */
function newerVersion(p: Provider, registry: Registry): { from?: string; to: string } | undefined {
  if (p.updateAvailable && p.latestVersion) return { from: p.update?.current, to: p.latestVersion };
  const entry: RegistryAgent | undefined = p.registry ? registry.byProvider.get(p.id) : undefined;
  return entry && entry.version !== p.registry?.version ? { from: p.registry?.version, to: entry.version } : undefined;
}

/** A profile's name, edited in place (Enter saves, Escape cancels). */
function RenameProfile({ provider: p, onDone }: { provider: Provider; onDone: () => void }) {
  const current = p.profile?.name ?? p.profileName ?? st('prov.main'); // LABIB: in the interface's language
  const [name, setName] = useState(current);
  const save = async () => {
    const n = name.trim();
    if (n && n !== current) {
      const res = await call('providers.renameProfile', { id: p.id, name: n }, { errorTitle: st('prov.couldNotRename') }); // LABIB: in the interface's language
      if (res) setState((s) => ({ providers: upsertBy(s.providers, res, byId) }));
    }
    onDone();
  };
  return (
    <Input
      value={name} autoFocus maxLength={40} aria-label={st('prov.profileName') /* LABIB: in the interface's language */} dir="auto" className="h-7 w-48 text-copy"
      onChange={(e) => setName(e.target.value)}
      onBlur={() => void save()}
      onKeyDown={(e) => { if (e.key === 'Enter') void save(); if (e.key === 'Escape') onDone(); }}
    />
  );
}

/** Minimal single-line row for an active agent: icon, name, account/status badge, update button (when available), actions and toggle. */
function ProviderItem({ provider: p, registry }: { provider: Provider; registry: Registry }) {
  const baseName = useStore((s) => (p.profile ? s.providers.find((x) => x.id === p.profile!.of)?.name : undefined));
  const [renaming, setRenaming] = useState(false);
  const newer = p.profile ? undefined : newerVersion(p, registry);
  // an agent with profiles names its own, default one too ("Claude Code · Main")
  const hasProfiles = !p.profile && !!PROFILE_HOME_ENV[p.id];
  const [updating, setUpdating] = useState(false);
  const canUpdate = !!newer && (!!p.registry || !!p.update?.via);
  const missing = providerLogin(p).kind === 'not_installed';
  const updateBusy = updating || !!p.update?.running || (!!p.registry && registry.adding.has(p.registry.id));
  const updateTooltip = newer ? `${newer.from ? `v${newer.from} → ` : ''}v${newer.to}` : undefined;
  return (
    <div className={cn(p.profile ? PROFILE_ROW : SETTINGS_ROW, 'flex items-center gap-3')}>
      <ProviderMark provider={p} size={p.profile ? 26 : 32} />
      <div className="min-w-0 flex-1">
        <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
          {renaming ? <RenameProfile provider={p} onDone={() => setRenaming(false)} /> : (
            <span className={cn('max-w-full min-w-0 truncate', SETTINGS_ROW_TITLE)} title={p.name}>
              {p.profile ? p.profile.name : p.name}
              {hasProfiles ? <span className="font-normal text-fg-2"> · {p.profileName ?? st('prov.main')}</span> : null}
            </span>
          )}
          <ProviderStatusBadge provider={p} />
        </div>
        {missing && p.installNeeds === 'node' ? (
          <p className="mt-1 text-ui leading-snug text-warning">
            {st('prov.needsNode', hereWords())}{' '}
            <button type="button" className="text-fg-2 underline underline-offset-2 hover:text-fg" onClick={() => void native().openExternal(NODE_DOWNLOAD)}>{st('prov.getNode')}</button>
          </p>
        ) : null}
        {p.lastError ? <p className="selectable mt-1 line-clamp-2 text-ui leading-snug text-danger">{p.lastError}</p> : null}
        {p.update?.error ? <p className="selectable mt-1 line-clamp-2 text-ui leading-snug text-warning" title={p.update.error}>{p.update.error}</p> : null}
      </div>
      <div className="flex shrink-0 items-center gap-2">
        {canUpdate ? (
          <Button
            size="xs" variant="secondary" icon={ArrowUp}
            loading={updateBusy}
            title={updateTooltip}
            onClick={async () => { setUpdating(true); await updateProvider(p); setUpdating(false); }}
          >
            {updateBusy ? st('prov.updating') : st('prov.updateAvailable')}
          </Button>
        ) : newer ? (
          <span title={updateTooltip}><Badge tone="accent" dot>{st('prov.updateAvailable')}</Badge></span>
        ) : null}
        {/* LABIB: Claude Code's, Codex's and OpenCode's own page: their accounts, the pool, key, version, cache and context */}
        {isAccountAgent(p.id) ? <Button size="xs" variant="outline" title={t('labib.accounts.openTitle', { agent: p.name })} onClick={() => openAgentPage(p.id)}>{t('labib.accounts.open')}</Button> : null}
        <ProviderActions provider={p} />
        {p.profile || hasProfiles ? (
          <Button size="icon-sm" variant="ghost" icon={Pencil} aria-label={st(hasProfiles ? 'prov.renameProfile' : 'renameName', { name: keep(p.name) })} title={st('rename')} onClick={() => setRenaming(true)} />
        ) : null}
        {!p.builtin ? (
          <Button size="icon-sm" variant="danger" icon={Trash2} aria-label={st('removeName', { name: keep(p.name) })} title={st('remove')} onClick={() => removeProvider(p, baseName)} />
        ) : null}
        <Switch label={st('prov.enable', { name: keep(p.name) })} checked={p.enabled} onChange={(v) => void setEnabled(p, v)} />
      </div>
    </div>
  );
}

/** Asked in place by the row's own bin (Rare UI's delete button). Bots on one of its models go back to OpenCode's default. */
async function removeEndpoint(e: ModelEndpoint): Promise<void> {
  const res = await call('endpoints.delete', { id: e.id }, { errorTitle: st('couldNotRemove', { name: keep(e.name) }), success: st('removed', { name: keep(e.name) }) }); // LABIB: in the interface's language
  if (res) await Promise.all([reloadEndpoints(), refreshProviders()]);
}

/** A custom model server: name, address and models, with Edit and Remove. */
function EndpointItem({ endpoint: e, onEdit }: { endpoint: ModelEndpoint; onEdit: () => void }) {
  const models = e.models.length === 1 ? e.models[0]! : stn('prov.models', e.models.length); // LABIB: in the interface's language
  return (
    <div className={cn(SETTINGS_ROW, 'flex items-center gap-3')}>
      <span className="flex size-[34px] shrink-0 items-center justify-center rounded-full bg-surface-2 text-fg-2">
        <Icon icon={e.kind === 'openai' ? Globe : HardDrive} size={17} />
      </span>
      <div className="min-w-0 flex-1">
        <div className="flex min-w-0 items-center gap-2">
          <span className={cn('truncate', SETTINGS_ROW_TITLE)}>{e.name}</span>
          <Badge tone="neutral" className="shrink-0">OpenCode</Badge>
        </div>
        <p className={cn('mt-0.5 truncate', SETTINGS_ROW_DESCRIPTION)} title={e.models.join(', ')}>
          <bdi className="font-mono text-note">{e.baseUrl}</bdi> · {models /* LABIB: the address kept whole */}
        </p>
      </div>
      {/* LABIB: in the interface's language */}
      <Button size="icon-sm" variant="ghost" icon={Pencil} aria-label={st('editName', { name: keep(e.name) })} title={st('edit')} onClick={onEdit} />
      <DeleteButton label={st('removeName', { name: keep(e.name) })} onConfirm={() => void removeEndpoint(e)} />
    </div>
  );
}

export function ProvidersSection() {
  const providers = useStore((s) => s.providers);
  const [refreshing, setRefreshing] = useState(false);
  const [checking, setChecking] = useState(false);
  const [dialog, setDialog] = useState<'menu' | AddCustomStep | null>(null);
  const endpoints = useEndpoints();
  const lastCheck = Math.max(0, ...providers.map((p) => p.update?.checkedAt ?? 0));
  const registry = useRegistry();
  const found = useFoundProfiles();
  // the cloud computer's agents: their own logins there, and no Tailscale of its own to set up
  const onCloud = useStore((s) => !!s.system?.cloud);
  // LABIB: one agent's page in place of the list while it is open (contract 4B)
  const agentPage = useAgentPage();
  const pageAgent = agentPage ? providers.find((p) => p.id === agentPage) : undefined;
  const bots = useStore((s) => s.bots);
  const defaultProviderId = useStore((s) => s.settings?.defaultProviderId);
  const teamMember = useTeamMember();
  const here = useCloudLink((s) => s.computer !== 'cloud');
  if (pageAgent) {
    return <AgentPage kit={LABIB_ACCOUNTS_KIT} bridge={LABIB_ACCOUNTS_BRIDGE} provider={pageAgent} bots={bots} defaultProviderId={defaultProviderId} readOnly={teamMember} here={here && !onCloud} onBack={() => openAgentPage(null)} />;
  }

  // built-ins in the app's order, each followed by its profiles (by name), then custom agents by name
  const others = providers.filter((p) => !p.profile);
  const tops = [...others].sort((a, b) => Number(b.builtin) - Number(a.builtin) || (a.builtin ? 0 : a.name.localeCompare(b.name)));
  const profilesOf = (id: string) => providers.filter((p) => p.profile?.of === id).sort((a, b) => a.name.localeCompare(b.name));
  // Only selected/enabled agents stay in the top list; unselected ones move down to "More agents"
  const isSelected = (p: Provider) => p.enabled || profilesOf(p.id).some((x) => x.enabled);
  const selectedTops = tops.filter(isSelected);
  const unselectedTops = tops.filter((p) => !isSelected(p));
  // profiles whose agent isn't listed (kept, so they can still be removed)
  const orphans = providers.filter((p) => p.profile && !others.some((o) => o.id === p.profile!.of));
  const activeList = [...selectedTops, ...orphans];

  return (
    <div className="space-y-6">
      <SettingsGroup
        bare
        title="Agents"
        description={onCloud ? cloudAgentsNote() : st('prov.desc', hereWords()) /* LABIB: in the interface's language */}
        action={
          <div className="flex items-center gap-2">
            <Button id={settingAnchorId('Add custom')} size="xs" variant="outline" icon={Plus} className="scroll-mt-24" onClick={() => setDialog('menu')}>
              {st('prov.addCustom') /* LABIB: in the interface's language */}
            </Button>
            <Button
              size="xs" variant="outline" icon={ArrowUp} loading={checking}
              title={lastCheck ? st('prov.lastChecked', { when: dateWords(new Date(lastCheck), { dateStyle: 'medium', timeStyle: 'short' }) }) : undefined}
              onClick={async () => { setChecking(true); await checkUpdates(); setChecking(false); }}
            >
              {st('checkUpdates') /* LABIB: in the interface's language */}
            </Button>
            <Button
              size="xs" variant="outline" icon={RefreshCw} loading={refreshing}
              onClick={async () => { setRefreshing(true); await refreshProviders(); setRefreshing(false); }}
            >
              {st('prov.refreshAll') /* LABIB: in the interface's language */}
            </Button>
          </div>
        }
      >
        {activeList.length ? (
          <SettingsCard>
            {activeList.map((p) => (
              <Fragment key={p.id}>
                <ProviderItem provider={p} registry={registry} />
                {/* under an agent that has profiles: its profiles, the ones found on this computer, then a new one */}
                {profilesOf(p.id).map((x) => <ProviderItem key={x.id} provider={x} registry={registry} />)}
                {!p.profile && PROFILE_HOME_ENV[p.id] ? (
                  <>
                    {found.filter((f) => f.of === p.id).map((f) => <FoundProfileRow key={f.home} found={f} base={p} />)}
                    <AddProfileRow base={p} />
                  </>
                ) : null}
              </Fragment>
            ))}
          </SettingsCard>
        ) : (
          <SettingsEmptyState>{st('prov.empty') /* LABIB: in the interface's language */}</SettingsEmptyState>
        )}
      </SettingsGroup>

      {ACP_REGISTRY || unselectedTops.length ? (
        <RegistryCatalog
          registry={registry}
          inactiveProviders={unselectedTops}
          onEnable={(p) => void setEnabled(p, true)}
        />
      ) : null}

      {endpoints.length ? (
        <SettingsGroup
          bare
          title="Custom models"
          description={st('prov.customDesc') /* LABIB: in the interface's language */}
        >
          <SettingsCard>
            {endpoints.map((e) => <EndpointItem key={e.id} endpoint={e} onEdit={() => setDialog({ kind: 'endpoint', type: e.kind, edit: e })} />)}
          </SettingsCard>
        </SettingsGroup>
      ) : null}

      {dialog ? <AddCustomDialog start={dialog === 'menu' ? undefined : dialog} onClose={() => setDialog(null)} /> : null}
    </div>
  );
}
