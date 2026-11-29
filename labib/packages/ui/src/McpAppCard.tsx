/**
 * A connector's own interface in the chat (MCP Apps, an `app` part; labib/packages/mcp-apps): the app's page in a
 * sandboxed frame, and Labib as its host.
 *
 * The frame loads from the gateway (`mcpApps.view`: this run's key for that one app), served with the policy its
 * resource declared and sandboxed to scripts and script-handled forms, never the app's origin: it can't reach the
 * window, its storage or cookies, the other frames, or any address its resource didn't declare. The window talks to
 * it by postMessage only, through `AppHostSession` (the protocol, apart from the DOM): `ui/initialize` gets the chat's
 * theme as the specification's variables, its language and the card's width; the tool's input and result follow; a
 * size it reports sets the card's height. What the app does for the person (calling its server's tools, writing in
 * the chat as them) waits on their yes, asked once in the card (`PermissionGate`, and the core checks it again); a
 * link opens in their browser. If the page navigates away from itself, the conversation stops.
 *
 * Where it can't be framed (another computer's chat, an app the core no longer has), the card says so and shows the
 * tool's words. The window's own parts come in through `McpAppsBridge` (apps/desktop's `features/chat/mcpAppsBridge.ts`).
 */
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { getLocale, t } from '@appubot/chat-core';
import type { MethodResult, Part } from '@appubot/protocol';
import { AppHostSession, AppRpcError, PermissionGate, RPC_DENIED, SANDBOX, hostStyleVariables, type ToolResult } from '@labib/mcp-apps';
import { useLang } from './lang';
import './ui.css';

export type AppPart = Extract<Part, { type: 'app' }>;
export type McpAppView = MethodResult<'mcpApps.view'>;

/** What the card needs of the window. */
export interface McpAppsBridge {
  view(appId: string): Promise<McpAppView>;
  call(appId: string, name: string, args: Record<string, unknown>): Promise<Record<string, unknown>>;
  message(appId: string, content: unknown[]): Promise<void>;
  /** whether the person allowed the app in its chat; `grant` records their yes */
  permission(appId: string, grant?: boolean): Promise<boolean>;
  /** opens a link in the person's browser */
  openLink(url: string): void | Promise<void>;
  /** the address of a gateway path on this computer, or null where the chat is another computer's */
  frameUrl(path: string): string | null;
  /** the chat's scheme (a hook) */
  useDark(): boolean;
  hostInfo: { name: string; version: string };
}

/** the shortest an app's card gets */
const MIN_H = 48;
/** an app that hasn't said its size yet */
const FIRST_H = 240;
/** an app shows whole up to this tall (taller scrolls inside its own page) */
const MAX_H = 1600;
const HEIGHTS_KEPT = 500;

/** each app's height as it last said it, so a card coming back opens at its size */
const heights = new Map<string, number>();
const remember = (appId: string, h: number) => {
  heights.delete(appId);
  heights.set(appId, h);
  if (heights.size > HEIGHTS_KEPT) heights.delete(heights.keys().next().value!);
};
const fit = (h: number) => Math.max(MIN_H, Math.min(MAX_H, Math.ceil(h)));

/** the chat's look now, as the specification's theme variables */
function hostStyles(): { variables: Record<string, string> } {
  const css = typeof document !== 'undefined' ? getComputedStyle(document.documentElement) : null;
  return { variables: hostStyleVariables((token) => css?.getPropertyValue(token) ?? '') };
}

function AppFallback({ part }: { part: AppPart }) {
  return (
    <>
      <p className="lb-app-note">{t('labib.mcpApps.unavailable')}</p>
      {part.text.trim() ? <p className="lb-app-text" dir="auto">{part.text}</p> : null}
    </>
  );
}

function AppFrame({ part, view, src, bridge }: { part: AppPart; view: McpAppView; src: string; bridge: McpAppsBridge }) {
  const box = useRef<HTMLDivElement>(null);
  const session = useRef<AppHostSession | null>(null);
  const [height, setHeight] = useState(() => heights.get(part.appId) ?? FIRST_H);
  const [asking, setAsking] = useState<((yes: boolean) => void) | null>(null);
  const [left, setLeft] = useState(false);
  const dark = bridge.useDark();
  const darkNow = useRef(dark);
  darkNow.current = dark;
  const lang = useLang();

  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    const frame = document.createElement('iframe');
    // scripts, and forms its scripts handle: no same-origin (so not the gateway's), no popups, no navigating the window
    frame.setAttribute('sandbox', SANDBOX);
    if (view.allow) frame.setAttribute('allow', view.allow);
    frame.setAttribute('aria-label', t('labib.mcpApps.label', { name: part.connector }));
    frame.referrerPolicy = 'no-referrer';
    frame.className = 'lb-app-frame';
    const width = () => Math.round(el.getBoundingClientRect().width) || undefined;
    const dims = () => { const w = width(); return { ...(w ? { width: w } : {}), maxHeight: MAX_H }; };

    const gate = new PermissionGate({
      check: () => bridge.permission(part.appId),
      grant: async () => { if (!(await bridge.permission(part.appId, true))) throw new Error('the yes wasn’t kept'); },
      ask: () => new Promise<boolean>((resolve) => { setAsking(() => (yes: boolean) => { setAsking(null); resolve(yes); }); }),
    });
    /** something the app does for the person: their yes first; the core's refusal, a refusal for the view */
    const acting = async <T,>(run: () => Promise<T>): Promise<T> => {
      await gate.ensure();
      try { return await run(); }
      catch (e) {
        if ((e as { code?: unknown })?.code === 'forbidden') gate.reset();
        throw new AppRpcError(RPC_DENIED, e instanceof Error ? e.message : String(e));
      }
    };
    const s = new AppHostSession({
      post: (m) => frame.contentWindow?.postMessage(m, '*'),
      hostInfo: bridge.hostInfo,
      hostCapabilities: { openLinks: {}, serverTools: {}, logging: {}, message: { text: {}, image: {} }, sandbox: { permissions: view.permissions, csp: view.csp } },
      hostContext: () => ({
        toolInfo: { tool: view.tool },
        theme: darkNow.current ? 'dark' : 'light',
        styles: hostStyles(),
        displayMode: 'inline', availableDisplayModes: ['inline'],
        containerDimensions: dims(),
        locale: getLocale(),
        timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
        userAgent: `${bridge.hostInfo.name}/${bridge.hostInfo.version}`,
        platform: 'desktop',
        deviceCapabilities: { touch: false, hover: true },
      }),
      toolInput: part.input,
      toolResult: part.result as ToolResult,
      callTool: (name, args) => acting(() => bridge.call(part.appId, name, args) as Promise<ToolResult>),
      openLink: async (url) => { await bridge.openLink(url); },
      sendMessage: (content) => acting(() => bridge.message(part.appId, content)),
      sizeChanged: ({ height: h }) => { if (h === undefined) return; const n = fit(h); remember(part.appId, n); setHeight(n); },
    });
    session.current = s;

    // the page is the app's only while it stays itself: a second load is it navigating away
    let loads = 0;
    const onLoad = () => { if (++loads > 1) { s.close(); setLeft(true); } };
    const onMessage = (e: MessageEvent) => { if (e.source === frame.contentWindow) void s.handle(e.data); };
    frame.addEventListener('load', onLoad);
    window.addEventListener('message', onMessage);
    let lastWidth = width();
    const ro = typeof ResizeObserver === 'function' ? new ResizeObserver(() => {
      const w = width();
      if (w && w !== lastWidth) { lastWidth = w; s.contextChanged({ containerDimensions: dims() }); }
    }) : null;
    ro?.observe(el);
    frame.src = src;
    el.appendChild(frame);
    return () => {
      ro?.disconnect();
      window.removeEventListener('message', onMessage);
      frame.removeEventListener('load', onLoad);
      // the specification's goodbye before the frame goes (the frame doesn't outlive the card to hear the answer)
      void s.teardown();
      s.close();
      frame.remove();
      session.current = null;
    };
  }, [src]); // eslint-disable-line react-hooks/exhaustive-deps

  // the chat's scheme or language changed: the app is told (after the window has drawn in its new colours)
  const shown = useRef({ dark, lang });
  useEffect(() => {
    if (shown.current.dark === dark && shown.current.lang === lang) return;
    shown.current = { dark, lang };
    const id = requestAnimationFrame(() => session.current?.contextChanged({ theme: dark ? 'dark' : 'light', styles: hostStyles(), locale: getLocale() }));
    return () => cancelAnimationFrame(id);
  }, [dark, lang]);

  return (
    <>
      <div ref={box} className="lb-app-box" style={{ height }} hidden={left} />
      {left ? <p className="lb-app-note">{t('labib.mcpApps.left')}</p> : null}
      {asking ? (
        <div className="lb-app-ask" role="group" aria-label={t('labib.mcpApps.label', { name: part.connector })}>
          <p dir="auto">{t('labib.mcpApps.ask', { name: part.connector })}</p>
          <button type="button" className="lb-btn" data-variant="primary" onClick={() => asking(true)}>{t('labib.mcpApps.allow')}</button>
          <button type="button" className="lb-btn" data-variant="ghost" onClick={() => asking(false)}>{t('labib.mcpApps.deny')}</button>
        </div>
      ) : null}
    </>
  );
}

export function McpAppCard({ part, bridge }: { part: AppPart; bridge: McpAppsBridge }) {
  useLang();
  const [view, setView] = useState<McpAppView | 'error' | null>(null);
  useEffect(() => {
    let alive = true;
    setView(null);
    bridge.view(part.appId).then((v) => { if (alive) setView(v); }, () => { if (alive) setView('error'); });
    return () => { alive = false; };
  }, [part.appId, bridge]);
  const src = view && view !== 'error' ? bridge.frameUrl(view.path) : null;
  const border = (view && view !== 'error' ? view.prefersBorder : undefined) ?? part.prefersBorder;
  const label = t('labib.mcpApps.label', { name: part.connector });
  const title = part.title ?? part.tool;
  return (
    // the app's bounds are always plain to see: a third party's page, inside the chat
    <section className="lb-app" data-border={border === false ? 'false' : 'true'} aria-label={label}>
      <header className="lb-app-head">
        <span dir="auto">{label}</span>
        <span aria-hidden="true">·</span>
        <span dir="auto" className="lb-app-tool">{title}</span>
      </header>
      {view === null ? (
        <div className="lb-app-wait" style={{ height: heights.get(part.appId) ?? 96 }}>{t('labib.mcpApps.loading', { name: part.connector })}</div>
      ) : view === 'error' || !src ? (
        <AppFallback part={part} />
      ) : (
        <AppFrame key={part.appId} part={part} view={view} src={src} bridge={bridge} />
      )}
    </section>
  );
}
