/**
 * The Inspector's panel: docked at the window's inline end (the right in English, the left in Arabic) over the app,
 * so the chat's own layout is left as it is. A time-ordered list of what passed between the app and the bot's agent,
 * the bot's gateway calls and its session's life; kind filters, a search, a row opened to its whole message as JSON
 * (copied with a click), pause, clear, export. JSON and protocol names always read left to right.
 */
import { memo, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react';
import { t, tn } from '@appubot/chat-core';
import type { InspectorEvent } from '@appubot/protocol';
import {
  clearInspector, closeInspector, getInspector, setInspectorEnabled, setInspectorPaused, setInspectorScope, setInspectorSearch, showAllInspectorKinds,
  subscribeInspector, toggleInspectorKind,
} from './inspectorStore';
import { INSPECTOR_KINDS, clock, duration, exportFile, shows } from './view';
import './inspector.css';

/** rows drawn at most (the newest of those that show) */
const ROWS_MAX = 1500;
const WIDTH_KEY = 'labib.inspector.width';
const WIDTH_MIN = 320;

function savedWidth(): number {
  try { const w = Number(globalThis.localStorage?.getItem(WIDTH_KEY)); return Number.isFinite(w) && w >= WIDTH_MIN ? w : 480; } catch { return 480; }
}

export function InspectorPanel() {
  const ui = useSyncExternalStore(subscribeInspector, getInspector, getInspector);
  const [width, setWidth] = useState(savedWidth);
  const [openRows, setOpenRows] = useState<ReadonlySet<number>>(() => new Set());
  const list = useRef<HTMLDivElement>(null);
  const atEnd = useRef(true);

  const shown = useMemo(() => ui.events.filter((e) => shows(e, ui.hidden, ui.search)), [ui.events, ui.hidden, ui.search]);
  const drawn = shown.length > ROWS_MAX ? shown.slice(shown.length - ROWS_MAX) : shown;

  // the list follows what comes while it is scrolled to its end
  useLayoutEffect(() => {
    const el = list.current;
    if (el && atEnd.current) el.scrollTop = el.scrollHeight;
  }, [drawn.length, ui.events]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => { if (e.key === 'Escape' && !e.defaultPrevented && document.activeElement?.closest('.lb-insp')) closeInspector(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const title = ui.scope === 'all' ? t('labib.inspector.allChats') : (ui.threadId && ui.bridge?.describe?.(ui.threadId)) || t('labib.inspector.thisChat');

  const resize = (down: ReactPointerEvent<HTMLDivElement>): void => {
    down.preventDefault();
    const rtl = getComputedStyle(document.documentElement).direction === 'rtl';
    const move = (e: PointerEvent): void => {
      const w = Math.round(Math.min(window.innerWidth - 80, Math.max(WIDTH_MIN, rtl ? e.clientX : window.innerWidth - e.clientX)));
      setWidth(w);
    };
    const up = (): void => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      setWidth((w) => { try { globalThis.localStorage?.setItem(WIDTH_KEY, String(w)); } catch { /* not kept */ } return w; });
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };

  const download = (): void => {
    const f = exportFile(ui.events, { threadId: ui.scope === 'all' ? null : ui.threadId, ...(ui.scope === 'chat' && ui.threadId && ui.bridge?.describe?.(ui.threadId) ? { title: ui.bridge.describe(ui.threadId)! } : {}) });
    const href = URL.createObjectURL(new Blob([f.text], { type: 'application/json' }));
    const a = document.createElement('a');
    a.href = href;
    a.download = f.name;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(href), 60_000);
  };

  const toggleRow = (id: number): void => setOpenRows((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });

  let body: ReactNode;
  if (ui.enabled === false) {
    body = (
      <div className="lb-insp-note">
        <p>{t('labib.inspector.off')}</p>
        <button type="button" className="lb-btn" data-variant="primary" onClick={() => void setInspectorEnabled(true)}>{t('labib.inspector.turnOn')}</button>
      </div>
    );
  } else if (ui.scope === 'chat' && !ui.local) {
    body = <div className="lb-insp-note"><p>{t('labib.inspector.remote')}</p></div>;
  } else if (ui.scope === 'chat' && !ui.threadId) {
    body = <div className="lb-insp-note"><p>{t('labib.inspector.noChat')}</p></div>;
  } else if (!ui.events.length) {
    body = <div className="lb-insp-note"><p>{t('labib.inspector.empty')}</p></div>;
  } else {
    body = (
      <div
        ref={list}
        className="lb-insp-list"
        role="list"
        onScroll={(e) => { const el = e.currentTarget; atEnd.current = el.scrollHeight - el.scrollTop - el.clientHeight < 24; }}
      >
        {drawn.map((e) => <Row key={e.id} e={e} open={openRows.has(e.id)} onToggle={toggleRow} all={ui.scope === 'all'} />)}
      </div>
    );
  }

  return (
    <aside className="lb-insp" style={{ width }} aria-label={t('labib.inspector.title')} data-mac={ui.bridge?.mac ? '' : undefined}>
      <div className="lb-insp-grip" role="separator" aria-orientation="vertical" aria-label={t('labib.inspector.resize')} onPointerDown={resize} />
      <header className="lb-insp-head">
        <div className="lb-insp-titles">
          <strong>{t('labib.inspector.title')}</strong>
          <span className="lb-muted" dir="auto">{title}</span>
        </div>
        <button type="button" className="lb-btn" data-variant="ghost" onClick={closeInspector}>{t('labib.inspector.close')}</button>
      </header>
      <div className="lb-insp-tools">
        <div className="lb-insp-seg" role="group">
          <button type="button" aria-pressed={ui.scope === 'chat'} onClick={() => setInspectorScope('chat')}>{t('labib.inspector.thisChat')}</button>
          <button type="button" aria-pressed={ui.scope === 'all'} onClick={() => setInspectorScope('all')}>{t('labib.inspector.allChats')}</button>
        </div>
        <span className="lb-spacer" />
        <button type="button" className="lb-btn" data-variant="ghost" aria-pressed={ui.paused} onClick={() => setInspectorPaused(!ui.paused)}>{ui.paused ? t('labib.inspector.resume') : t('labib.inspector.pause')}</button>
        <button type="button" className="lb-btn" data-variant="ghost" onClick={() => void clearInspector()}>{t('labib.inspector.clear')}</button>
        <button type="button" className="lb-btn" data-variant="ghost" disabled={!ui.events.length} onClick={download}>{t('labib.inspector.export')}</button>
      </div>
      <div className="lb-insp-filters">
        <input
          className="lb-field" type="search" dir="auto" placeholder={t('labib.inspector.search')} aria-label={t('labib.inspector.search')}
          value={ui.search} onChange={(e) => setInspectorSearch(e.currentTarget.value)}
        />
        <div className="lb-insp-chips">
          <button type="button" className="lb-insp-chip" aria-pressed={ui.hidden.size === 0} onClick={showAllInspectorKinds}>{t('labib.inspector.all')}</button>
          {INSPECTOR_KINDS.map((k) => (
            <button key={k} type="button" className="lb-insp-chip" data-kind={k} aria-pressed={!ui.hidden.has(k)} onClick={() => toggleInspectorKind(k)}>{t(`labib.inspector.kind.${k}`)}</button>
          ))}
        </div>
      </div>
      {body}
      <footer className="lb-insp-foot lb-muted">
        <span>{tn('labib.inspector.events', shown.length)}{shown.length !== ui.events.length ? ` / ${ui.events.length}` : ''}</span>
        {ui.paused ? <span>· {t('labib.inspector.paused')}</span> : null}
        {ui.error ? <span className="lb-error">· {t('labib.inspector.error', { error: ui.error })}</span> : null}
      </footer>
    </aside>
  );
}

const Row = memo(function Row({ e, open, onToggle, all }: { e: InspectorEvent; open: boolean; onToggle: (id: number) => void; all: boolean }) {
  const [copied, setCopied] = useState(false);
  const arrow = e.dir === 'send' ? '→' : e.dir === 'recv' ? '←' : '•';
  const where = e.source === 'gateway'
    ? (e.dir === 'send' ? t('labib.inspector.botCalls') : t('labib.inspector.gatewayAnswers'))
    : e.dir === 'send' ? t('labib.inspector.toAgent') : e.dir === 'recv' ? t('labib.inspector.fromAgent') : t('labib.inspector.kind.life');
  const copy = (): void => {
    void navigator.clipboard?.writeText(JSON.stringify(e, null, 2)).then(() => { setCopied(true); setTimeout(() => setCopied(false), 1200); }).catch(() => undefined);
  };
  return (
    <div className="lb-insp-row" role="listitem" data-kind={e.kind} data-open={open ? '' : undefined}>
      <button type="button" className="lb-insp-line" aria-expanded={open} onClick={() => onToggle(e.id)} title={where}>
        <span className="lb-insp-time" dir="ltr">{clock(e.ts)}</span>
        <span className="lb-insp-arrow" aria-label={where}>{arrow}</span>
        <span className="lb-insp-kind" data-kind={e.kind}>{t(`labib.inspector.kind.${e.kind}`)}</span>
        <span className="lb-insp-label" dir="auto">{e.label || e.method}</span>
        {e.count && e.count > 1 ? <span className="lb-insp-meta" dir="ltr">×{e.count}</span> : null}
        {e.durationMs !== undefined ? <span className="lb-insp-meta" dir="ltr">{duration(e.durationMs)}</span> : null}
      </button>
      {open ? (
        <div className="lb-insp-detail">
          <div className="lb-insp-detail-bar">
            <span className="lb-muted" dir="ltr">{[e.source, e.method, e.rpcId !== undefined ? `#${String(e.rpcId)}` : '', all ? e.threadId : ''].filter(Boolean).join(' · ')}</span>
            <span className="lb-spacer" />
            <button type="button" className="lb-btn" data-variant="ghost" onClick={copy}>{copied ? t('labib.inspector.copied') : t('labib.inspector.copy')}</button>
          </div>
          <pre className="lb-insp-json" dir="ltr">{JSON.stringify(e.data, null, 2)}</pre>
        </div>
      ) : null}
    </div>
  );
});
