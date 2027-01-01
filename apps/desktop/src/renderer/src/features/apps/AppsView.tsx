// LABIB: the owner's call (2026-11-30): the Connect apps page in three sections, in both languages
import { heading } from '@labib/ui/kashida'; // LABIB: titles in the display face, with their مدة
import { Suspense, createContext, lazy, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { isDirectApp, type AppConnection, type AppToolkit } from '@appubot/protocol';
import { activeSlugs, tn } from '@appubot/chat-core';
import { AlertCircle, AppsAdd, BookOpen, Bot, Check, ChevronRight, ExternalLink, MoreHorizontal, Plus, Trash2, type LucideIcon } from '../../components/ui/icons';
import { Badge, Button, Dialog, Icon, Menu, Spinner, Tooltip, cn } from '../../components/ui';
import { CloseButton } from '@labib/ui/CloseButton';
// LABIB: the owner's call (2026-11-30): the Connect apps page in three sections, in both languages
import { useT } from '../../lib/i18n';
import { ui, useStore, type AppsView } from '../../lib/store';
import { AppAction, AppLogo, AppLogoStack, AppRow, AppRowSkeleton } from './AppRow';
import { BotAccess } from './BotAccess';
// LABIB: the owner's call (2026-11-30): the Connect apps page in three sections, in both languages
import { JadawelPanel } from './JadawelPanel'; // LABIB: Jadawel, above the other apps
import { ConnectorDialog, ConnectorIcon, type ConnectorStep } from './ConnectorDialog';
import { LOCAL_SHELVES, categoryWords, localAppSearch, orderedCategories } from '@labib/ui/localApps'; // LABIB
import { useConnectors } from './connectorsData';
import { connectorSummary } from './connectorText';
import { BackLink, COLUMNS, LIST, MarketRow, MarketSearch, PaneHead, PILL, SCROLLER, Shelf, TOP } from './marketKit';
import {
  RECOMMENDED, accountName, clearCatalogCache, loadConnections, makeDefault, removeAccount, signIn, startConnect, useAppsLive, useAppsUi, useCatalog, useConnectedApps,
  type CatalogList,
} from './appsData';

// LABIB: the Agents and Skills panes (and the catalogue they read) are a chunk of their own, fetched when one opens
const MarketAgents = lazy(() => import('./MarketAgents').then((m) => ({ default: m.MarketAgents })));
const MarketSkills = lazy(() => import('./MarketSkills').then((m) => ({ default: m.MarketSkills })));

/*
 * LABIB: this popup is Labib's Marketplace (the owner's design, 2026-11-30): a sidebar with Apps, Agents and Skills,
 * in that order. Apps is AppuBot's Connect apps below, laid out as the Marketplace's other panes (a title, the search
 * with Add custom for the person's own MCP servers, then shelves with their count and See all); Agents and Skills are
 * MarketAgents.tsx and MarketSkills.tsx.
 *
 * Connect apps: a dialog over whatever is on screen (a Cursor/Synara-style plugin directory). It opens on the
 * directory: a search, the categories as chips, then Recommended for you and a section per category. Sections load as
 * they scroll into view; a chip or "View all" pages through one category and a search shows a flat list. The apps
 * already connected are a view of their own, behind the header's "3 connected": each with the bots that may use it (an
 * app is connected once, for every bot; any bot can have it turned off), and an app with several accounts (two Gmails)
 * with each of them and the one the bots use by default. Signed out of Composio the directory still shows; adding an
 * app signs in first.
 */

const SECTION_SIZE = 6;
const PAGE = 60;
/** connected apps listed before "Show all" */
const CONNECTED_SHOWN = 12;
// LABIB: the owner's call (2026-11-30): the Connect apps page in three sections, in both languages
/** The scrolling element, so sections can start loading a little before they come into view. */
const ScrollRoot = createContext<HTMLElement | null>(null);

function useInView<T extends Element>(): [React.RefObject<T | null>, boolean] {
  const root = useContext(ScrollRoot);
  const ref = useRef<T>(null);
  const [seen, setSeen] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el || seen) return;
    const io = new IntersectionObserver((es) => { if (es.some((e) => e.isIntersecting)) { setSeen(true); io.disconnect(); } }, { root, rootMargin: '480px 0px' });
    io.observe(el);
    return () => io.disconnect();
  }, [root, seen]);
  return [ref, seen];
}

/** Connections grouped by toolkit slug (a toolkit can have an active and an expired one). */
export function useConnectionsBySlug(): Map<string, AppConnection[]> {
  const conns = useAppsUi((s) => s.connections);
  return useMemo(() => {
    const m = new Map<string, AppConnection[]>();
    for (const c of conns ?? []) m.set(c.slug, [...(m.get(c.slug) ?? []), c]);
    return m;
  }, [conns]);
}

const NO_CONNS: AppConnection[] = [];

function Grid({ toolkits, skeletons = 0 }: { toolkits: AppToolkit[]; skeletons?: number }) {
  const bySlug = useConnectionsBySlug();
  return (
    <div className={COLUMNS}>
      {toolkits.map((t) => <AppRow key={t.slug} toolkit={t} conns={bySlug.get(t.slug) ?? NO_CONNS} />)}
      {Array.from({ length: skeletons }, (_, i) => <AppRowSkeleton key={`s${i}`} />)}
    </div>
  );
}

// LABIB: the owner's call (2026-11-30): the Connect apps page in three sections, in both languages
function Problem({ text, onRetry }: { text: string; onRetry?: () => void }) {
  const t = useT();
  return (
    <div className="flex items-start gap-2 py-2 text-copy leading-snug text-muted">
      <Icon icon={AlertCircle} size={15} className="mt-px shrink-0 text-danger" />
      <span className="selectable min-w-0 flex-1">{text}</span>
      {/* LABIB: the owner's call (2026-11-30): the Connect apps page in three sections, in both languages */}
      {onRetry ? <button type="button" className="shrink-0 text-fg-2 hover:text-fg" onClick={onRetry}>{t('labib.market.retry')}</button> : null}
    </div>
  );
}

/** Loads the next page when the end of a long list scrolls into view (and offers a button, too). Keyed per page. */
function MoreSentinel({ list }: { list: CatalogList }) {
  // LABIB: the owner's call (2026-11-30): the Connect apps page in three sections, in both languages
  const t = useT();
  const [ref, seen] = useInView<HTMLDivElement>();
  const { loadMore } = list;
  useEffect(() => { if (seen) loadMore(); }, [seen, loadMore]);
  if (!list.hasMore) return null;
  return (
    <div ref={ref} className="flex justify-center py-3">
      {/* LABIB: the owner's call (2026-11-30): the Connect apps page in three sections, in both languages */}
      {list.loading ? <Spinner size={16} className="text-muted" /> : <Button size="sm" variant="ghost" onClick={list.loadMore}>{t('labib.market.showMore')}</Button>}
    </div>
  );
}

/** A full list (search results or one category), page by page. */
function FullList({ list, empty }: { list: CatalogList; empty: ReactNode }) {
  if (list.error && !list.toolkits.length) return <Problem text={list.error} onRetry={list.reload} />;
  if (!list.loading && !list.toolkits.length) return <p className="py-12 text-center text-copy text-muted">{empty}</p>;
  return (
    <>
      <Grid toolkits={list.toolkits} skeletons={list.loading && !list.toolkits.length ? SECTION_SIZE : 0} />
      <MoreSentinel key={list.toolkits.length} list={list} />
    </>
  );
}

/** LABIB: the person's own MCP servers (Settings › Apps › Custom connectors), each opening its page. */
function CustomConnectors({ onOpen }: { onOpen: (step: ConnectorStep) => void }) {
  const t = useT();
  const { list } = useConnectors();
  const bots = useStore((s) => s.bots.length);
  if (!list.length) return null;
  return (
    <Shelf title={t('labib.market.apps.custom')} count={list.length}>
      <div className={COLUMNS}>
        {list.map((c) => (
          <MarketRow
            key={c.id} picture={<ConnectorIcon connector={c} size={40} />} title={c.name} line={connectorSummary(c, bots)}
            action={<button type="button" className={PILL} onClick={() => onOpen({ kind: 'view', id: c.id })}>{t('labib.market.apps.manage')}</button>}
          />
        ))}
      </div>
    </Shelf>
  );
}

function Directory({ meta, onCategory, onCustom }: { meta: CatalogList; onCategory: (id: string) => void; onCustom: (step: ConnectorStep) => void }) {
  const t = useT();
  const conns = useAppsUi((s) => s.connections);
  const connsError = useAppsUi((s) => s.connectionsError);
  // signed in to Composio, or a computer that also connects apps on their own servers: there are connections to list
  const lists = useStore((s) => !!s.apps?.configured || !!s.apps?.direct);
  const known = useMemo(() => new Map(meta.toolkits.map((x) => [x.slug, x])), [meta.toolkits]);
  const kinds = useMemo(() => orderedCategories(meta.categories), [meta.categories]);
  const waiting = meta.loading || (lists && conns === null && !connsError);

  if (meta.error) return <Problem text={meta.error} onRetry={meta.reload} />;
  return (
    <>
      {/* LABIB: the owner's call (2026-11-30): the Connect apps page in three sections, in both languages */}
      {connsError ? <Problem text={t('labib.market.apps.connsFailed', { error: connsError })} onRetry={() => void loadConnections()} /> : null}
      <JadawelPanel />{/* LABIB: where the apps agents make live */}
      <CustomConnectors onOpen={onCustom} />
      {/* LABIB: what a business here uses every day, by what it is for, each app once; then every kind as one list to pick
          from, so 90 shelves led by developer tools no longer follow */}
      {waiting ? <Shelf title={t('labib.market.shelf.mail')}><Grid toolkits={[]} skeletons={SECTION_SIZE} /></Shelf> : LOCAL_SHELVES.map((s) => {
        const apps = s.apps.flatMap((slug) => known.get(slug) ?? []);
        return apps.length ? <Shelf key={s.id} title={t(`labib.market.shelf.${s.id}`)}><Grid toolkits={apps} /></Shelf> : null;
      })}
      {kinds.length ? (
        <Shelf title={t('labib.market.apps.byKind')}>
          <ul className="flex flex-wrap gap-2 pt-1">
            {kinds.map((c) => (
              <li key={c.id}>
                <button type="button" className={cn(PILL, 'gap-1.5')} onClick={() => onCategory(c.id)}>
                  {categoryWords(c)}<span className="text-note font-normal text-muted tabular-nums">{c.count}</span>
                </button>
              </li>
            ))}
          </ul>
        </Shelf>
      ) : null}
    </>
  );
}

/** Composio's sign-in in the browser; while it waits, the button opens the page again. */
export function SignInButton({ size = 'md', again = false }: { size?: 'sm' | 'md'; again?: boolean }) {
  // LABIB: the owner's call (2026-11-30): the Connect apps page in three sections, in both languages
  const t = useT();
  const waiting = useStore((s) => !!s.apps?.signingIn);
  const [busy, setBusy] = useState(false);
  const go = async () => { setBusy(true); await signIn(); setBusy(false); };
  return (
    <Button size={size} variant="primary" iconRight={ExternalLink} loading={busy} onClick={() => void go()}>
      {/* LABIB: the owner's call (2026-11-30): the Connect apps page in three sections, in both languages */}
      {t(waiting ? 'labib.market.apps.signInOpen' : again ? 'labib.market.apps.signInAgain' : 'labib.market.apps.signIn')}
    </Button>
  );
}

// LABIB: the owner's call (2026-11-30): the Connect apps page in three sections, in both languages
/** Composio can't be reached, or its sign-in ended: said above whatever the dialog shows. */
function Trouble() {
  const apps = useStore((s) => s.apps);
  if (!apps?.error) return null;
  return (
    <div className="flex flex-col gap-2 rounded-card border border-[color-mix(in_srgb,var(--ab-danger)_30%,transparent)] bg-danger-soft px-3.5 py-3">
      <p className="selectable text-copy leading-snug text-danger">{apps.error}</p>
      {apps.configured ? null : <div><SignInButton size="sm" again /></div>}
    </div>
  );
}

// LABIB: the owner's call (2026-11-30): the Connect apps page in three sections, in both languages
/** The directory: the title, the search and Add custom stay put above the list. */
function Browse() {
  const t = useT();
  const [query, setQuery] = useState('');
  const [q, setQ] = useState('');
  const [category, setCategory] = useState<string | null>(null);
  // LABIB: the owner's call (2026-11-30): the Connect apps page in three sections, in both languages
  const [custom, setCustom] = useState<ConnectorStep | null>(null);
  const [scroller, setScroller] = useState<HTMLDivElement | null>(null);
  const field = useRef<HTMLInputElement>(null);
  // LABIB: the owner's call (2026-11-30): the Connect apps page in three sections, in both languages
  const customOff = !!useConnectors().unavailable;
  // typing searches at once, from the dialog opening and from coming back to this view
  useEffect(() => { field.current?.focus({ preventScroll: true }); }, []);
  useEffect(() => {
    // LABIB: the owner's call (2026-11-30): the Connect apps page in three sections, in both languages
    const id = setTimeout(() => setQ(query.trim()), 250);
    return () => clearTimeout(id);
  }, [query]);
  // a new search or category starts at the top
  useEffect(() => { scroller?.scrollTo({ top: 0 }); }, [q, category, scroller]);

  // one call brings the popular picks and the category list (and warms the whole directory)
  const meta = useCatalog({ slugs: RECOMMENDED });
  // LABIB: an Arabic search is looked up in Labib's own words first (the directory is in English alone)
  const arabic = useMemo(() => localAppSearch(q).slice(0, 50), [q]);
  const results = useCatalog(q ? (arabic.length ? { slugs: arabic } : { search: q, limit: PAGE }) : null);
  const categoryList = useCatalog(category && !q ? { category, limit: PAGE } : null);
  const picked = meta.categories.find((c) => c.id === category);

  let body: ReactNode;
  if (q) {
    body = (
      // LABIB: the owner's call (2026-11-30): the Connect apps page in three sections, in both languages
      <Shelf title={results.total !== undefined && !results.loading ? tn('labib.market.apps.results', results.total) : t('labib.market.apps.results')}>
        <FullList list={results} empty={t('labib.market.noMatch', { query: q })} />
      </Shelf>
    );
  } else if (category) {
    body = (
      // LABIB: the owner's call (2026-11-30): the Connect apps page in three sections, in both languages
      <Shelf title={picked ? categoryWords(picked) : category} count={categoryList.total}>
        <FullList list={categoryList} empty={t('labib.market.apps.nothing')} />
      </Shelf>
    );
  // LABIB: the owner's call (2026-11-30): the Connect apps page in three sections, in both languages
  } else body = <Directory meta={meta} onCategory={setCategory} onCustom={setCustom} />;

  return (
    <div ref={setScroller} className={SCROLLER}>
      {/* LABIB: the owner's call (2026-11-30): the Connect apps page in three sections, in both languages */}
      <div className={cn(TOP, 'flex flex-col gap-4 pb-2')}>
        <PaneHead
          title={t('labib.market.nav.apps')}
          subtitle={(
            <span className="flex flex-wrap items-center gap-2">
              <span>{t('labib.market.apps.subtitle')}</span>
              <Badge tone="accent">{t('labib.market.apps.instantNote')}</Badge>
            </span>
          )}
          action={<ConnectedLink />}
        />
        <div className="flex items-center gap-2">
          {/* a search looks through every app, so it leaves the category */}
          <MarketSearch inputRef={field} value={query} placeholder={t('labib.market.apps.search')} onChange={(v) => { setQuery(v); if (v.trim()) setCategory(null); }} />
          <Button variant="primary" icon={Plus} disabled={customOff} onClick={() => setCustom({ kind: 'menu' })}>{t('labib.market.apps.addCustom')}</Button>
        </div>
        {category && !q ? <div><BackLink label={t('labib.market.apps.allApps')} onClick={() => setCategory(null)} /></div> : null}
      </div>
      {/* LABIB: the owner's call (2026-11-30): the Connect apps page in three sections, in both languages */}
      <div className={cn(LIST, 'pt-2')}>
        <Trouble />
        <ScrollRoot.Provider value={scroller}>{scroller ? body : null}</ScrollRoot.Provider>
      </div>
      {/* LABIB: the owner's call (2026-11-30): the Connect apps page in three sections, in both languages */}
      {custom ? <ConnectorDialog start={custom} onClose={() => setCustom(null)} /> : null}
    </div>
  );
}

/**
 * An app's accounts, lined up under its name: who each is (the address it signed in with), and with several (two
 * Gmails) the one the bots use when they aren't told which and each one's own menu. Then the way to add another.
 */
function Accounts({ toolkit: t, conns }: { toolkit: AppToolkit; conns: AppConnection[] }) {
  // LABIB: the owner's call (2026-11-30): the Connect apps page in three sections, in both languages
  const tr = useT();
  const several = conns.length > 1;
  // one account Composio can't say who is: nothing to show but the way to add another
  const shown = several || conns.some((c) => c.label || c.alias) ? conns : [];
  const pending = useStore((s) => !!s.apps?.pending.includes(t.slug));
  const starting = useAppsUi((s) => !!s.starting[t.slug]);
  const busy = pending || starting;
  return (
    // LABIB: the owner's call (2026-11-30): the Connect apps page in three sections, in both languages
    <ul aria-label={tr('labib.market.apps.accounts', { name: t.name })} className="mt-0.5 ms-[52px] flex flex-col">
      {shown.map((c, i) => {
        const name = accountName(c, i);
        const working = c.status === 'ACTIVE';
        return (
          <li key={c.connectedAccountId} className="flex h-7 min-w-0 items-center gap-2">
            <span className="min-w-0 truncate text-copy text-fg-2" title={name}>{name}</span>
            {!several ? null : c.isDefault ? (
              // LABIB: the owner's call (2026-11-30): the Connect apps page in three sections, in both languages
              <Tooltip label={tr('labib.market.apps.defaultHint')}><span className="flex shrink-0"><Badge>{tr('labib.market.apps.default')}</Badge></span></Tooltip>
            ) : working ? null : <span className="shrink-0 text-ui text-warning">{tr('labib.market.apps.signedOut')}</span>}
            <span className="flex-1" />
            {/* the only account goes with Disconnect, in the app's own menu */}
            {several ? (
              <Menu
                className="min-w-[170px]"
                items={[
                  // LABIB: the owner's call (2026-11-30): the Connect apps page in three sections, in both languages
                  ...(working && !c.isDefault ? [{ label: tr('labib.market.apps.makeDefault'), icon: Check, onSelect: () => void makeDefault(t, c) }] : []),
                  { label: tr('labib.market.skills.remove'), icon: Trash2, danger: true, onSelect: () => removeAccount(t, c, name) },
                ]}
                // LABIB: the owner's call (2026-11-30): the Connect apps page in three sections, in both languages
                trigger={(p) => <Button {...p} size="icon-xs" variant="ghost" icon={MoreHorizontal} aria-label={tr('labib.market.apps.moreFor', { name })} className="-me-1.5" />}
              />
            ) : null}
          </li>
        );
      })}
      <li className="flex h-7 items-center">
        <button
          type="button"
          // LABIB: the owner's call (2026-11-30): the Connect apps page in three sections, in both languages
          aria-label={`${tr('labib.market.apps.addAccount')}: ${t.name}`}
          disabled={busy}
          onClick={() => void startConnect(t)}
          // LABIB: the owner's call (2026-11-30): the Connect apps page in three sections, in both languages
          className="no-drag -ms-1 inline-flex h-6 items-center gap-1.5 rounded-control-sm px-1 text-copy text-muted hover:text-fg disabled:opacity-60 focus-visible:outline-none focus-visible:shadow-[inset_0_0_0_1.5px_color-mix(in_srgb,var(--ab-fg)_35%,transparent)]"
        >
          {busy ? <Spinner size={13} /> : <Icon icon={Plus} size={14} />}{tr('labib.market.apps.addAccount')}
        </button>
      </li>
    </ul>
  );
}

/** A connected app: the bots that may use it under its name, and its connection (Connected / Reconnect) on the right. */
function ConnectedRow({ toolkit: t, conns }: { toolkit: AppToolkit; conns: AppConnection[] }) {
  // LABIB: the owner's call (2026-11-30): the Connect apps page in three sections, in both languages
  const tr = useT();
  const active = conns.some((c) => c.status === 'ACTIVE');
  return (
    // a row with accounts is taller than its neighbour: each starts at the top of its cell
    <div className="min-w-0 self-start py-2">
      <div className="flex min-w-0 items-center gap-3">
        <AppLogo toolkit={t} />
        <div className="min-w-0 flex-1">
          <div className="truncate text-copy leading-5 font-medium text-fg">{t.name}</div>
          {/* signed out, no bot has it: the switches come back with the connection */}
          {/* LABIB: the owner's call (2026-11-30): the Connect apps page in three sections, in both languages */}
          {active ? <BotAccess toolkit={t} /> : <div className="truncate text-copy leading-[22px] text-warning">{tr('labib.market.apps.signedOut')}</div>}
        </div>
        <AppAction toolkit={t} conns={conns} listed />
      </div>
      {/* LABIB: an app on its own server says which workspace it is connected to, and when it can't be reached */}
      {active && isDirectApp(t.slug) && (conns[0]?.unreachable || conns[0]?.label) ? (
        <div className={cn('ms-[52px] truncate text-ui leading-5', conns[0].unreachable ? 'text-warning' : 'text-muted')}>{conns[0].unreachable ? tr('labib.jadawel.away') : <bdi>{conns[0].label}</bdi>}</div>
      ) : null}
      {/* an app on its own server, or one that needs no sign-in, has no accounts of its own */}
      {active && !isDirectApp(t.slug) && t.authKind !== 'none' ? <Accounts toolkit={t} conns={conns} /> : null}
    </div>
  );
}

/** The apps already connected, with the way back to the directory. */
function Connected() {
  // LABIB: the owner's call (2026-11-30): the Connect apps page in three sections, in both languages
  const t = useT();
  const bySlug = useConnectionsBySlug();
  const connected = useConnectedApps();
  const connsError = useAppsUi((s) => s.connectionsError);
  const [all, setAll] = useState(false);
  const back = useRef<HTMLButtonElement>(null);
  // the header's link that led here is gone: the keyboard carries on from the way back
  useEffect(() => { back.current?.focus({ preventScroll: true }); }, []);
  const total = connected.slugs.length;
  const shown = all ? total : Math.min(total, CONNECTED_SHOWN);
  return (
    <div className={SCROLLER}>
      {/* LABIB: the owner's call (2026-11-30): the Connect apps page in three sections, in both languages */}
      <div className={cn(TOP, 'flex flex-col gap-3 pb-2')}>
        <PaneHead title={t('labib.market.nav.apps')} subtitle={t('labib.market.apps.subtitle')} />
        <div><BackLink buttonRef={back} label={t('labib.market.apps.allApps')} onClick={() => ui.openApps('browse')} /></div>
      </div>
      <div className={LIST}>
        <Trouble />
        {/* LABIB: the owner's call (2026-11-30): the Connect apps page in three sections, in both languages */}
        {connsError ? <Problem text={t('labib.market.apps.connsFailed', { error: connsError })} onRetry={() => void loadConnections()} /> : null}
        <Shelf title={t('labib.market.apps.yours')} count={total} hint={t('labib.market.apps.yoursHint')}>
          <div className={COLUMNS}>
            {connected.loading
              ? Array.from({ length: shown }, (_, i) => <AppRowSkeleton key={i} />)
              // LABIB: the owner's call (2026-11-30): the Connect apps page in three sections, in both languages
              : connected.toolkits.slice(0, shown).map((tk) => <ConnectedRow key={tk.slug} toolkit={tk} conns={bySlug.get(tk.slug) ?? NO_CONNS} />)}
          </div>
          {shown < total ? <button type="button" onClick={() => setAll(true)} className="no-drag mt-2 text-copy text-muted hover:text-fg">{t('labib.market.apps.showAll', { count: total })}</button> : null}
        </Shelf>
      </div>
    </div>
  );
}

/** Whether the dialog is on its connected view: asked for, and something is connected (or may still turn out to be). */
function useConnectedView(): boolean {
  const asked = useStore((s) => s.appsView === 'connected');
  const lists = useStore((s) => !!s.apps?.configured || !!s.apps?.direct);
  const conns = useAppsUi((s) => s.connections);
  return asked && (conns ? conns.length > 0 : lists);
}

/** The header's way to the connected apps: a few of their logos and how many there are. */
function ConnectedLink() {
  // LABIB: the owner's call (2026-11-30): the Connect apps page in three sections, in both languages
  const t = useT();
  const conns = useAppsUi((s) => s.connections);
  const { toolkits } = useConnectedApps();
  const here = useConnectedView();
  if (here || !conns?.length) return null;
  const working = activeSlugs(conns);
  return (
    <button
      type="button"
      onClick={() => ui.openApps('connected')}
      // LABIB: the owner's call (2026-11-30): the Connect apps page in three sections, in both languages
      className="no-drag ab-pill squircle mt-1 inline-flex h-7 shrink-0 items-center gap-2 rounded-control-sm ps-2 pe-1.5 text-ui text-muted hover:bg-surface-2 hover:text-fg focus-visible:outline-none focus-visible:shadow-[inset_0_0_0_1.5px_color-mix(in_srgb,var(--ab-fg)_35%,transparent)]"
    >
      {/* the logos of the apps it counts: a signed-out one shows only when nothing else is connected */}
      <AppLogoStack toolkits={working.length ? toolkits.filter((t) => working.includes(t.slug)) : toolkits} ring="var(--ab-content)" />
      {/* LABIB: the owner's call (2026-11-30): the Connect apps page in three sections, in both languages */}
      <span className="tabular-nums">{working.length ? tn('labib.market.apps.connectedN', working.length) : t('labib.market.apps.signedOut')}</span>
      <Icon icon={ChevronRight} size={14} className="rtl:-scale-x-100" />
    </button>
  );
}

// LABIB: the owner's call (2026-11-30): the Connect apps page in three sections, in both languages
function AppsPane() {
  const apps = useStore((s) => s.apps);
  const connected = useConnectedView();
  useAppsLive();
  // another account has other connections: the directory is asked for again
  const account = useRef(apps?.account);
  useEffect(() => {
    if (account.current === apps?.account) return;
    account.current = apps?.account;
    clearCatalogCache();
  }, [apps?.account]);

  if (!apps) return <div className="flex flex-1 items-center justify-center text-muted"><Spinner size={18} /></div>;
  return connected ? <Connected /> : <Browse />;
}

/** LABIB: the Marketplace's three sections, in the owner's order. */
type MarketSection = 'apps' | 'agents' | 'skills';
const SECTIONS: { id: MarketSection; icon: LucideIcon; view: AppsView }[] = [
  { id: 'apps', icon: AppsAdd, view: 'browse' },
  { id: 'agents', icon: Bot, view: 'agents' },
  { id: 'skills', icon: BookOpen, view: 'skills' },
];
const sectionOf = (view: AppsView): MarketSection => (view === 'agents' || view === 'skills' ? view : 'apps');

/** The Marketplace's sidebar: Apps, Agents, Skills. */
function MarketNav({ section }: { section: MarketSection }) {
  const t = useT();
  return (
    <nav aria-label={t('labib.market.nav')} className="flex w-[210px] shrink-0 flex-col gap-1 border-e border-[var(--ab-hairline)] px-3 pt-3">
      {SECTIONS.map((s) => {
        const on = s.id === section;
        return (
          <button
            key={s.id} type="button" aria-label={t(`labib.market.nav.${s.id}`)} aria-current={on ? 'page' : undefined} onClick={() => ui.openApps(s.view)}
            className={cn(
              'lb-title ab-pill squircle no-drag flex h-10 items-center gap-2.5 rounded-control px-3 text-start text-[19px]',
              on ? 'bg-[color-mix(in_srgb,var(--ab-fg)_7.5%,transparent)] font-medium text-fg' : 'text-fg-2 hover:bg-[color-mix(in_srgb,var(--ab-fg)_4%,transparent)] hover:text-fg',
              'focus-visible:outline-none focus-visible:shadow-[inset_0_0_0_2px_var(--ab-ring)]',
            )}
          >
            <Icon icon={s.icon} size={16} className={on ? 'text-fg' : 'text-muted'} />
            {heading(t(`labib.market.nav.${s.id}`)).children}
          </button>
        );
      })}
    </nav>
  );
}

/** The Marketplace as a full page in the main area (`MainLayout.tsx`), opened from the rail, a bot's panel, Settings and Quick Switcher. */
export function AppsPage({ onClose }: { onClose: () => void }) {
  const t = useT();
  const section = sectionOf(useStore((s) => s.appsView));
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented) return;
      const el = e.target as HTMLElement | null;
      if (el && (el.tagName === 'INPUT' || el.tagName === 'SELECT' || el.tagName === 'TEXTAREA' || el.isContentEditable)) return;
      onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col" data-market-page>
      <header className="drag flex shrink-0 items-center gap-3 border-b border-[var(--ab-hairline)] px-6 pt-[18px] pb-4 pe-[calc(24px+var(--wco-end))]">
        <CloseButton place="away" onClose={onClose} />
        <h1 className="flex shrink-0 items-center gap-2.5 text-[25px] leading-8 text-fg" aria-label={t('labib.market.title')}>
          <span className="ab-pill flex size-7 shrink-0 items-center justify-center rounded-[9px] bg-accent-soft text-accent"><Icon icon={AppsAdd} size={15} /></span>
          <span className="lb-title whitespace-nowrap">{heading(t('labib.market.title')).children}</span>
        </h1>
      </header>
      <div className="flex min-h-0 flex-1 overflow-hidden">
        <MarketNav section={section} />
        <div className="flex min-w-0 flex-1 flex-col">
          {section === 'apps' ? <AppsPane /> : (
            <Suspense fallback={<div className="flex flex-1 items-center justify-center text-muted"><Spinner size={18} /></div>}>
              {section === 'agents' ? <MarketAgents /> : <MarketSkills />}
            </Suspense>
          )}
        </div>
      </div>
    </div>
  );
}

/** Legacy modal wrapper kept for compatibility; Marketplace opens as `AppsPage` in `MainLayout`. */
export function AppsDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  // LABIB: the owner's call (2026-11-30): the Connect apps page in three sections, in both languages
  const t = useT();
  const section = sectionOf(useStore((s) => s.appsView));
  return (
    <Dialog
      open={open}
      onClose={onClose}
      // LABIB: the owner's call (2026-11-30): the Connect apps page in three sections, in both languages
      title={t('labib.market.title')}
      className="h-[min(780px,calc(100vh-2*var(--lb-modal-gap,24px)))] w-[min(1100px,calc(100vw-48px))]"
      bodyClassName="mt-3 flex overflow-hidden border-t border-[var(--ab-hairline)] p-0"
    >
      {/* LABIB: the owner's call (2026-11-30): the Connect apps page in three sections, in both languages */}
      <MarketNav section={section} />
      <div className="flex min-w-0 flex-1 flex-col">
        {section === 'apps' ? <AppsPane /> : (
          <Suspense fallback={<div className="flex flex-1 items-center justify-center text-muted"><Spinner size={18} /></div>}>
            {section === 'agents' ? <MarketAgents /> : <MarketSkills />}
          </Suspense>
        )}
      </div>
    </Dialog>
  );
}
