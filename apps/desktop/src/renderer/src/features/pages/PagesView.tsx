// LABIB: Pages, a rail page of its own (owner feedback, 2026-12-19 #4: "the shareable HTML page feature is hidden"):
// the pages the person asked the agents to build, or added or shared (`show_page`, kept as an HTML file of its chat;
// feedback 2026-12-28 #5: never a visual that only explains an answer), newest first or in the order picked, each drawn small as itself (the Files tab's tile), under its title, the agent that built it and when. A press
// opens it in the app; a right click, or its ⋯, opens its menu (feedback 2026-12-29 #3): Share page (a cloud computer's public
// link, with a password if they want one: features/share), Save as file, Go to the chat, Remove from Pages (nothing is
// deleted) and Delete page (it and every version of it, and its link).
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { FileAttachment } from '@appubot/protocol';
import { fileKind, fileTitle, getLocale } from '@appubot/chat-core';
import { shareDate } from '@labib/ui/shares';
import { iso } from '@labib/ui/appWords';
import { AppWindow, Download, Link, MessageSquare, Minus, MoreHorizontal, Search, Trash2 } from '../../components/ui/icons';
import { Button, EmptyState, Icon, Menu, Spinner, Tooltip, contextMenu, type MenuItems } from '../../components/ui';
import { PageFrame } from '../../components/layout/PageHeader';
import { call, confirm } from '../../lib/actions';
import { GatewayError, errorMessage, rpc } from '../../lib/gateway';
import { native } from '../../lib/native';
import { getState, pushToast, ui, useStore } from '../../lib/store';
import { t } from '../../lib/i18n';
import { PageTile } from '../files/FilesPanel';
import { saveRemoteFile, useRemoteComputer } from '../cloud/remoteFiles';
import { useCloudFiles, useCloudLink } from '../cloud/cloudClient';
import { PageViewerBody } from '../chat/PagePart';
import { ListControls, type ListOrder } from '../share/ListControls';
import { ListTabs } from '../share/ListTabs';
import { openShareLink } from '../share/ShareLinkDialog';
import { PageChat } from './PageChat';
import { activePage, closeAllPageTabs, closePageTab, openInPages, pagesChanged, showPagesTab, usePagesNav, usePagesRev } from './pagesNav';
import './pages.css';

export type PagesOrder = ListOrder;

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

async function savePage(f: FileAttachment, remote: boolean): Promise<void> {
  try {
    const path = remote ? await saveRemoteFile(f) : (await rpc('files.saveToDownloads', { id: f.id })).path;
    if (path) void native().showInFolder(path);
    pushToast({ level: 'success', title: t('labib.pages.saved') });
  } catch {
    pushToast({ level: 'error', title: t('labib.pages.saveFailed') });
  }
}

/** LABIB: Remove from Pages: it stays in its chat and in Files, and Undo puts it back (its tab closes on `file.updated`) */
async function removeFromPages(f: FileAttachment): Promise<void> {
  const put = (inPages: boolean) => call('files.setInPages', { id: f.id, inPages }, { errorTitle: t('labib.pages.changeFailed') });
  if (await put(false)) pushToast({ level: 'success', title: t('labib.pages.removed'), actions: [{ label: t('labib.pages.undo'), onClick: () => void put(true) }] });
}

/** LABIB: Delete page, once the person says so: every version of it, and its link (feedback 2026-12-29 #3) */
function deletePage(f: FileAttachment): void {
  confirm({
    title: t('labib.pages.deleteTitle', { name: iso(fileTitle(f)) }), body: t('labib.pages.deleteBody'), confirmLabel: t('labib.pages.delete'), danger: true,
    onConfirm: async () => {
      try {
        // a computer from before deletes the file alone
        await rpc('files.deletePage', { id: f.id }).catch(async (e: unknown) => {
          if (!(e instanceof GatewayError) || e.code !== 'unknown_method') throw e;
          if ((await rpc('files.delete', { ids: [f.id] })).failed.length) throw e;
        });
        pagesChanged({ ...f, inPages: false });
        pushToast({ level: 'success', title: t('labib.pages.deleted') });
      } catch (e) { pushToast({ level: 'error', title: t('labib.pages.deleteFailed'), body: errorMessage(e) }); }
    },
  });
}

/** a page's menu: on its card, its tab and its ⋯ */
function pageMenu(f: FileAttachment, remote: boolean): MenuItems {
  return [
    ...(usePagesNav.getState().active === f.id ? [] : [{ label: t('labib.pages.open'), icon: AppWindow, onSelect: () => openInPages(f) }]),
    { label: t('labib.pages.share'), icon: Link, onSelect: () => openShareLink({ kind: 'page', file: f }) },
    { label: t('labib.pages.save'), icon: Download, onSelect: () => void savePage(f, remote) },
    ...(f.threadId ? [{ label: t('labib.pages.chat'), icon: MessageSquare, onSelect: () => ui.openThread(f.threadId!) }] : []),
    'separator',
    // not for a computer from before (`inPages` unsaid), whose Pages lists every page
    ...(f.inPages ? [{ label: t('labib.pages.remove'), icon: Minus, onSelect: () => void removeFromPages(f) }] : []),
    { label: t('labib.pages.delete'), icon: Trash2, danger: true, onSelect: () => deletePage(f) },
  ];
}

function MoreButton({ f, remote, size }: { f: FileAttachment; remote: boolean; size: number }) {
  const label = t('labib.pages.options', { name: iso(fileTitle(f)) });
  return (
    <Menu
      align="end" label={label} items={pageMenu(f, remote)}
      trigger={(p) => <button {...p} type="button" className={ACTION} aria-label={label}><Icon icon={MoreHorizontal} size={size} /></button>}
    />
  );
}

/** the open page's own buttons, in the frame's head: Share, and the rest behind ⋯ */
function OpenPageActions({ f, remote }: { f: FileAttachment; remote: boolean }) {
  return (
    <div className="flex items-center gap-1">
      <Tooltip label={t('labib.pages.share')} side="bottom">
        <button type="button" className={ACTION} aria-label={t('labib.pages.share')} onClick={() => openShareLink({ kind: 'page', file: f })}><Icon icon={Link} size={15} /></button>
      </Tooltip>
      <MoreButton f={f} remote={remote} size={15} />
    </div>
  );
}

function PageCard({ f, botName, remote }: { f: FileAttachment; botName: string | undefined; remote: boolean }) {
  const meta = [t('labib.pages.by', { name: botName ?? t('labib.pages.anAgent') }), ...(f.createdAt ? [shareDate(f.createdAt)] : [])].join(' · ');
  return (
    <li className="pages-card flex min-w-0 flex-col gap-1.5" data-page={f.id} onContextMenu={contextMenu(() => pageMenu(f, remote))}>
      <PageTile f={f} onOpen={() => openInPages(f)} />
      <div className="flex min-w-0 items-center gap-1 px-0.5">
        <span className="min-w-0 flex-1 truncate text-note text-[var(--page-muted)]"><bdi>{meta}</bdi></span>
        <MoreButton f={f} remote={remote} size={15} />
      </div>
    </li>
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
  // and once it answers again: a list that couldn't be read isn't an empty one
  const connected = useStore((s) => s.conn === 'connected');
  const [again, setAgain] = useState(0);
  useEffect(() => { setListed(null); }, [computer, ready]);
  useEffect(() => {
    let alive = true;
    setFailed(false);
    if (!ready || !connected) return () => { alive = false; };
    void call('files.list', { limit: 5000, pages: true }, { errorTitle: t('labib.pages.loadFailed') }).then((list) => {
      if (!alive) return;
      if (list) setListed(list); else setFailed(getState().conn === 'connected');
    });
    return () => { alive = false; };
  }, [computer, ready, connected, rev, again]);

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
  const pageTabs = (
    <ListTabs
      label={t('labib.pages.tabs')} listLabel={t('labib.rail.pages')} icon={AppWindow}
      tabs={tabs.map((f) => ({ id: f.id, title: fileTitle(f) }))} active={active}
      onShow={showPagesTab} onClose={closePageTab} closeLabel={(name) => t('labib.pages.closeTab', { name })}
      menuOf={(id) => { const f = tabs.find((x) => x.id === id); return f ? pageMenu(f, remote) : []; }}
    />
  );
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
      actions={<ListControls query={query} onQuery={setQuery} searchLabel={t('labib.pages.search')} order={order} onOrder={setOrder} />}
    >
      <div className="pages-anchor">
      <div className="min-h-0 flex-1 overflow-y-auto px-5 pt-4 pb-24">
        <p className="mb-4 text-ui text-[var(--page-muted)]">{t('labib.pages.desc')}</p>
        {listed === null && !failed ? (
          <div className="flex justify-center py-16 text-[var(--page-muted)]"><Spinner size={16} /></div>
        ) : listed === null ? (
          <EmptyState icon={AppWindow} title={t('labib.pages.loadFailed')} action={<Button size="xs" variant="secondary" onClick={() => setAgain((n) => n + 1)}>{t('labib.share.again')}</Button>} />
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
