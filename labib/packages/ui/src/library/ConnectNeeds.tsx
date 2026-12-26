/**
 * Once a ready agent is hired: the apps it needs, each marked connected or with a Connect button that starts the
 * window's own Apps flow (`HireBridge.connectApp`: Composio's sign-in first when needed, then the app's page in the
 * browser), and its sites with a line on signing in there. Nothing is connected without the person's click; Done closes.
 */
import { useCallback, useEffect, useState } from 'react';
import { t } from '@appubot/chat-core';
import type { AppConnection, Connector } from '@appubot/protocol';
import { appConnected } from '../agentHealth/model';
import type { HireBridge } from '../hireStore';
import type { AnyCall } from './builder';
import { appLabel, appName, isSite } from './words';
import './library.css';

export function ConnectNeeds({ name, apps, bridge, onDone }: { name: string; apps: readonly string[]; bridge: HireBridge; onDone: () => void }) {
  const call = bridge.call as unknown as AnyCall;
  const [seen, setSeen] = useState<{ connections: AppConnection[]; connectors: Connector[] } | null | 'unknown'>(null);
  const [opening, setOpening] = useState<string | null>(null);
  const read = useCallback(() => {
    void Promise.all([call('apps.connections', {}), call('connectors.list', {}).then((r) => r.connectors).catch(() => [] as Connector[])])
      .then(([connections, connectors]) => setSeen({ connections, connectors }), () => setSeen('unknown'));
  }, [call]);
  useEffect(() => {
    read();
    // back from the browser's sign-in page: read again
    window.addEventListener('focus', read);
    return () => window.removeEventListener('focus', read);
  }, [read]);

  const connect = async (slug: string) => {
    setOpening(slug);
    try {
      if (bridge.connectApp) await bridge.connectApp(slug);
      else await call('apps.connect', { slug });
    } catch { /* the window's own flow says what went wrong */ }
    setOpening(null);
    read();
  };

  return (
    <div className="lb-needs" data-connect-needs>
      <h2 className="lb-section lb-title" style={{ margin: 0, fontSize: 23 }}>{t('labib.connect.heading', { name })}</h2>
      <p className="lb-lede">{t('labib.connect.lede')}</p>
      {apps.map((a) => {
        if (isSite(a)) {
          return (
            <div key={a} className="lb-need" data-state="site">
              <div><strong>{appLabel(a)}</strong><span className="lb-meta">{t('labib.connect.site', { name: appName(a) })}</span></div>
            </div>
          );
        }
        const known = seen && seen !== 'unknown';
        const on = known && appConnected(a, seen.connections, seen.connectors);
        return (
          <div key={a} className="lb-need" data-state={on ? 'connected' : 'missing'} data-app={a}>
            <div>
              <strong>{appName(a)}</strong>
              {on ? <span className="lb-meta">{t('labib.connect.connected')}</span> : seen === 'unknown' ? <span className="lb-meta">{t('labib.connect.unknown')}</span> : null}
            </div>
            {on ? null : (
              <button type="button" className="lb-btn" data-variant="primary" disabled={opening !== null} onClick={() => void connect(a)}>
                {opening === a ? t('labib.connect.connecting') : t('labib.connect.connect')}
              </button>
            )}
          </div>
        );
      })}
      <div><button type="button" className="lb-btn" onClick={onDone}>{t('labib.connect.done')}</button></div>
    </div>
  );
}
