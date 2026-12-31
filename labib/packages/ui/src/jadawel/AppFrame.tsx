/**
 * An app open inside Labib's window: the page area its page is laid over (labib/packages/wiring/src/jadawelView.ts), and
 * what is said there while it isn't. The page is a view of its own above this window's, so it is taken away while
 * something of Labib's (a dialog, a menu) opens over the area.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { t } from '@appubot/chat-core';
import type { MadeApp } from '@appubot/protocol';
import { useEdgeDrag, useOverlayOver } from '../browser/BrowserPanel';
import { boundsOf, type DockBounds } from '../browser/model';
import { useLang } from '../lang';
import { AppTile, appKind } from './appKind';
import type { JadawelPanelProps } from './index';
import './jadawelPage.css';

export type AppViewState = 'loading' | 'ready' | 'missing' | 'failed' | 'signedOut';
/** the desktop window's way to the view (its preload's `appView`) */
export interface AppView {
  call(c: { op: 'open' | 'reload'; url: string; bounds: DockBounds; radius?: number } | { op: 'warm'; url: string } | { op: 'hide' }): void;
  onState(cb: (s: { url: string; state: AppViewState }) => void): () => void;
}
export type OpenApp = Pick<MadeApp, 'name' | 'url' | 'table'>;

/** the page panel's corners (page.css) */
const RADIUS = 12;

export function AppFrame({ app, view, covered = false, reloads = 0, Button, onBrowser, onSignIn }: {
  app: OpenApp; view: AppView; Button: JadawelPanelProps['Button'];
  /** one of the app's own dialogs is open */
  covered?: boolean;
  /** raised by one to load the page anew */
  reloads?: number;
  onBrowser: () => void; onSignIn: () => void;
}) {
  useLang();
  const { url, name } = app;
  const area = useRef<HTMLDivElement>(null);
  const [state, setState] = useState<AppViewState>('loading');
  const overlaid = useOverlayOver(area, true);
  const dragging = useEdgeDrag();
  const hidden = covered || overlaid || dragging;

  useEffect(() => { setState('loading'); return view.onState((s) => { if (s.url === url) setState(s.state); }); }, [view, url]);

  const place = useCallback((op: 'open' | 'reload') => {
    const bounds = area.current ? boundsOf(area.current.getBoundingClientRect()) : null;
    if (bounds) view.call({ op, url, bounds, radius: RADIUS });
  }, [view, url]);

  useEffect(() => {
    if (hidden) { view.call({ op: 'hide' }); return; }
    const again = () => place('open');
    again();
    const ro = new ResizeObserver(again);
    if (area.current) ro.observe(area.current);
    window.addEventListener('resize', again);
    return () => { ro.disconnect(); window.removeEventListener('resize', again); };
  }, [view, place, hidden]);
  const was = useRef(reloads);
  useEffect(() => { if (was.current !== reloads) { was.current = reloads; place('reload'); } }, [reloads, place]);
  useEffect(() => () => view.call({ op: 'hide' }), [view]);

  return (
    <div ref={area} className="lb-af" data-state={state} role="region" aria-label={name} aria-busy={state === 'loading'}>
      {state === 'loading' ? <div className="lb-af-wait" role="status"><AppTile kind={appKind(name, app.table)} /><p>{t('labib.jadawel.apps.opening', { name: `⁨${name}⁩` })}</p></div>
        : state === 'ready' ? null : (
          <div className="lb-af-say" role="alert">
            <h2 className="lb-title">{t(`labib.jadawel.apps.${state}`)}</h2>
            <p>{t(`labib.jadawel.apps.${state}Body`)}</p>
            <div>
              {state === 'signedOut' ? <Button variant="primary" onClick={onSignIn}>{t('labib.jadawel.apps.signIn')}</Button> : <Button variant="primary" onClick={() => place('reload')}>{t('labib.jadawel.retry')}</Button>}
              <Button variant="secondary" onClick={onBrowser}>{t('labib.jadawel.apps.browser')}</Button>
            </div>
          </div>
        )}
    </div>
  );
}
