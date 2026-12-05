/**
 * LABIB: the Marketplace's Agents (the owner's design, 2026-11-30): Labib's catalogue of ready-made agents and teams.
 * All / Verified / Public, a search, the person's own agents, a few featured, then the shelves. Adding a single agent
 * opens the bot wizard filled in from it (every step still the person's to change); hiring a team opens the hire-a-team
 * wizard (its agents, its folder, the room it makes), the same as Hire a team from the sidebar. Nothing is made in one
 * click. The model is `@labib/ui/market` (tested there).
 *
 * Verified is the bundled catalogue (Labib's own). Public lists nothing: there is no directory anyone can publish to
 * yet. An agent records no catalogue version, so there is no Update.
 */
import { LabibAgentMark } from '../bots/LabibAgentHost'; // LABIB: Labib's own agent's badge (item 49)
import { useMemo, useState } from 'react';
import { tn } from '@appubot/chat-core';
import type { Bot as BotRecord } from '@appubot/protocol';
import { LabibAvatar } from '@labib/avatar';
import { openTeamHire } from '@labib/ui/hire';
import {
  agentPreset, agentRows, bundledCatalogue, catalogueNames, featured, onShelves, passes, search, styleOf,
  type AgentRow, type FaceLine, type MarketFilter, type Shelf as ShelfId,
} from '@labib/ui/market';
import { Pencil, Users } from '../../components/ui/icons';
import { BotAvatar, cn } from '../../components/ui';
import { hireBridge } from '../../components/layout/Sidebar';
import { useLocale, useT } from '../../lib/i18n';
import { ui, useStore } from '../../lib/store';
import { AddPill, BackLink, COLUMNS, FilterTabs, LIST, MarketRow, MarketSearch, PaneHead, Quiet, SCROLLER, SeeAll, Shelf, TOP } from './marketKit';

/** rows on a shelf before See all */
const SHELF_ROWS = 6;
const OWN_ROWS = 6;

/** Up to three faces of a team, overlapping, in the space of one. */
function Faces({ faces, size = 40 }: { faces: FaceLine[]; size?: number }) {
  if (faces.length === 1) return <LabibAvatar style={styleOf(faces[0]!)} size={size} framed />;
  const small = Math.round(size * 0.62);
  return (
    <span className="relative shrink-0" style={{ width: size, height: size }} aria-hidden>
      {faces.slice(0, 3).map((f, i) => (
        <span key={i} className="absolute rounded-full bg-[var(--ab-content)]" style={{ insetInlineStart: [0, size - small, (size - small) / 2][i], top: [0, size * 0.12, size - small][i], zIndex: 3 - i }}>
          <LabibAvatar style={styleOf(f)} size={small} framed />
        </span>
      ))}
    </span>
  );
}

/** What adding a row does: a single agent opens the bot wizard filled in from it, a team its hire wizard. */
function useAdd(): (row: AgentRow) => void {
  const lang = useLocale() === 'ar' ? 'ar' : 'en';
  return (row) => {
    const c = bundledCatalogue();
    if (row.kind === 'agent') {
      // over the Marketplace: its ✕ (or Esc) comes back here, Create opens the new agent's chat (and closes this)
      ui.openModal({ kind: 'new-bot', preset: agentPreset(c, row.id, lang) });
      return;
    }
    // the full-window wizard; its Back on the first step returns to the Agents section, its one ✕ closes it
    ui.closeApps();
    openTeamHire(hireBridge(), row.id, () => ui.openApps('agents'));
  };
}

function AgentAction({ row, onAdd }: { row: AgentRow; onAdd: (row: AgentRow) => void }) {
  const t = useT();
  return row.kind === 'team'
    ? <AddPill label={t('labib.market.hire')} icon={Users} onClick={() => onAdd(row)} title={t('labib.market.agents.hireHint', { name: row.name })} />
    : <AddPill label={t('labib.market.add')} onClick={() => onAdd(row)} title={t('labib.market.agents.addHint', { name: row.name })} />;
}

function AgentLine({ row, onAdd }: { row: AgentRow; onAdd: (row: AgentRow) => void }) {
  const t = useT();
  return (
    <MarketRow
      lang={row.lang} picture={<Faces faces={row.faces} />} title={row.name} by={t('labib.market.by', { name: t('labib.market.labib') })}
      line={row.kind === 'team' ? `${t('labib.market.team')} · ${tn('labib.market.members', row.members.length)} · ${row.description}` : row.description}
      action={<AgentAction row={row} onAdd={onAdd} />}
    />
  );
}

/** A featured card: the faces, + Add at the far end, the name, who made it, what it does, and how many skills. */
function FeaturedCard({ row, onAdd }: { row: AgentRow; onAdd: (row: AgentRow) => void }) {
  const t = useT();
  return (
    <article lang={row.lang} className="squircle flex min-w-0 flex-col gap-2 rounded-card bg-surface-2/60 p-4 shadow-[inset_0_0_0_1px_var(--ab-hairline)]">
      <div className="flex items-start justify-between gap-2">
        <div className="flex -space-x-2 rtl:space-x-reverse">
          {row.faces.slice(0, 5).map((f, i) => <span key={i} className="rounded-full"><LabibAvatar style={styleOf(f)} size={row.kind === 'team' ? 36 : 44} framed /></span>)}
        </div>
        <AgentAction row={row} onAdd={onAdd} />
      </div>
      <div className="min-w-0">
        <h5 className="truncate text-copy font-semibold text-fg" dir="auto">{row.name}</h5>
        <p className="text-ui text-muted">{t('labib.market.by', { name: t('labib.market.labib') })}{row.kind === 'team' ? ` · ${t('labib.market.team')}` : ''}</p>
      </div>
      <p className="line-clamp-2 min-h-[2lh] text-ui leading-snug text-fg-2" dir="auto">{row.description}</p>
      <p className="mt-auto text-ui text-muted">
        {row.kind === 'team' ? `${tn('labib.market.members', row.members.length)} · ` : ''}{tn('labib.market.skills', row.skills)}
      </p>
    </article>
  );
}

/** One of the person's agents: its face, name, its line, and Edit (the bot wizard on it). */
function OwnAgent({ bot, fromCatalogue }: { bot: BotRecord; fromCatalogue: boolean }) {
  const t = useT();
  return (
    <MarketRow
      picture={<BotAvatar bot={bot} size={40} />} title={bot.name} badge={<LabibAgentMark botId={bot.id} /> /* LABIB: Labib's own agent (item 49) */}
      by={fromCatalogue ? t('labib.market.by', { name: t('labib.market.labib') }) : undefined}
      line={bot.job?.trim() || t('labib.market.agents.hereMade')}
      action={<AddPill label={t('labib.market.edit')} icon={Pencil} onClick={() => ui.openModal({ kind: 'new-bot', botId: bot.id })} />}
    />
  );
}

export function MarketAgents() {
  const t = useT();
  const lang = useLocale() === 'ar' ? 'ar' : 'en';
  const catalogue = useMemo(() => bundledCatalogue(), []);
  const names = useMemo(() => catalogueNames(catalogue), [catalogue]);
  const all = useMemo(() => agentRows(catalogue, lang), [catalogue, lang]);
  const bots = useStore((s) => s.bots);
  const [filter, setFilter] = useState<MarketFilter>('all');
  const [query, setQuery] = useState('');
  const [shelf, setShelf] = useState<ShelfId | 'yours' | null>(null);
  const add = useAdd();

  const q = query.trim();
  const rows = useMemo(() => search(all.filter((r) => passes(filter, r.by)), q), [all, filter, q]);
  const own = useMemo(() => {
    const words = q.toLowerCase().split(/\s+/).filter(Boolean);
    return bots.filter((b) => {
      // the person's own: all of them under All, those from Labib's catalogue under Verified, none under Public
      if (filter === 'public' || (filter === 'verified' && !names.has(b.name.trim()))) return false;
      const hay = `${b.name} ${b.job ?? ''}`.toLowerCase();
      return words.every((w) => hay.includes(w));
    });
  }, [bots, names, filter, q]);
  const shelves = useMemo(() => onShelves(rows), [rows]);
  const picks = !q && filter !== 'public' ? featured(rows, 3) : [];

  const shelfName = (id: ShelfId): string => t(`labib.market.shelf.${id}`);
  let body;
  if (shelf === 'yours') {
    body = (
      <Shelf title={t('labib.market.agents.yours')} count={own.length}>
        <div className={COLUMNS}>{own.map((b) => <OwnAgent key={b.id} bot={b} fromCatalogue={names.has(b.name.trim())} />)}</div>
      </Shelf>
    );
  } else if (shelf) {
    const one = shelves.find((s) => s.shelf === shelf);
    body = (
      <Shelf title={shelfName(shelf)} count={one?.rows.length ?? 0}>
        <div className={COLUMNS}>{(one?.rows ?? []).map((r) => <AgentLine key={r.id} row={r} onAdd={add} />)}</div>
      </Shelf>
    );
  } else if (filter === 'public' && !own.length) {
    body = <Quiet>{t('labib.market.agents.publicEmpty')}</Quiet>;
  } else if (!rows.length && !own.length) {
    body = <Quiet>{t('labib.market.noMatch', { query: q })}</Quiet>;
  } else {
    body = (
      <>
        {own.length ? (
          <Shelf title={t('labib.market.agents.yours')} count={own.length} action={own.length > OWN_ROWS ? <SeeAll onClick={() => setShelf('yours')} /> : null}>
            <div className={COLUMNS}>{own.slice(0, OWN_ROWS).map((b) => <OwnAgent key={b.id} bot={b} fromCatalogue={names.has(b.name.trim())} />)}</div>
          </Shelf>
        ) : null}
        {picks.length ? (
          <Shelf title={t('labib.market.agents.featured')}>
            <div className="grid grid-cols-1 gap-3 pt-1 @min-[560px]:grid-cols-2 @min-[760px]:grid-cols-3">
              {picks.map((r) => <FeaturedCard key={r.id} row={r} onAdd={add} />)}
            </div>
          </Shelf>
        ) : null}
        {filter === 'public' ? <Quiet>{t('labib.market.agents.publicEmpty')}</Quiet> : null}
        {shelves.map((s) => (
          <Shelf key={s.shelf} title={shelfName(s.shelf)} count={s.rows.length} action={s.rows.length > SHELF_ROWS ? <SeeAll onClick={() => setShelf(s.shelf)} /> : null}>
            <div className={COLUMNS}>{s.rows.slice(0, SHELF_ROWS).map((r) => <AgentLine key={r.id} row={r} onAdd={add} />)}</div>
          </Shelf>
        ))}
      </>
    );
  }

  return (
    <div className={SCROLLER}>
      <div className={cn(TOP, 'flex flex-col gap-4 pb-2')}>
        <PaneHead title={t('labib.market.nav.agents')} subtitle={t('labib.market.agents.subtitle')} action={<FilterTabs value={filter} onChange={(f) => { setFilter(f); setShelf(null); }} />} />
        <div className="flex items-center gap-2">
          <MarketSearch value={query} placeholder={t('labib.market.agents.search')} onChange={(v) => { setQuery(v); setShelf(null); }} />
        </div>
        {shelf ? <div><BackLink label={t('labib.market.nav.agents')} onClick={() => setShelf(null)} /></div> : null}
      </div>
      <div className={cn(LIST, 'pt-2')}>{body}</div>
    </div>
  );
}
