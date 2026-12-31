/**
 * Jadawel's page once there are apps: all of them, the last changed first, each opened with one press. What it is
 * connected to, the account and the other buttons are kept small under them.
 */
import { intlLocale, t } from '@appubot/chat-core';
import type { MadeApp } from '@appubot/protocol';
import { AppTile, appKind } from './appKind';
import { Ideas, type JadawelPageProps } from './JadawelPage';

const STEPS: [Intl.RelativeTimeFormatUnit, number][] = [['minute', 60], ['hour', 24], ['day', 30], ['month', 12], ['year', Infinity]];

/** "3 hours ago" in the interface's language; nothing for a time that isn't there. */
export function ago(at: number | undefined, now = Date.now()): string {
  if (!at) return '';
  const words = new Intl.RelativeTimeFormat(intlLocale(), { numeric: 'auto' });
  // tanween is never written in Labib ("يومًا")
  const say = { format: (n: number, unit: Intl.RelativeTimeFormatUnit) => words.format(n, unit).replace(/[\u064b-\u064d]/g, '') };
  let n = Math.max(0, Math.round((now - at) / 60_000));
  if (n < 1) return say.format(0, 'second');
  for (const [unit, next] of STEPS) {
    if (n < next) return say.format(-n, unit);
    n = Math.round(n / next);
  }
  return '';
}

export function AppsHome({ apps, onApp, ...p }: JadawelPageProps & { apps: MadeApp[] }) {
  const { Button, state, workspace, hasPassword } = p;
  return (
    <div className="lb-ah" data-jadawel={state}>
      <h2 className="lb-title">{t('labib.jadawel.apps.title')}</h2>
      {state === 'reading' ? <div className="lb-ah-notice"><p>{t('labib.jadawel.readingBody')}</p><Button variant="primary" onClick={p.onConnect}>{t('labib.jadawel.allow')}</Button></div> : null}
      <ul className="lb-ah-apps">
        {apps.map((a) => (
          <li key={a.id}>
            <button type="button" onClick={() => onApp?.(a)}>
              <AppTile kind={appKind(a.name, a.table)} />
              <b><bdi>{a.name}</bdi></b>
              {a.changedAt ? <span>{t('labib.jadawel.apps.changed', { when: ago(a.changedAt) })}</span> : null}
            </button>
          </li>
        ))}
      </ul>
      {state === 'connected' ? <Ideas title={t('labib.jadawel.apps.another')} onIdea={p.onIdea} /> : null}
      <footer className="lb-ah-foot">
        <div>
          {workspace ? <p>{t('labib.jadawel.page.kept', { name: `⁨${workspace}⁩` })}</p> : null}
          {hasPassword === undefined ? null : <p>{hasPassword ? t('labib.jadawel.page.had') : `${t('labib.jadawel.page.made')} ${t('labib.jadawel.page.madeHow')}`}</p>}
        </div>
        <div className="lb-ah-buttons">
          <Button variant="secondary" onClick={p.onOpen}>{t('labib.jadawel.open')}</Button>
          <Button variant="ghost" onClick={p.onDisconnect}>{t('labib.jadawel.disconnect')}</Button>
        </div>
      </footer>
    </div>
  );
}
