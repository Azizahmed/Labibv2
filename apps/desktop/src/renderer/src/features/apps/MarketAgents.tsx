/**
 * LABIB: the Marketplace's Agents (the owner's design, 2026-11-30): Labib's catalogue of ready-made agents and teams.
 * All / Verified / Public, a search, the person's own agents, a few featured, then the shelves. Adding a single agent
 * opens the bot wizard filled in from it (every step still the person's to change); hiring a team opens the hire-a-team
 * wizard (its agents, its folder, the room it makes), the same as Hire a team from the sidebar. Nothing is made in one
 * click. Pressing a row or a featured card opens its brief beside the list (MarketBrief.tsx). The model is
 * `@labib/ui/market` (tested there).
 *
 * Verified is the bundled catalogue (Labib's own). Public lists nothing: there is no directory anyone can publish to
 * yet. An agent records no catalogue version, so there is no Update.
 */
import { LabibAgentMark, useLabibAgent } from '../bots/LabibAgentHost'; // LABIB: Labib's own agent's badge (item 49)
import { useEffect, useMemo, useState } from 'react';
import { tn } from '@appubot/chat-core';
import type { Bot as BotRecord } from '@appubot/protocol';
import { LabibAvatar } from '@labib/avatar';
import { jobWords } from '@labib/ui/chatWords';
import {
  agentRows, bundledCatalogue, catalogueNames, onShelves, passes, saudiBusinessAgents, search, styleOf,
  type AgentRow, type MarketFilter, type Shelf as ShelfId,
} from '@labib/ui/market';
import { Link, Pencil } from '../../components/ui/icons';
import { BotAvatar, Button, cn } from '../../components/ui';
import { openAddSharedAgent } from '../bots/AddSharedAgentDialog'; // LABIB: Add a shared agent
import { useLocale, useT } from '../../lib/i18n';
import { ui, useStore } from '../../lib/store';
import { AgentAction, BRIEF_FRAME, BriefPanel, Faces, useBriefs, type BriefTarget } from './MarketBrief';
import { useMarketTeam } from './marketTeam';
import { AddPill, BackLink, COLUMNS, FilterTabs, LIST, MarketRow, MarketSearch, PaneHead, Quiet, SCROLLER, SeeAll, Shelf, TOP } from './marketKit';

/** rows on a shelf before See all */
const SHELF_ROWS = 6;
const OWN_ROWS = 6;
/** cards shown in the Saudi Business Agents showcase before See all (two clean rows of 3) */
const SAUDI_ROWS = 6;

/** A row opens its brief; its Add / Hire answers on its own. */
type Open = (b: BriefTarget) => void;

function AgentLine({ row, onOpen }: { row: AgentRow; onOpen: Open }) {
  const t = useT();
  return (
    <MarketRow
      lang={row.lang} picture={<Faces faces={row.faces} />} title={row.name} by={t('labib.market.by', { name: t('labib.market.labib') })}
      line={row.kind === 'team' ? `${t('labib.market.team')} · ${tn('labib.market.members', row.members.length)} · ${row.description}` : row.description}
      action={<AgentAction row={row} />}
      onOpen={() => onOpen({ kind: row.kind, id: row.id })} openLabel={t('labib.market.brief.open', { name: row.name })}
    />
  );
}

/** A featured card: the faces, + Add at the far end, the name, who made it, what it does, and how many skills. Pressing it opens its brief. */
function FeaturedCard({ row, onOpen }: { row: AgentRow; onOpen: Open }) {
  const t = useT();
  return (
    <article lang={row.lang} className="squircle relative flex min-w-0 flex-col gap-2 rounded-card bg-surface-2/60 p-4 shadow-[inset_0_0_0_1px_var(--ab-hairline)] hover:bg-surface-2">
      <button
        type="button" aria-haspopup="dialog" aria-label={t('labib.market.brief.open', { name: row.name })} onClick={() => onOpen({ kind: row.kind, id: row.id })}
        className="no-drag absolute inset-0 rounded-card focus-visible:outline-none focus-visible:shadow-[inset_0_0_0_1.5px_color-mix(in_srgb,var(--ab-fg)_35%,transparent)]"
      />
      <div className="flex items-start justify-between gap-2">
        <div className="flex -space-x-2 rtl:space-x-reverse">
          {row.faces.slice(0, 5).map((f, i) => <span key={i} className="rounded-full"><LabibAvatar style={styleOf(f)} size={row.kind === 'team' ? 36 : 44} /></span>)}
        </div>
        <span className="relative inline-flex"><AgentAction row={row} /></span>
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
  const isLabib = useLabibAgent(bot.id);
  return (
    <MarketRow
      picture={<BotAvatar bot={bot} size={40} chief={isLabib || !!bot.chief} />} title={bot.name} badge={<LabibAgentMark botId={bot.id} /> /* LABIB: Labib's own agent (item 49) */}
      by={fromCatalogue ? t('labib.market.by', { name: t('labib.market.labib') }) : undefined}
      line={jobWords(bot.job?.trim() ?? '') || t('labib.market.agents.hereMade') /* LABIB: the core's default job in the window's language (release check 3a7306c) */}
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
  const [shelf, setShelf] = useState<ShelfId | 'yours' | 'saudi' | null>(null);
  const briefs = useBriefs();
  // a team asked for on the website: its brief opens over the list, once
  const asked = useMarketTeam((s) => s.shown);
  const { show } = briefs;
  useEffect(() => {
    if (!asked) return;
    useMarketTeam.setState({ shown: null });
    if (all.some((r) => r.kind === 'team' && r.id === asked)) show({ kind: 'team', id: asked });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [asked]);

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
  const picks = !q && filter !== 'public' ? saudiBusinessAgents(rows) : [];

  const shelfName = (id: ShelfId): string => t(`labib.market.shelf.${id}`);
  let body;
  if (shelf === 'yours') {
    body = (
      <Shelf title={t('labib.market.agents.yours')} count={own.length}>
        <div className={COLUMNS}>{own.map((b) => <OwnAgent key={b.id} bot={b} fromCatalogue={names.has(b.name.trim())} />)}</div>
      </Shelf>
    );
  } else if (shelf === 'saudi') {
    body = (
      <Shelf title={t('labib.market.agents.featured')} count={picks.length}>
        <div className="grid grid-cols-1 gap-3 pt-1 @min-[560px]:grid-cols-2 @min-[760px]:grid-cols-3">
          {picks.map((r) => <FeaturedCard key={r.id} row={r} onOpen={briefs.show} />)}
        </div>
      </Shelf>
    );
  } else if (shelf) {
    const one = shelves.find((s) => s.shelf === shelf);
    body = (
      <Shelf title={shelfName(shelf)} count={one?.rows.length ?? 0}>
        <div className={COLUMNS}>{(one?.rows ?? []).map((r) => <AgentLine key={r.id} row={r} onOpen={briefs.show} />)}</div>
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
          <Shelf title={t('labib.market.agents.featured')} count={picks.length} action={picks.length > SAUDI_ROWS ? <SeeAll onClick={() => setShelf('saudi')} /> : null}>
            <div className="grid grid-cols-1 gap-3 pt-1 @min-[560px]:grid-cols-2 @min-[760px]:grid-cols-3">
              {picks.slice(0, SAUDI_ROWS).map((r) => <FeaturedCard key={r.id} row={r} onOpen={briefs.show} />)}
            </div>
          </Shelf>
        ) : null}
        {filter === 'public' ? <Quiet>{t('labib.market.agents.publicEmpty')}</Quiet> : null}
        {shelves.map((s) => (
          <Shelf key={s.shelf} title={shelfName(s.shelf)} count={s.rows.length} action={s.rows.length > SHELF_ROWS ? <SeeAll onClick={() => setShelf(s.shelf)} /> : null}>
            <div className={COLUMNS}>{s.rows.slice(0, SHELF_ROWS).map((r) => <AgentLine key={r.id} row={r} onOpen={briefs.show} />)}</div>
          </Shelf>
        ))}
      </>
    );
  }

  return (
    <div className={BRIEF_FRAME}>
      <div className={SCROLLER}>
        <div className={cn(TOP, 'flex flex-col gap-4 pb-2')}>
          <PaneHead title={t('labib.market.nav.agents')} subtitle={t('labib.market.agents.subtitle')} action={<FilterTabs value={filter} onChange={(f) => { setFilter(f); setShelf(null); }} />} />
          <div className="flex items-center gap-2">
            <MarketSearch value={query} placeholder={t('labib.market.agents.search')} onChange={(v) => { setQuery(v); setShelf(null); }} />
            {/* LABIB: an agent someone shared, by its link or its file */}
            <Button variant="secondary" icon={Link} onClick={() => openAddSharedAgent()}>{t('labib.agentShare.add.button')}</Button>
          </div>
          {shelf ? <div><BackLink label={t('labib.market.nav.agents')} onClick={() => setShelf(null)} /></div> : null}
        </div>
        <div className={cn(LIST, 'pt-2')}>{body}</div>
      </div>
      {briefs.top ? <BriefPanel briefs={briefs} /> : null}
    </div>
  );
}
