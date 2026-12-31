/**
 * An app while an agent builds it, where it will open: a window that fills in as the agent works (the name it gave it,
 * its table's fields, then its rows), with the steps under it. What it shows is read from the chat (building.ts).
 */
import { t } from '@appubot/chat-core';
import { useLang } from '../lang';
import { AppTile, appKind } from './appKind';
import { BUILD_STEPS, type Building } from './building';
import type { JadawelPanelProps } from './index';
import './jadawelPage.css';

/** `working`; `waiting`: the agent asked something in the chat, or stopped before there was an app; `ready`: it is there, to open with a press */
export type BuildState = 'working' | 'waiting' | 'ready';

export function AppBuilding({ at, state, agent, Button, onOpen }: { at: Building; state: BuildState; agent?: string; Button: JadawelPanelProps['Button']; onOpen?: () => void }) {
  useLang();
  const now = BUILD_STEPS.indexOf(at.step);
  const name = at.name || at.table;
  return (
    <div className="lb-ab" data-state={state}>
      <div className="lb-ab-window" aria-hidden="true">
        <header>{name ? <AppTile kind={appKind(name, at.table)} /> : <i className="lb-ab-blank" />}{name ? <b key={name}><bdi>{name}</bdi></b> : <u />}</header>
        <div className="lb-ab-figures">{[0, 1, 2].map((i) => <span key={i} data-on={now >= 2 ? '' : undefined} style={{ ['--i' as string]: i }}><u /><u /></span>)}</div>
        <div className="lb-ab-table">
          <div className="lb-ab-fields">{at.fields.length ? at.fields.map((f, i) => <span key={f} style={{ ['--i' as string]: i }}><bdi>{f}</bdi></span>) : [0, 1, 2, 3].map((i) => <u key={i} />)}</div>
          {[0, 1, 2, 3].map((r) => <div key={r} className="lb-ab-row" style={{ ['--i' as string]: r }}>{(at.fields.length ? at.fields : [0, 1, 2, 3]).map((_, i) => <u key={i} />)}</div>)}
        </div>
      </div>
      <div className="lb-ab-words" role="status">
        <h2 className="lb-title">{t(`labib.jadawel.build.${state}`)}</h2>
        <p>{state === 'working' ? (agent ? t('labib.jadawel.build.by', { name: `⁨${agent}⁩` }) : null) : t(`labib.jadawel.build.${state}Body`)}</p>
      </div>
      {state === 'ready' && onOpen ? <Button variant="primary" onClick={onOpen}>{t('labib.jadawel.build.openApp')}</Button> : (
        <ol className="lb-ab-steps">
          {BUILD_STEPS.map((s, i) => <li key={s} data-at={i < now ? 'done' : i === now ? 'now' : undefined} aria-current={i === now ? 'step' : undefined}><i aria-hidden="true" />{t(`labib.jadawel.build.step.${s}`)}</li>)}
        </ol>
      )}
    </div>
  );
}
