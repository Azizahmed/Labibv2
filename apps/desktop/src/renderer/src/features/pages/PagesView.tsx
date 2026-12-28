// LABIB: Pages, a rail page of its own (owner feedback, 2026-12-19 #4: "the shareable HTML page feature is hidden"):
// the pages the person asked the agents to build, or added or shared (`show_page`, kept as an HTML file of its chat;
// feedback 2026-12-28 #5: never a visual that only explains an answer), newest first or in the order picked, each drawn small as itself (the Files tab's tile), under its title, the agent that built it and when. A press
// opens it in the app; under it, Copy share link (a cloud computer's public link, `shares.createPage`: the person's
// click is the approval), Save as file, Go to the chat and Remove from Pages (nothing is deleted). On a computer without share links the button says so.
import { heading } from '@labib/ui/kashida'; // LABIB: titles in the display face, with their مدة
import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import type { FileAttachment } from '@appubot/protocol';
import { fileKind, fileTitle, getLocale } from '@appubot/chat-core';
import { shareDate } from '@labib/ui/shares';
import { AppWindow, Copy, Download, MessageSquare, Minus, Search, X } from '../../components/ui/icons';
import { EmptyState, Icon, Spinner, Tooltip, cn } from '../../components/ui';
import { PageFrame } from '../../components/layout/PageHeader';
import { call } from '../../lib/actions';
import { GatewayError, rpc } from '../../lib/gateway';
import { native } from '../../lib/native';
import { pushToast, ui, useStore } from '../../lib/store';
import { t } from '../../lib/i18n';
import { PageTile } from '../files/FilesPanel';
import { saveRemoteFile, useRemoteComputer } from '../cloud/remoteFiles';
import { useCloudFiles, useCloudLink } from '../cloud/cloudClient';
import { PageViewerBody } from '../chat/PagePart';
import { PageChat } from './PageChat';
import { activePage, closeAllPageTabs, closePageTab, openInPages, showPagesTab, usePagesNav, usePagesRev } from './pagesNav';
import './pages.css';

export type PagesOrder = 'newest' | 'oldest' | 'name';
const ORDERS: readonly PagesOrder[] = ['newest', 'oldest', 'name'];

/** a page a bot built (`show_page` keeps it as an HTML file of its chat) */
export const isShownPage = (f: FileAttachment): boolean => fileKind(f) === 'page';
/** when it was built; a computer from before says nothing, and its list already comes newest first */
const when = (f: FileAttachment): number => f.createdAt ?? 0;

/** the pages to show: the listed ones, matching the search, in the order picked */
export function pagesShown(listed: readonly FileAttachment[], query: string, order: PagesOrder, lang?: string): FileAttachment[] {
  const words = query.trim().toLocaleLowerCase(lang).split(/\s+/).filter(Boolean);
  // LABIB: a page rebuilt under the same title in the same chat replaces the old one
  const newestFirst = listed.filter(isShownPage).sort((a, b) => when(b) - when(a));
  const seenTitles = new Set<string>();
  const deduped = newestFirst.filter((f) => {
    if (!f.threadId) return true;
    const k = `${f.threadId}\u0000${fileTitle(f).trim().toLowerCase()}`;
    if (seenTitles.has(k)) return false;
    seenTitles.add(k);
    return true;
  });
  const out = deduped.filter((f) => {
    const title = fileTitle(f).toLocaleLowerCase(lang);
    return words.every((w) => title.includes(w));
  });
  if (order === 'name') return out.sort((a, b) => fileTitle(a).localeCompare(fileTitle(b), lang) || when(b) - when(a));
  // stable: pages a computer from before sent without a time keep its order (newest first), reversed for Oldest
  return order === 'oldest' ? out.reverse().sort((a, b) => when(a) - when(b)) : out;
}

const ACTION = 'inline-flex size-7 items-center justify-center rounded-[8px] text-[var(--page-muted)] outline-none hover:bg-[var(--page-hover)] hover:text-[var(--page-fg)] focus-visible:shadow-[0_0_0_2px_var(--ab-ring)] disabled:opacity-40';

/** Copy share link and Save as file, for a page's card and for the page open in Pages */
function usePageActions(f: FileAttachment, remote: boolean) {
  const [busy, setBusy] = useState<'share' | 'save' | null>(null);
  const share = async () => {
    setBusy('share');
    try {
      const s = await rpc('shares.createPage', { pageId: f.id });
      await navigator.clipboard.writeText(s.url).catch(() => undefined);
      pushToast({ level: 'success', title: t('labib.pages.shared', { date: shareDate(s.expiresAt) }) });
    } catch (e) {
      const unavailable = e instanceof GatewayError && e.code === 'unavailable';
      pushToast(unavailable ? { level: 'info', title: t('labib.pages.shareUnavailable') } : { level: 'error', title: t('labib.pages.shareFailed') });
    } finally { setBusy(null); }
  };
  const save = async () => {
    setBusy('save');
    try {
      const path = remote ? await saveRemoteFile(f) : (await rpc('files.saveToDownloads', { id: f.id })).path;
      if (path) void native().showInFolder(path);
      pushToast({ level: 'success', title: t('labib.pages.saved') });
    } catch {
      pushToast({ level: 'error', title: t('labib.pages.saveFailed') });
    } finally { setBusy(null); }
  };
  return { busy, share, save };
}

/** LABIB: Remove from Pages: it stays in its chat and in Files, and Undo puts it back (its tab closes on `file.updated`) */
async function removeFromPages(f: FileAttachment): Promise<void> {
  const put = (inPages: boolean) => call('files.setInPages', { id: f.id, inPages }, { errorTitle: t('labib.pages.changeFailed') });
  if (await put(false)) pushToast({ level: 'success', title: t('labib.pages.removed'), actions: [{ label: t('labib.pages.undo'), onClick: () => void put(true) }] });
}

/** not for a computer from before (`inPages` unsaid), whose Pages lists every page */
function RemoveButton({ f, size }: { f: FileAttachment; size: number }) {
  if (!f.inPages) return null;
  return (
    <Tooltip label={t('labib.pages.remove')}>
      <button type="button" className={ACTION} aria-label={t('labib.pages.remove')} onClick={() => void removeFromPages(f)}>
        <Icon icon={Minus} size={size} />
      </button>
    </Tooltip>
  );
}

/** the open page's own buttons, in the frame's head: share, save and its chat (feedback 2026-12-20 #5) */
function OpenPageActions({ f, remote }: { f: FileAttachment; remote: boolean }) {
  const { busy, share, save } = usePageActions(f, remote);
  return (
    <div className="flex items-center gap-1">
      <Tooltip label={t('labib.pages.share')}>
        <button type="button" className={ACTION} aria-label={t('labib.pages.share')} disabled={busy !== null} onClick={() => void share()}>
          {busy === 'share' ? <Spinner size={12} /> : <Icon icon={Copy} size={15} />}
        </button>
      </Tooltip>
      <Tooltip label={t('labib.pages.save')}>
        <button type="button" className={ACTION} aria-label={t('labib.pages.save')} disabled={busy !== null} onClick={() => void save()}>
          {busy === 'save' ? <Spinner size={12} /> : <Icon icon={Download} size={15} />}
        </button>
      </Tooltip>
      {f.threadId ? (
        <Tooltip label={t('labib.pages.chat')}>
          <button type="button" className={ACTION} aria-label={t('labib.pages.chat')} onClick={() => ui.openThread(f.threadId!)}>
            <Icon icon={MessageSquare} size={15} />
          </button>
        </Tooltip>
      ) : null}
      <RemoveButton f={f} size={15} />
    </div>
  );
}

function PageCard({ f, botName, remote }: { f: FileAttachment; botName: string | undefined; remote: boolean }) {
  const { busy, share, save } = usePageActions(f, remote);
  const meta = [t('labib.pages.by', { name: botName ?? t('labib.pages.anAgent') }), ...(f.createdAt ? [shareDate(f.createdAt)] : [])].join(' · ');
  return (
    <li className="pages-card flex min-w-0 flex-col gap-1.5" data-page={f.id}>
      <PageTile f={f} onOpen={() => openInPages(f)} />
      <div className="flex min-w-0 items-center gap-1 px-0.5">
        <span className="min-w-0 flex-1 truncate text-note text-[var(--page-muted)]"><bdi>{meta}</bdi></span>
        <Tooltip label={t('labib.pages.share')}>
          <button type="button" className={ACTION} aria-label={t('labib.pages.share')} disabled={busy !== null} onClick={() => void share()}>
            {busy === 'share' ? <Spinner size={12} /> : <Icon icon={Copy} size={14} />}
          </button>
        </Tooltip>
        <Tooltip label={t('labib.pages.save')}>
          <button type="button" className={ACTION} aria-label={t('labib.pages.save')} disabled={busy !== null} onClick={() => void save()}>
            {busy === 'save' ? <Spinner size={12} /> : <Icon icon={Download} size={14} />}
          </button>
        </Tooltip>
        {f.threadId ? (
          <Tooltip label={t('labib.pages.chat')}>
            <button type="button" className={ACTION} aria-label={t('labib.pages.chat')} onClick={() => ui.openThread(f.threadId!)}>
              <Icon icon={MessageSquare} size={14} />
            </button>
          </Tooltip>
        ) : null}
        <RemoveButton f={f} size={14} />
      </div>
    </li>
  );
}

/**
 * LABIB: the top bar's tabs (feedback 2026-12-21 #1): the list first, then a tab for each open page, the one shown
 * joined to the panel; a page's tab closes with its ×, a middle click, Delete or Ctrl+W, and ← → Home End move between them
 */
function PagesTabs({ tabs, active }: { tabs: readonly FileAttachment[]; active: string | null }) {
  const list = useRef<HTMLDivElement>(null);
  const ids: (string | null)[] = [null, ...tabs.map((f) => f.id)];
  const focusAt = (i: number) => requestAnimationFrame(() => list.current?.querySelectorAll<HTMLElement>('[role="tab"]')[i]?.focus());
  const onKey = (e: KeyboardEvent<HTMLButtonElement>, at: number) => {
    const id = ids[at];
    if (id && (e.key === 'Delete' || ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'w'))) {
      e.preventDefault();
      closePageTab(id);
      focusAt(Math.min(at, ids.length - 2));
      return;
    }
    if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(e.key)) return;
    e.preventDefault();
    const back = (e.key === 'ArrowLeft') !== (document.dir === 'rtl');
    const next = e.key === 'Home' ? 0 : e.key === 'End' ? ids.length - 1 : (at + (back ? -1 : 1) + ids.length) % ids.length;
    showPagesTab(ids[next] ?? null);
    focusAt(next);
  };
  const tab = (id: string | null, at: number, label: string, close?: () => void) => {
    const on = active === id;
    return (
      <div key={id ?? 'list'} className="page-tab pages-tab" data-joined={on ? '' : undefined} data-page-tab={id ? '' : undefined}>
        <span className="page-tab-shape" aria-hidden />
        <button
          type="button" role="tab" aria-label={id ? undefined : label} aria-selected={on} tabIndex={on ? 0 : -1} className="pages-tab-main"
          onClick={() => showPagesTab(id)} onKeyDown={(e) => onKey(e, at)}
          onAuxClick={close ? (e) => { if (e.button === 1) { e.preventDefault(); close(); } } : undefined}
        >
          <span className="page-tab-icon"><Icon icon={AppWindow} size={14} /></span>
          {/* LABIB: the page's own name in the display face; an open page keeps its title as it is */}
          <span dir="auto" className={id ? 'page-tab-title' : 'page-tab-title lb-title'}>{id ? label : heading(label).children}</span>
        </button>
        {close ? (
          <button type="button" tabIndex={-1} className="pages-tab-close" aria-label={t('labib.pages.closeTab', { name: label })} onClick={close}>
            <Icon icon={X} size={12} />
          </button>
        ) : null}
      </div>
    );
  };
  return (
    <div ref={list} role="tablist" aria-label={t('labib.pages.tabs')} className="page-tabs pages-tabs">
      {tab(null, 0, t('labib.rail.pages'))}
      {tabs.map((f, i) => tab(f.id, i + 1, fileTitle(f), () => closePageTab(f.id)))}
    </div>
  );
}

export function PagesView() {
  const threads = useStore((s) => s.threads);
  const bots = useStore((s) => s.bots);
  const lang = getLocale();
  const remote = !!useRemoteComputer();
  const computer = useCloudLink((s) => `${s.computer}:${s.team ?? ''}`);
  const ready = useCloudLink((s) => s.computer !== 'cloud' || s.ready);
  // a cloud computer's pages come through its channel: draw again once their copies are here
  useCloudFiles((s) => s.rev);
  const [listed, setListed] = useState<FileAttachment[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [query, setQuery] = useState('');
  const [order, setOrder] = useState<PagesOrder>('newest');

  // the computer says which pages are in Pages: read again as one arrives, is added or taken out
  const rev = usePagesRev((s) => s.rev);
  useEffect(() => { setListed(null); }, [computer, ready]);
  useEffect(() => {
    let alive = true;
    setFailed(false);
    if (!ready) return () => { alive = false; };
    void call('files.list', { limit: 5000, pages: true }, { errorTitle: t('labib.pages.loadFailed') }).then((list) => {
      if (!alive) return;
      if (list) setListed(list); else setFailed(true);
    });
    return () => { alive = false; };
  }, [computer, ready, rev]);

  const botOf = useMemo(() => {
    const names = new Map(bots.map((b) => [b.id, b.name]));
    const byThread = new Map(threads.map((th) => [th.id, names.get(th.botId)]));
    return (f: FileAttachment) => (f.threadId ? byThread.get(f.threadId) : undefined);
  }, [bots, threads]);
  const pages = useMemo(() => pagesShown(listed ?? [], query, order, lang), [listed, query, order, lang]);
  const any = useMemo(() => !!listed?.some(isShownPage), [listed]);
  const tabs = usePagesNav((s) => s.tabs);
  const active = usePagesNav((s) => s.active);
  const open = usePagesNav(activePage);
  // another computer's pages aren't this one's: its tabs close when the computer changes (not on the first draw, so a
  // page opened from a chat card keeps the tab it just got)
  const seenComputer = useRef(computer);
  useEffect(() => {
    if (seenComputer.current !== computer) closeAllPageTabs();
    seenComputer.current = computer;
  }, [computer]);
  const pageTabs = <PagesTabs tabs={tabs} active={active} />;
  const [chatOpen, setChatOpen] = useState(true);
  useEffect(() => { if (open) setChatOpen(true); }, [open?.id]);
  const showPage = useCallback((f: FileAttachment) => openInPages(f), []);

  // LABIB: a page open full size in its tab, its chat beside it (feedback 2026-12-20 #5, 2026-12-21 #1)
  if (open) {
    return (
      <PageFrame
        className="pages-root"
        title={fileTitle(open)}
        tabs={pageTabs}
        computer
        actions={<OpenPageActions f={open} remote={remote} />}
      >
        <div className="pages-anchor" data-chat-open={chatOpen ? '' : undefined}>
          <div className="pages-open-page"><PageViewerBody key={open.id} file={open} title={fileTitle(open)} fill /></div>
          <PageChat page={open} onPage={showPage} onOpenChange={setChatOpen} />
        </div>
      </PageFrame>
    );
  }

  return (
    <PageFrame
      className="pages-root"
      title={t('labib.rail.pages')}
      tabs={pageTabs}
      computer
      actions={(
        <div className="flex items-center gap-2">
          <label className="flex h-7 items-center gap-1.5 rounded-[8px] bg-[var(--page-chip)] px-2 text-[var(--page-muted)]" data-page-drop="">
            <Icon icon={Search} size={13} />
            <input
              type="search" dir="auto" value={query} onChange={(e) => setQuery(e.target.value)} placeholder={t('labib.pages.search')} aria-label={t('labib.pages.search')}
              className="w-36 bg-transparent text-ui text-[var(--page-fg)] outline-none placeholder:text-[var(--page-placeholder)]"
            />
          </label>
          <div role="radiogroup" aria-label={t('labib.pages.sort')} className="flex items-center gap-0.5 rounded-[9px] bg-[var(--page-chip)] p-0.5">
            {ORDERS.map((o) => (
              <button
                key={o} type="button" role="radio" aria-checked={order === o} onClick={() => setOrder(o)}
                className={cn('h-6 rounded-[7px] px-2 text-note outline-none focus-visible:shadow-[0_0_0_2px_var(--ab-ring)]', order === o ? 'bg-[var(--page-card)] text-[var(--page-fg)] shadow-[0_0_0_1px_var(--page-card-ring)]' : 'text-[var(--page-muted)] hover:text-[var(--page-fg)]')}
              >
                {t(`labib.pages.sort.${o}`)}
              </button>
            ))}
          </div>
        </div>
      )}
    >
      <div className="pages-anchor">
      <div className="min-h-0 flex-1 overflow-y-auto px-5 pt-4 pb-24">
        <p className="mb-4 text-ui text-[var(--page-muted)]">{t('labib.pages.desc')}</p>
        {listed === null && !failed && !any ? (
          <div className="flex justify-center py-16 text-[var(--page-muted)]"><Spinner size={16} /></div>
        ) : !any ? (
          <EmptyState icon={AppWindow} title={t('labib.pages.empty')} body={t('labib.pages.emptyBody')} />
        ) : !pages.length ? (
          <EmptyState icon={Search} title={t('labib.pages.noMatch', { query: query.trim() })} />
        ) : (
          <ul className="grid gap-x-4 gap-y-5 [grid-template-columns:repeat(auto-fill,minmax(260px,1fr))]" aria-label={t('labib.rail.pages')}>
            {pages.map((f) => <PageCard key={f.id} f={f} botName={botOf(f)} remote={remote} />)}
          </ul>
        )}
      </div>
      {/* LABIB: ask for a new page here; it opens as soon as it is built (feedback 2026-12-20 #5) */}
      <PageChat page={null} onPage={showPage} />
      </div>
    </PageFrame>
  );
}
