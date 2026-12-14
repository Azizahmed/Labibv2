// Settings › Agents › "More agents": the ACP registry's agents that run on this Mac (agentclientprotocol.com/registry).
// Add makes one an agent of its own, signed in with the user's own account for it; built-in ones are left out (they
// are in the list above), and an added one moves up there with an Update button when the registry has a newer version.
import { useCallback, useEffect, useMemo, useState } from 'react';
import { ACP_REGISTRY, type Provider, type RegistryAgent } from '@appubot/protocol';
import { Plus, Search } from '../../components/ui/icons';
import { Badge, Button, Icon, Input, Switch, cn } from '../../components/ui';
import { call } from '../../lib/actions';
import { byId, setState, upsertBy } from '../../lib/store';
import { SETTINGS_ROW, SETTINGS_ROW_TITLE, SettingsCard, SettingsEmptyState, SettingsGroup } from '../settings/sections/shared';
import { ProviderActions, ProviderMark, ProviderStatusBadge } from './ProviderRow';
// LABIB: the catalog in the interface's language (labib.ft.reg.*), names and versions kept whole
import { t } from '../../lib/i18n';
import { iso } from '@labib/ui/appWords';
import { thisMachineWords } from '../cloud/thisComputer';

export interface Registry {
  agents: RegistryAgent[];
  error?: string;
  loading: boolean;
  /** the registry entry an added agent came from, by provider id */
  byProvider: Map<string, RegistryAgent>;
  refresh: () => Promise<void>;
  /** add (or update) one; resolves once it is saved */
  add: (id: string) => Promise<void>;
  adding: ReadonlySet<string>;
}

/** The catalog, fetched when Settings › Agents opens (the Mac caches it). */
export function useRegistry(): Registry {
  const [agents, setAgents] = useState<RegistryAgent[]>([]);
  const [error, setError] = useState<string>();
  const [loading, setLoading] = useState(true);
  const [adding, setAdding] = useState<ReadonlySet<string>>(new Set());

  const load = useCallback(async (refresh: boolean) => {
    setLoading(true);
    const res = await call('providers.registry', { refresh }, { errorTitle: t('labib.ft.reg.loadFailed') /* LABIB: Arabic */ });
    setLoading(false);
    if (!res) return;
    setAgents(res.agents);
    setError(res.error);
  }, []);
  useEffect(() => { if (ACP_REGISTRY) void load(false); }, [load]);

  const add = useCallback(async (id: string) => {
    const agent = agents.find((a) => a.id === id);
    setAdding((s) => new Set(s).add(id));
    const updating = !!agent?.providerId;
    const res = await call('providers.addFromRegistry', { id }, {
      // LABIB: Arabic
      errorTitle: t(updating ? 'labib.ft.reg.updateFailed' : 'labib.ft.reg.addFailed', { name: iso(agent?.name ?? id) }),
      success: agent ? (updating ? t('labib.ft.reg.updated', { name: iso(agent.name), version: iso(`v${agent.version}`) }) : t('labib.ft.reg.added', { name: iso(agent.name) })) : undefined,
    });
    setAdding((s) => { const n = new Set(s); n.delete(id); return n; });
    if (!res) return;
    setState((s) => ({ providers: upsertBy(s.providers, res, byId) }));
    setAgents((list) => list.map((a) => (a.id === id ? { ...a, providerId: res.id, installedVersion: a.version } : a)));
  }, [agents]);

  const byProvider = useMemo(() => new Map(agents.filter((a) => a.providerId).map((a) => [a.providerId!, a])), [agents]);
  return { agents, error, loading, byProvider, refresh: () => load(true), add, adding };
}

/** Minimal single-line row for an unselected built-in/custom agent moved down into More agents. */
function InactiveProviderRow({ provider: p, onEnable }: { provider: Provider; onEnable: (p: Provider) => void }) {
  return (
    <div className={cn(SETTINGS_ROW, 'flex items-center gap-3')}>
      <ProviderMark provider={p} size={30} />
      <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-2 gap-y-1">
        <span className={cn('max-w-full min-w-0 truncate', SETTINGS_ROW_TITLE)} title={p.name}>{p.name}</span>
        <ProviderStatusBadge provider={p} />
      </div>
      <div className="flex shrink-0 items-center gap-2">
        <ProviderActions provider={p} compact />
        <Switch label={p.name} checked={false} onChange={() => onEnable(p)} />
      </div>
    </div>
  );
}

/** Official Google Gemini ACP agents pinned to the top of More agents for one-click subscription sign-in. */
const FEATURED_REGISTRY_RANK: Record<string, number> = { 'antigravity-acp': 0, gemini: 1 };
const registryHint = (id: string): string | undefined =>
  id === 'antigravity-acp' ? t('labib.ft.reg.geminiSub') : id === 'gemini' ? t('labib.ft.reg.geminiCli') : undefined;

/** Minimal single-line row for an ACP registry agent. */
function CatalogRow({ agent: a, registry }: { agent: RegistryAgent; registry: Registry }) {
  const hint = registryHint(a.id);
  return (
    <div className={cn(SETTINGS_ROW, 'flex items-center gap-3')}>
      <ProviderMark provider={a} size={30} />
      <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-2 gap-y-1">
        <span className={cn('max-w-full min-w-0 truncate', SETTINGS_ROW_TITLE)} title={a.description || a.name}>{a.name}</span>
        {hint ? <Badge tone="neutral">{hint}</Badge> : null}
      </div>
      <div className="flex shrink-0 items-center gap-1.5">
        <Button size="xs" variant="outline" icon={Plus} loading={registry.adding.has(a.id)} onClick={() => void registry.add(a.id)}>{t('labib.ft.reg.add')}</Button>
      </div>
    </div>
  );
}

export function RegistryCatalog({ registry, inactiveProviders = [], onEnable }: {
  registry: Registry;
  inactiveProviders?: Provider[];
  onEnable?: (p: Provider) => void;
}) {
  const [query, setQuery] = useState('');
  const q = query.trim().toLowerCase();
  const shownInactive = inactiveProviders.filter((p) => !q || `${p.name} ${p.id}`.toLowerCase().includes(q));
  const shown = ACP_REGISTRY
    ? registry.agents
      .filter((a) => !a.builtinId && !a.providerId)
      .filter((a) => !q || `${a.name} ${a.id} ${a.description} ${registryHint(a.id) ?? ''}`.toLowerCase().includes(q))
      .sort((a, b) => (FEATURED_REGISTRY_RANK[a.id] ?? 99) - (FEATURED_REGISTRY_RANK[b.id] ?? 99) || a.name.localeCompare(b.name))
    : [];
  const hasAny = shownInactive.length > 0 || shown.length > 0;

  return (
    <SettingsGroup
      bare
      // LABIB: Arabic
      title={t('labib.ft.reg.title')}
    >
      <div className="relative">
        {/* LABIB: Arabic, the icon at the start */}
        <Icon icon={Search} size={14} className="pointer-events-none absolute top-1/2 start-3 -translate-y-1/2 text-muted" />
        <Input value={query} onChange={(e) => setQuery(e.target.value)} placeholder={t('labib.ft.reg.search')} aria-label={t('labib.ft.reg.search')} className="w-full ps-8" spellCheck={false} />
      </div>
      {registry.error ? <p className="px-2 text-ui text-warning">{registry.error}</p> : null}
      {hasAny ? (
        <SettingsCard>
          {shownInactive.map((p) => (
            <InactiveProviderRow key={p.id} provider={p} onEnable={(x) => onEnable?.(x)} />
          ))}
          {shown.map((a) => <CatalogRow key={a.id} agent={a} registry={registry} />)}
        </SettingsCard>
      ) : (
        <SettingsEmptyState>
          {/* LABIB: Arabic */}
          {registry.loading ? t('labib.ft.reg.loading') : q ? t('labib.ft.reg.noMatch', { query: iso(query.trim()) }) : t('labib.ft.reg.none', { machine: thisMachineWords() })}
        </SettingsEmptyState>
      )}
    </SettingsGroup>
  );
}
