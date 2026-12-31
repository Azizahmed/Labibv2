/**
 * Jadawel on the Apps page: a panel above the other apps that connects it, and says in plain words how it is doing (not
 * connected, waiting for the browser, connected and to which workspace, connected for reading only, the sign-in ended,
 * not reachable). It draws what
 * it is given; the app's own flow does the connecting (apps/desktop features/apps/JadawelPanel.tsx).
 */
import { forwardRef, useRef, type ComponentType, type SVGProps } from 'react';
import { t } from '@appubot/chat-core';
import type { AppConnection } from '@appubot/protocol';
import { JADAWEL_BLOCK, JADAWEL_BLOCKS, JADAWEL_LOGO } from '@labib/jadawel';
import { useLang } from '../lang';
import './jadawel.css';

export { JADAWEL_IDEAS, JadawelPage, type JadawelPageProps } from './JadawelPage';
export { AppBuilding, type BuildState } from './AppBuilding';
export { aboutApp, buildingOf, builtApps, type Building, type BuiltApp } from './building';
export { AppFrame, type AppView, type OpenApp } from './AppFrame';
export { APP_ICONS, appKind } from './appKind';
export { JADAWEL_ALIAS, JADAWEL_ORIGIN, JADAWEL_SLUG, isJadawelPage } from '@labib/jadawel';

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
  /** whether their Jadawel account has a password, when Jadawel says; false: it was made for them as they connected */
  hasPassword?: boolean;
  /** asking whether it answers again */
  trying?: boolean;
  onConnect: () => void;
  onDisconnect: () => void;
  onOpen: () => void;
  onRetry: () => void;
}
/* eslint-enable @typescript-eslint/no-explicit-any */

const TONE: Partial<Record<JadawelState, string>> = { connected: 'text-success', reading: 'text-warning', ended: 'text-warning', away: 'text-warning' };

export const isLinked = (state: JadawelState): boolean => state === 'connected' || state === 'reading';

/** The sign-in just came back: the two marks come together, once. */
export function useJoined(state: JadawelState): boolean {
  // (it may say `none` for a moment between the two, while the new connection is read)
  const was = useRef(state), asked = useRef(false), joined = useRef(false);
  if (state === 'connecting') asked.current = true;
  if (was.current !== state) { joined.current = isLinked(state) && asked.current; was.current = state; if (isLinked(state)) asked.current = false; }
  return joined.current;
}

/** how it is doing, in a word or two; nothing while it isn't connected */
export const stateWord = (state: JadawelState): string | null => (state === 'none' || state === 'connecting' ? null : t(`labib.jadawel.${state}`));
/** and what that means for the person */
export const stateBody = (state: JadawelState): string => t(`labib.jadawel.${state === 'connected' ? 'ask' : state === 'none' || state === 'connecting' ? state : `${state}Body`}`);

/** Labib's face as a mark */
export function LabibFace() {
  return <svg viewBox="0 0 256 256" aria-hidden="true"><g className="lb-jd-eyes"><rect x="43" y="73" width="36.6" height="91.6" rx="18.3" /><rect x="176.4" y="73" width="36.6" height="91.6" rx="18.3" /></g></svg>;
}

/** Jadawel's blocks in the colour of the words around them, for the rail and the search */
export const JadawelIcon = forwardRef<SVGSVGElement, Omit<SVGProps<SVGSVGElement>, 'ref'> & { size?: number | string; absoluteStrokeWidth?: boolean }>(function JadawelIcon({ size = 17, strokeWidth: _, absoluteStrokeWidth: __, color: ___, ...rest }, ref) {
  return <svg ref={ref} width={size} height={size} viewBox="0 0 100 100" fill="currentColor" aria-hidden="true" {...rest}>{JADAWEL_BLOCKS.map(([x, y]) => <rect key={`${x}.${y}`} x={x} y={y} {...JADAWEL_BLOCK} />)}</svg>;
});

/** The buttons for how it is doing. */
export function JadawelActions({ Button, state, trying, onConnect, onDisconnect, onOpen, onRetry }: Omit<JadawelPanelProps, 'onDisconnect'> & Partial<Pick<JadawelPanelProps, 'onDisconnect'>>) {
  return (
    <>
      {state === 'none' ? <Button variant="primary" onClick={onConnect}>{t('labib.jadawel.connect')}</Button> : null}
      {state === 'connecting' ? <Button variant="secondary" onClick={onConnect}>{t('labib.jadawel.openAgain')}</Button> : null}
      {state === 'reading' ? <Button variant="primary" onClick={onConnect}>{t('labib.jadawel.allow')}</Button> : null}
      {state === 'ended' ? <Button variant="primary" onClick={onConnect}>{t('labib.jadawel.again')}</Button> : null}
      {state === 'away' ? <Button variant="secondary" loading={trying} onClick={onRetry}>{t('labib.jadawel.retry')}</Button> : null}
      {isLinked(state) ? <Button variant="secondary" onClick={onOpen}>{t('labib.jadawel.open')}</Button> : null}
      {onDisconnect && state !== 'none' && state !== 'connecting' ? <Button variant="ghost" onClick={onDisconnect}>{t('labib.jadawel.disconnect')}</Button> : null}
    </>
  );
}

export function JadawelPanel(p: JadawelPanelProps) {
  useLang(); // draws again in the other language
  const { state, workspace } = p;
  const linked = isLinked(state);
  const joined = useJoined(state);
  const status = stateWord(state);
  return (
    <section aria-label={t('labib.jadawel.name')} data-jadawel={state} className="mb-6 flex flex-wrap items-center gap-x-4 gap-y-3 rounded-card border border-[var(--ab-hairline)] bg-surface px-4 py-4">
      <span className={`lb-jd-pair${joined ? ' is-joining' : ''}`} aria-hidden="true">
        {linked ? <><span className="lb-jd-mark lb-jd-labib"><LabibFace /></span><i className="lb-jd-wire" /></> : null}
        <span className="lb-jd-mark lb-jd-blocks"><img src={JADAWEL_LOGO} alt="" draggable={false} /></span>
      </span>
      <div className="min-w-56 flex-1" aria-live="polite">
        <div className="flex flex-wrap items-baseline gap-x-2">
          <h3 className="text-lead leading-6 font-semibold text-fg">{t('labib.jadawel.name')}</h3>
          {status ? <span className={`text-ui font-medium ${TONE[state]}`}>{status}</span> : null}
        </div>
        {workspace && (linked || state === 'away') ? <p className="truncate text-copy leading-5 text-fg-2">{t('labib.jadawel.workspace', { name: `⁨${workspace}⁩` })}</p> : null}
        <p className="max-w-[62ch] text-copy leading-5 text-muted">{stateBody(state)}</p>
      </div>
      <div className="flex shrink-0 flex-wrap items-center gap-2"><JadawelActions {...p} /></div>
    </section>
  );
}
