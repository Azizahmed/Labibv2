/**
 * Jadawel's own page, opened from the rail: how an app comes about (you ask, Labib builds it, Jadawel keeps it, you open
 * it) with the two marks at its middle, one button that sets everything up, and once they are connected, a few apps to
 * ask for. As soon as there are apps, the page is theirs (AppsHome.tsx). It draws what it is given; the app's own flow does the connecting (apps/desktop features/apps/JadawelPage.tsx).
 */
import { t } from '@appubot/chat-core';
import type { MadeApp } from '@appubot/protocol';
import { JADAWEL_BLOCK, JADAWEL_BLOCKS } from '@labib/jadawel';
import { useLang } from '../lang';
import { AppsHome } from './AppsHome';
import { JadawelActions, LabibFace, isLinked, stateBody, stateWord, useJoined, type JadawelPanelProps } from './index';
import './jadawelPage.css';

/** the apps offered once it is connected: each puts a request in the chat, for the person to send or change */
export const JADAWEL_IDEAS = ['invoices', 'customers', 'bookings', 'stock'] as const;

// disconnecting is only on the Apps page's panel (the owner, 2026-12-31)
export interface JadawelPageProps extends Omit<JadawelPanelProps, 'onDisconnect'> {
  /** signed out of Labib: they sign in to it first, and it goes on by itself */
  signedOut?: boolean;
  /** an app picked: its words for the chat */
  onIdea: (words: string) => void;
  /** the apps made so far; `loading` until that is known, `failed` when Jadawel didn't list them, none on an older computer */
  apps?: MadeApp[] | 'loading' | 'failed';
  onApp?: (app: MadeApp) => void;
}

export function Ideas({ title, onIdea }: { title: string; onIdea: (words: string) => void }) {
  return (
    <section className="lb-jp-ideas" aria-labelledby="lb-jp-ideas">
      <h3 id="lb-jp-ideas">{title}</h3>
      <ul>
        {JADAWEL_IDEAS.map((x) => (
          <li key={x}><button type="button" onClick={() => onIdea(t(`labib.jadawel.idea.${x}.ask`))}><b>{t(`labib.jadawel.idea.${x}`)}</b><span>{t(`labib.jadawel.idea.${x}.line`)}</span></button></li>
        ))}
      </ul>
    </section>
  );
}

function Blocks() {
  return (
    <svg viewBox="-26 -26 152 152" aria-hidden="true">
      {JADAWEL_BLOCKS.map(([x, y], i) => <rect key={i} x={x} y={y} {...JADAWEL_BLOCK} style={{ ['--i' as string]: i }} />)}
    </svg>
  );
}

function Scene({ linked, play }: { linked: boolean; play: boolean }) {
  return (
    <ol className="lb-jp-scene" data-linked={linked ? '' : undefined} data-play={play ? '' : undefined}>
      <li>
        <span className="lb-jp-art" aria-hidden="true"><span className="lb-jp-bubble">{t('labib.jadawel.page.asking')}</span></span>
        <span className="lb-jp-step">{t('labib.jadawel.page.step1')}</span>
      </li>
      <li>
        <span className="lb-jp-art" aria-hidden="true"><i className="lb-jp-line" /><span className="lb-jp-tile lb-jd-labib"><LabibFace /></span></span>
        <span className="lb-jp-step">{t('labib.jadawel.page.step2')}</span>
      </li>
      <li>
        <span className="lb-jp-art" aria-hidden="true"><i className="lb-jp-line lb-jp-wire" /><span className="lb-jp-tile lb-jp-blocks"><Blocks /></span></span>
        <span className="lb-jp-step">{t('labib.jadawel.page.step3')}</span>
      </li>
      <li>
        <span className="lb-jp-art" aria-hidden="true">
          <i className="lb-jp-line" />
          <span className="lb-jp-app"><b>{t('labib.jadawel.page.app')}</b>{[0, 1, 2].map((i) => <span key={i} className="lb-jp-row" style={{ ['--i' as string]: i }}><i /><u /></span>)}</span>
        </span>
        <span className="lb-jp-step">{t('labib.jadawel.page.step4')}</span>
      </li>
    </ol>
  );
}

export function JadawelPage(props: JadawelPageProps) {
  const { signedOut, onIdea, apps, onApp: _, ...p } = props;
  useLang(); // draws again in the other language
  const { state, workspace, hasPassword } = p;
  const linked = isLinked(state);
  const joined = useJoined(state);
  const fresh = state === 'none';
  const word = stateWord(state);
  if (linked && Array.isArray(apps) && apps.length) return <AppsHome {...props} apps={apps} />;
  // what is there decides the page: not one and then the other (just connected, the story goes on meanwhile)
  if (linked && apps === 'loading' && !joined) return <div className="lb-jp" aria-busy="true" />;
  return (
    <div className="lb-jp" data-jadawel={state}>
      {/* the story plays for someone who hasn't connected yet, and once more as the two are connected */}
      <Scene key={joined ? 'joined' : 'scene'} linked={linked || state === 'away'} play={fresh || joined} />
      <div className="lb-jp-words" aria-live="polite">
        <h2 className="lb-title">{t(linked ? 'labib.jadawel.page.titleOn' : 'labib.jadawel.page.title')}</h2>
        {word && state !== 'connected' ? <p className="lb-jp-warn">{word}</p> : null}
        <p>{fresh ? t('labib.jadawel.page.body') : state === 'connected' ? (workspace ? t('labib.jadawel.page.kept', { name: `⁨${workspace}⁩` }) : t('labib.jadawel.ask')) : stateBody(state)}</p>
      </div>
      <div className="lb-jp-actions"><JadawelActions {...p} /></div>
      {fresh ? <p className="lb-jp-note">{t(signedOut ? 'labib.jadawel.page.signIn' : 'labib.jadawel.page.setup')}</p> : null}
      {linked && hasPassword !== undefined ? (
        <div className="lb-jp-account">
          {hasPassword ? null : <b>{t('labib.jadawel.page.made')}</b>}
          <p>{t(hasPassword ? 'labib.jadawel.page.had' : 'labib.jadawel.page.madeHow')}</p>
        </div>
      ) : null}
      {linked && apps === 'failed' ? <div className="lb-jp-account" role="alert"><b>{t('labib.jadawel.apps.listFailed')}</b><p>{t('labib.jadawel.apps.failedBody')}</p></div> : null}
      {state === 'connected' ? <Ideas title={t('labib.jadawel.page.ideas')} onIdea={onIdea} /> : null}
    </div>
  );
}
