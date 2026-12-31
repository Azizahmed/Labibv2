/**
 * Jadawel on the Apps page: a panel above the other apps that connects it, and says in plain words how it is doing (not
 * connected, waiting for the browser, connected and to which workspace, connected for reading only, the sign-in ended,
 * not reachable). It draws what
 * it is given; the app's own flow does the connecting (apps/desktop features/apps/JadawelPanel.tsx).
 */
import type { ComponentType } from 'react';
import { t } from '@appubot/chat-core';
import type { AppConnection } from '@appubot/protocol';
import { JADAWEL_LOGO } from '@labib/jadawel';
import { useLang } from '../lang';

export { JADAWEL_ALIAS, JADAWEL_ORIGIN, JADAWEL_SLUG } from '@labib/jadawel';

export type JadawelState = 'none' | 'connecting' | 'connected' | 'reading' | 'ended' | 'away';

/** How it is doing, from its connection (at most one) and whether its sign-in is open in the browser. */
export function jadawelState(conn: Pick<AppConnection, 'status' | 'unreachable' | 'readOnly'> | undefined, connecting: boolean): JadawelState {
  if (connecting) return 'connecting';
  if (!conn) return 'none';
  if (conn.status !== 'ACTIVE') return 'ended';
  return conn.unreachable ? 'away' : conn.readOnly ? 'reading' : 'connected';
}

/* eslint-disable @typescript-eslint/no-explicit-any -- the app's own button, whose prop types live there */
export interface JadawelPanelProps {
  Button: ComponentType<any>;
  state: JadawelState;
  /** the workspace it is connected to, when Jadawel says */
  workspace?: string;
  /** asking whether it answers again */
  trying?: boolean;
  onConnect: () => void;
  onDisconnect: () => void;
  onOpen: () => void;
  onRetry: () => void;
}
/* eslint-enable @typescript-eslint/no-explicit-any */

const TONE: Partial<Record<JadawelState, string>> = { connected: 'text-success', reading: 'text-warning', ended: 'text-warning', away: 'text-warning' };

export function JadawelPanel({ Button, state, workspace, trying, onConnect, onDisconnect, onOpen, onRetry }: JadawelPanelProps) {
  useLang(); // draws again in the other language
  const status = state === 'connected' ? t('labib.jadawel.connected') : state === 'reading' ? t('labib.jadawel.reading') : state === 'ended' ? t('labib.jadawel.ended') : state === 'away' ? t('labib.jadawel.away') : null;
  const body = t(`labib.jadawel.${state === 'connected' ? 'ask' : state === 'reading' ? 'readingBody' : state === 'ended' ? 'endedBody' : state === 'away' ? 'awayBody' : state}`);
  return (
    <section aria-label={t('labib.jadawel.name')} data-jadawel={state} className="mb-6 flex flex-wrap items-center gap-x-4 gap-y-3 rounded-card border border-[var(--ab-hairline)] bg-surface px-4 py-4">
      <span className="flex size-11 shrink-0 items-center justify-center rounded-[11px] border border-[var(--ab-hairline)] bg-white"><img src={JADAWEL_LOGO} alt="" draggable={false} className="size-[66%] object-contain" /></span>
      <div className="min-w-56 flex-1" aria-live="polite">
        <div className="flex flex-wrap items-baseline gap-x-2">
          <h3 className="text-lead leading-6 font-semibold text-fg">{t('labib.jadawel.name')}</h3>
          {status ? <span className={`text-ui font-medium ${TONE[state]}`}>{status}</span> : null}
        </div>
        {workspace && (state === 'connected' || state === 'reading' || state === 'away') ? <p className="truncate text-copy leading-5 text-fg-2">{t('labib.jadawel.workspace', { name: `⁨${workspace}⁩` })}</p> : null}
        <p className="max-w-[62ch] text-copy leading-5 text-muted">{body}</p>
      </div>
      <div className="flex shrink-0 flex-wrap items-center gap-2">
        {state === 'none' ? <Button variant="primary" onClick={onConnect}>{t('labib.jadawel.connect')}</Button> : null}
        {state === 'connecting' ? <Button variant="secondary" onClick={onConnect}>{t('labib.jadawel.openAgain')}</Button> : null}
        {state === 'reading' ? <Button variant="primary" onClick={onConnect}>{t('labib.jadawel.allow')}</Button> : null}
        {state === 'ended' ? <Button variant="primary" onClick={onConnect}>{t('labib.jadawel.again')}</Button> : null}
        {state === 'away' ? <Button variant="secondary" loading={trying} onClick={onRetry}>{t('labib.jadawel.retry')}</Button> : null}
        {state === 'connected' || state === 'reading' ? <Button variant="secondary" onClick={onOpen}>{t('labib.jadawel.open')}</Button> : null}
        {state !== 'none' && state !== 'connecting' ? <Button variant="ghost" onClick={onDisconnect}>{t('labib.jadawel.disconnect')}</Button> : null}
      </div>
    </section>
  );
}
