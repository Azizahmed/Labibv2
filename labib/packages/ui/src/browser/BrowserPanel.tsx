/**
 * The Browser tab in the bot's panel (Threads · Computer · Browser · Advanced): the pages this bot opened in the Labib
 * browser (labib/packages/webmcp, `web_open`), from all its chats, live in the panel.
 *
 * A strip of the bot's pages (title, site, a dot while the bot acts on one), then the page's own row (back, forward,
 * reload, its address, "Open in its own window"), a banner while the bot works on it, the page itself, and the sites
 * allowed in the bot's chats, each with Remove. The page is the real one, drawn by the main process over the panel's
 * page area (`web.dock` with that area's rect), so the person clicks and types in it directly: that is how they take
 * over. Because it is drawn above the window's HTML, it leaves the panel (`web.dock {tabId: null}`) whenever something
 * could be under it: the panel closes or shows another tab or bot (unmount), a dialog, menu or popover overlaps it,
 * or an edge is being dragged; it comes back with fresh bounds afterwards (./model.ts holds those rules).
 *
 * For a bot on this computer only (the cloud computer has no Labib browser; RightPanel hides the tab there). The app
 * hands it the way to this computer's own gateway as `BrowserBridge` (apps/desktop's `features/bots/browserBridge.ts`).
 */
import { useCallback, useEffect, useRef, useState, type ReactNode, type RefObject } from 'react';
import { t, tn } from '@appubot/chat-core';
import type { MethodParams, MethodResult } from '@appubot/protocol';
import { useLang } from '../lang';
import {
  OVERLAY_SELECTOR, boundsOf, bringBack, displayUrl, dockTarget, nextDock, overlaps, pickTab, prune, sendToWindow, siteLabel, tabLabel,
  type BrowserChoice, type DockBounds, type DockCall, type WebSiteGrant, type WebTab,
} from './model';
import './browser.css';

export type BrowserMethod = 'web.tabs' | 'web.dock' | 'web.nav' | 'web.revoke';
export type BrowserNav = MethodParams<'web.nav'>['action'];

/** What the panel needs of the window. */
export interface BrowserBridge {
  /** a call to this computer's own gateway */
  call<M extends BrowserMethod>(method: M, params: MethodParams<M>): Promise<MethodResult<M>>;
  /** `fn` runs on each `web.tabs.changed` (its bot's id); returns the unsubscribe */
  onChanged(fn: (botId: string) => void): () => void;
  /** a chat's name, for the allowed sites */
  threadTitle?(threadId: string): string | undefined;
}

export interface BrowserPanelProps {
  bridge: BrowserBridge;
  bot: { id: string; name: string };
  /** the app's own dialog is open over the window (its store's modal) */
  covered?: boolean;
}

/** The panel's word for the tab, in the interface's language (RightPanel's top row). */
export function useBrowserTabLabel(): string {
  useLang();
  return t('labib.browser.tab');
}

/** the page area's corners, as the panel draws them and as the docked page is clipped */
const RADIUS = 10;
/** after the last resize: one more measurement, once the layout settled */
const SETTLE_MS = 120;

type Loaded = { tabs: WebTab[]; sites: WebSiteGrant[] };
type Failure = 'unavailable' | 'failed';

const codeOf = (e: unknown): string | undefined =>
  e && typeof e === 'object' && 'code' in e && typeof (e as { code: unknown }).code === 'string' ? (e as { code: string }).code : undefined;

export function BrowserPanel({ bridge, bot, covered = false }: BrowserPanelProps) {
  useLang();
  const [data, setData] = useState<Loaded | null>(null);
  const [failure, setFailure] = useState<Failure | null>(null);
  const [choice, setChoice] = useState<BrowserChoice>({ chosen: null, inWindow: new Set() });
  const area = useRef<HTMLDivElement>(null);
  const overlaid = useOverlayOver(area);
  const dragging = useEdgeDrag();

  // the bot's pages: now, and again on each change the main process announces (one call at a time, the last one wins)
  const load = useCallback(() => {
    let live = true;
    let busy = false;
    let again = false;
    const run = () => {
      if (busy) { again = true; return; }
      busy = true;
      bridge.call('web.tabs', { botId: bot.id }).then(
        (r) => { if (live) { setData(r); setFailure(null); setChoice((c) => prune(c, r.tabs)); } },
        (e: unknown) => { if (live) setFailure(codeOf(e) === 'unavailable' ? 'unavailable' : 'failed'); },
      ).finally(() => {
        busy = false;
        if (live && again) { again = false; run(); }
      });
    };
    run();
    const off = bridge.onChanged((id) => { if (id === bot.id) run(); });
    return { retry: run, stop: () => { live = false; off(); } };
  }, [bridge, bot.id]);
  const retry = useRef<() => void>(() => {});
  useEffect(() => {
    setData(null);
    setFailure(null);
    setChoice({ chosen: null, inWindow: new Set() });
    const l = load();
    retry.current = l.retry;
    return l.stop;
  }, [load]);

  const tabs = data?.tabs ?? [];
  const selected = pickTab(tabs, choice.chosen);
  const tab = tabs.find((x) => x.id === selected) ?? null;

  useDock({ bridge, area, selected, inWindow: choice.inWindow, covered: covered || overlaid, dragging, botId: bot.id });

  const nav = (action: BrowserNav) => {
    if (!tab) return;
    if (action === 'window') setChoice((c) => sendToWindow(c, tab.id));
    void bridge.call('web.nav', { tabId: tab.id, action }).catch(() => undefined);
  };

  return (
    <BrowserView
      botName={bot.name}
      data={data}
      failure={failure}
      selected={selected}
      inWindow={!!selected && choice.inWindow.has(selected)}
      areaRef={area}
      threadTitle={bridge.threadTitle}
      onSelect={(id) => setChoice((c) => ({ ...c, chosen: id }))}
      onClose={(id) => void bridge.call('web.nav', { tabId: id, action: 'close' }).catch(() => undefined)}
      onNav={nav}
      onShowHere={() => { if (tab) setChoice((c) => bringBack(c, tab.id)); }}
      onRevoke={(g) => void bridge.call('web.revoke', { threadId: g.threadId, site: g.site }).catch(() => undefined)}
      onRetry={() => retry.current()}
    />
  );
}

/* ------------------------------------------------------------------ docking */

/**
 * Keeps the main process's docked page where the page area is: one `web.dock` per animation frame at most while the
 * area moves or resizes, the last one once it settles, nothing when nothing changed, and the page taken out when the
 * panel goes (unmount) or the bot changes.
 */
function useDock(o: {
  bridge: BrowserBridge; area: RefObject<HTMLDivElement | null>; selected: string | null; inWindow: ReadonlySet<string>;
  covered: boolean; dragging: boolean; botId: string;
}): void {
  const inputs = useRef(o);
  inputs.current = o;
  const last = useRef<DockCall | null>(null);
  const frame = useRef(0);
  const settle = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  const sync = useCallback(() => {
    const i = inputs.current;
    const el = i.area.current;
    const bounds = el ? boundsOf(el.getBoundingClientRect()) : null;
    const target = dockTarget({ selected: i.selected, inWindow: i.inWindow, covered: i.covered, dragging: i.dragging, bounds });
    const call = nextDock(last.current, target, bounds, RADIUS);
    if (!call) return;
    last.current = call;
    void i.bridge.call('web.dock', call).catch(() => undefined);
  }, []);

  const schedule = useCallback(() => {
    if (typeof requestAnimationFrame === 'undefined') return sync();
    if (!frame.current) frame.current = requestAnimationFrame(() => { frame.current = 0; sync(); });
    clearTimeout(settle.current);
    settle.current = setTimeout(sync, SETTLE_MS);
  }, [sync]);

  // what decides it changed: say so now (taking the page out must not wait a frame: a menu is opening over it)
  useEffect(() => { sync(); }, [sync, o.selected, o.inWindow, o.covered, o.dragging]);

  // the area moved or changed size: the panel's width, the window's, the allowed sites opening under it
  useEffect(() => {
    const el = o.area.current;
    const ro = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(schedule);
    if (el) ro?.observe(el);
    window.addEventListener('resize', schedule);
    return () => {
      ro?.disconnect();
      window.removeEventListener('resize', schedule);
    };
  }, [o.area, schedule, o.selected]);

  // the panel goes, or shows another bot: the page leaves it
  useEffect(() => () => {
    if (frame.current) cancelAnimationFrame(frame.current);
    frame.current = 0;
    clearTimeout(settle.current);
    if (last.current?.tabId) void inputs.current.bridge.call('web.dock', { tabId: null }).catch(() => undefined);
    last.current = null;
  }, [o.botId]);
}

/** Whether a dialog, menu or popover of the window overlaps the page area now (they are drawn under the live page). */
export function useOverlayOver(area: RefObject<HTMLDivElement | null>, tooltipsUnder = false): boolean {
  const [over, setOver] = useState(false);
  useEffect(() => {
    if (typeof MutationObserver === 'undefined' || typeof document === 'undefined') return;
    let frame = 0;
    const check = () => {
      frame = 0;
      const el = area.current;
      const bounds = el ? boundsOf(el.getBoundingClientRect()) : null;
      let hit = false;
      if (bounds) {
        for (const node of document.querySelectorAll(OVERLAY_SELECTOR)) {
          if (el?.contains(node)) continue;
          // a hint that shows on the way past would make a page that fills the window blink
          if (tooltipsUnder && node.querySelector('[role="tooltip"]')) continue;
          for (const r of node.getClientRects()) if (r.width > 0 && r.height > 0 && overlaps(bounds, r)) { hit = true; break; }
          if (hit) break;
        }
      }
      setOver(hit);
    };
    const later = () => { if (!frame) frame = requestAnimationFrame(check); };
    const mo = new MutationObserver(later);
    mo.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['role', 'data-state', 'open', 'hidden'] });
    check();
    return () => { mo.disconnect(); if (frame) cancelAnimationFrame(frame); };
  }, [area, tooltipsUnder]);
  return over;
}

/** Whether an edge (a `role="separator"` resize handle: the panel's, the sidebar's) is being dragged now. */
export function useEdgeDrag(): boolean {
  const [dragging, setDragging] = useState(false);
  useEffect(() => {
    if (typeof document === 'undefined') return;
    const down = (e: PointerEvent) => {
      if (e.target instanceof Element && e.target.closest('[role="separator"]')) setDragging(true);
    };
    const up = () => setDragging(false);
    document.addEventListener('pointerdown', down, true);
    document.addEventListener('pointerup', up, true);
    document.addEventListener('pointercancel', up, true);
    window.addEventListener('blur', up);
    return () => {
      document.removeEventListener('pointerdown', down, true);
      document.removeEventListener('pointerup', up, true);
      document.removeEventListener('pointercancel', up, true);
      window.removeEventListener('blur', up);
    };
  }, []);
  return dragging;
}

/* ------------------------------------------------------------------ what it draws */

export interface BrowserViewProps {
  botName: string;
  /** null: not loaded yet */
  data: Loaded | null;
  failure: Failure | null;
  selected: string | null;
  /** the page on show is in its own window */
  inWindow: boolean;
  areaRef?: RefObject<HTMLDivElement | null>;
  threadTitle?: (threadId: string) => string | undefined;
  onSelect(tabId: string): void;
  onClose(tabId: string): void;
  onNav(action: BrowserNav): void;
  onShowHere(): void;
  onRevoke(grant: WebSiteGrant): void;
  onRetry(): void;
}

/** The panel as it looks for a given state (no calls of its own: BrowserPanel feeds it, and the tests render it). */
export function BrowserView(p: BrowserViewProps) {
  if (!p.data) {
    if (p.failure) {
      return (
        <div className="lb-br lb-br-center">
          <p className="lb-br-note">{p.failure === 'unavailable' ? t('labib.browser.unavailable') : t('labib.browser.failed', { bot: p.botName })}</p>
          {p.failure === 'failed' ? <button type="button" className="lb-btn" onClick={p.onRetry}>{t('labib.browser.retry')}</button> : null}
        </div>
      );
    }
    return <div className="lb-br lb-br-center" aria-busy="true"><p className="lb-br-note">{t('labib.browser.loading')}</p></div>;
  }
  const { tabs, sites } = p.data;
  const tab = tabs.find((x) => x.id === p.selected) ?? null;
  return (
    <div className="lb-br">
      {tab ? (
        <>
          <div className="lb-br-tabs" role="tablist" aria-label={t('labib.browser.pages', { bot: p.botName })}>
            {tabs.map((x) => (
              <div key={x.id} className="lb-br-tab" data-active={x.id === tab.id || undefined}>
                <button type="button" role="tab" aria-selected={x.id === tab.id} className="lb-br-tab-pick" title={displayUrl(x.url)} onClick={() => p.onSelect(x.id)}>
                  {x.busy ? <span className="lb-br-dot" role="img" aria-label={t('labib.browser.working')} /> : <Icon name="globe" />}
                  <span className="lb-br-tab-text">
                    <span className="lb-br-tab-title" dir="auto">{tabLabel(x)}</span>
                    <bdi className="lb-br-tab-site" dir="ltr">{siteLabel(x.url)}</bdi>
                  </span>
                </button>
                <button type="button" className="lb-br-icon lb-br-tab-x" aria-label={t('labib.browser.close', { page: tabLabel(x) })} title={t('labib.browser.close', { page: tabLabel(x) })} onClick={() => p.onClose(x.id)}>
                  <Icon name="x" />
                </button>
              </div>
            ))}
          </div>

          <div className="lb-br-bar">
            <IconButton label={t('labib.browser.back')} icon="back" disabled={!tab.canBack || p.inWindow} onClick={() => p.onNav('back')} />
            <IconButton label={t('labib.browser.forward')} icon="forward" disabled={!tab.canForward || p.inWindow} onClick={() => p.onNav('forward')} />
            {tab.loading
              ? <IconButton label={t('labib.browser.stop')} icon="x" disabled={p.inWindow} onClick={() => p.onNav('stop')} />
              : <IconButton label={t('labib.browser.reload')} icon="reload" disabled={p.inWindow} onClick={() => p.onNav('reload')} />}
            <div className="lb-br-address" aria-label={t('labib.browser.address')} title={displayUrl(tab.url)}>
              <bdi className="lb-br-url" dir="ltr">{displayUrl(tab.url)}</bdi>
              {tab.tools > 0 ? <span className="lb-br-tools">{tn('labib.browser.tools', tab.tools)}</span> : null}
            </div>
            <IconButton label={t('labib.browser.window')} icon="window" disabled={p.inWindow} onClick={() => p.onNav('window')} />
          </div>

          {tab.busy ? (
            <div className="lb-br-busy" role="status">
              <span className="lb-br-dot" aria-hidden="true" />
              <span className="lb-br-busy-text"><strong>{t('labib.browser.busy', { bot: p.botName })}</strong> <span>{t('labib.browser.busyHint')}</span></span>
            </div>
          ) : null}

          {/* the live page is drawn over this area by the main process; what's here shows only while it isn't */}
          <div ref={p.areaRef} className="lb-br-page" style={{ borderRadius: RADIUS }} data-docked={tab.docked || undefined}>
            {p.inWindow ? (
              <div className="lb-br-center">
                <p className="lb-br-note">{t('labib.browser.inWindow')}</p>
                <button type="button" className="lb-btn" onClick={p.onShowHere}>{t('labib.browser.showHere')}</button>
              </div>
            ) : (
              <div className="lb-br-center lb-br-ghost">
                <Icon name="globe" size={28} />
                <p className="lb-br-ghost-title" dir="auto">{tabLabel(tab)}</p>
                <bdi className="lb-br-ghost-site" dir="ltr">{tab.loading ? t('labib.browser.loading') : siteLabel(tab.url)}</bdi>
              </div>
            )}
          </div>
        </>
      ) : (
        <div className="lb-br-center lb-br-empty">
          <Icon name="globe" size={28} />
          <p className="lb-br-note">{t('labib.browser.empty', { bot: p.botName })}</p>
        </div>
      )}

      <Sites sites={sites} botName={p.botName} threadTitle={p.threadTitle} onRevoke={p.onRevoke} />
    </div>
  );
}

function Sites({ sites, botName, threadTitle, onRevoke }: { sites: WebSiteGrant[]; botName: string; threadTitle?: (id: string) => string | undefined; onRevoke(g: WebSiteGrant): void }) {
  return (
    <details className="lb-br-sites" open={sites.length > 0 && sites.length <= 3 ? true : undefined}>
      <summary>
        <span>{t('labib.browser.sites')}</span>
        <span className="lb-br-count">{sites.length}</span>
      </summary>
      {sites.length === 0 ? (
        <p className="lb-br-note lb-br-sites-none">{t('labib.browser.sitesNone', { bot: botName })}</p>
      ) : (
        <ul>
          {sites.map((g) => {
            const chat = threadTitle?.(g.threadId);
            const site = siteLabel(g.site);
            return (
              <li key={`${g.threadId} ${g.site}`}>
                <span className="lb-br-site-text">
                  <bdi className="lb-br-site" dir="ltr" title={g.site}>{site}</bdi>
                  {chat ? <span className="lb-br-site-chat">{t('labib.browser.inChat', { chat })}</span> : null}
                </span>
                <button type="button" className="lb-btn" data-variant="ghost" aria-label={t('labib.browser.removeSite', { site })} onClick={() => onRevoke(g)}>
                  {t('labib.browser.remove')}
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </details>
  );
}

function IconButton({ label, icon, disabled, onClick }: { label: string; icon: IconName; disabled?: boolean; onClick(): void }) {
  return (
    <button type="button" className="lb-br-icon" aria-label={label} title={label} disabled={disabled} onClick={onClick}>
      <Icon name={icon} />
    </button>
  );
}

type IconName = 'back' | 'forward' | 'reload' | 'x' | 'window' | 'globe';
/** back and forward point the way the language reads (browser.css flips them in Arabic); the others have no direction */
const PATHS: Record<IconName, ReactNode> = {
  back: <path d="M15 6l-6 6 6 6" />,
  forward: <path d="M9 6l6 6-6 6" />,
  reload: <><path d="M20 11a8 8 0 1 0-2.3 5.7" /><path d="M20 4v7h-7" /></>,
  x: <path d="M17 7 7 17M7 7l10 10" />,
  window: <><rect x="4" y="5" width="16" height="14" rx="2.5" /><path d="M4 9h16" /><path d="M13 13h4v4" /><path d="M17 13l-5 5" /></>,
  globe: <><circle cx="12" cy="12" r="8.5" /><path d="M3.5 12h17" /><path d="M12 3.5c2.4 2.3 3.6 5.1 3.6 8.5s-1.2 6.2-3.6 8.5c-2.4-2.3-3.6-5.1-3.6-8.5s1.2-6.2 3.6-8.5z" /></>,
};

function Icon({ name, size = 16 }: { name: IconName; size?: number }) {
  return (
    <svg className={name === 'back' || name === 'forward' ? 'lb-br-svg lb-br-flip' : 'lb-br-svg'} viewBox="0 0 24 24" width={size} height={size} fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {PATHS[name]}
    </svg>
  );
}

export type { DockBounds, WebSiteGrant, WebTab };
