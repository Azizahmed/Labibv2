// First screens for a new app, to choose one of: each drawn small, on a computer and a phone, in the look every new app
// starts with (Jadawel's kit, its `--jd-` colours), from the agent's own words. The pictures are not the app: they show
// what the screen would be about.
import type { ReactNode } from 'react';
import { t } from '@appubot/chat-core';
import type { ScreenPiece, ScreensProps } from '@labib/genui';
import { dirOf, useCardEnv } from './context';
import './screens.css';

type Item = ScreensProps['items'][number];
const range = (n: number) => Array.from({ length: n }, (_, i) => i);
/** `now`, `need` or nothing: the kit's two meanings of colour */
const role = (i: number, now: readonly number[], need: readonly number[]) => (now.includes(i) ? 'now' : need.includes(i) ? 'need' : undefined);

/** Each piece from the example words: `one(i)` is the i-th, blank past the last, so none is said twice; `w(i)` goes round. */
const PIECES: Record<ScreenPiece, (one: (i: number) => string, w: (i: number) => string) => ReactNode> = {
  day: (one) => {
    const bars = [[[4, 22, 'now'], [34, 26, ''], [70, 20, '']], [[0, 16, ''], [24, 30, 'need'], [62, 24, '']], [[12, 20, ''], [42, 26, 'now'], [78, 18, '']]] as const;
    return <div className="lb-ms-panel">{bars.map((lane, i) => (
      <div key={i} className="lb-ms-lane"><b>{one(i)}</b><span>{lane.map(([at, size, tone], k) => <i key={k} data-tone={tone || undefined} style={{ insetInlineStart: `${at}%`, inlineSize: `${size}%` }}>{tone ? one(3 + i) : ''}</i>)}</span></div>
    ))}</div>;
  },
  tickets: (_, w) => <>
    <div className="lb-ms-chips">{range(3).map((i) => <span key={i} data-tone="soft"><b>{6 - i * 2}</b> {w(i)}</span>)}</div>
    <div className="lb-ms-tickets">{range(3).map((i) => <div key={i} className="lb-ms-ticket" data-late={i === 0 || undefined}><b>{12 - i * 3}</b>{range(2 + (i % 2)).map((k) => <span key={k}>{2 - (k % 2)} {w(i + k)}</span>)}</div>)}</div>
  </>,
  shelf: (one) => <>
    <div className="lb-ms-jars">{range(5).map((i) => <div key={i}><span><i style={{ blockSize: `${[4, 18, 38, 64, 86][i]}%` }} />{i < 3 && <i data-tone="way" style={{ blockSize: `${[46, 34, 16][i]}%` }} />}</span><b>{one(i)}</b></div>)}</div>
    <div className="lb-ms-slider"><i /></div>
  </>,
  building: (one) => <div className="lb-ms-site"><div className="lb-ms-front">{range(12).map((i) => <span key={i} data-tone={role(i, [2, 9], [5])}>{one([5, 2, 9, 0, 7].indexOf(i))}</span>)}</div><div className="lb-ms-side"><b>{one(0)}</b><hr /><em /></div></div>,
  amounts: (one) => <>
    <div className="lb-ms-bar">{[14, 24, 12, 30, 20].map((n, i) => <i key={i} data-late={i < 1 ? 2 : i < 3 ? 1 : 0} style={{ flexGrow: n }} />)}</div>
    <div className="lb-ms-panel lb-ms-rows">{range(4).map((i) => <div key={i}><b>{one(i)}</b><hr /><span>{['6,400', '12,400', '4,750', '8,250'][i]}</span></div>)}</div>
  </>,
  people: (_, w) => <div className="lb-ms-groups">{range(3).map((g) => <div key={g} className="lb-ms-panel"><div>{range(6).map((i) => <i key={i} data-tone={(i + g) % 4 === 3 ? undefined : 'now'}>{[...w(g + i)][0]}</i>)}</div></div>)}</div>,
  month: (one) => <div className="lb-ms-month">{range(28).filter((i) => i !== 3 && i !== 19).map((i) => <span key={i} data-wide={i === 2 || i === 18 || undefined} data-tone={[9, 10, 11].includes(i) ? 'now' : [2, 3, 18, 19, 20].includes(i) ? 'set' : undefined}>{i === 2 ? one(0) : i === 18 ? one(1) : i + 1}</span>)}</div>,
  list: (one) => <div className="lb-ms-panel lb-ms-rows">{range(4).map((i) => <div key={i}><b>{one(i)}</b><hr /><em data-tone={i === 0 ? 'need' : undefined} /></div>)}</div>,
  figures: (one) => <>
    <div className="lb-ms-figures">{range(3).map((i) => <div key={i} className="lb-ms-panel"><span>{one(i)}</span><b>{['128', '34', '9'][i]}</b></div>)}</div>
    <div className="lb-ms-panel lb-ms-bars">{[40, 62, 48, 80, 58, 92, 70].map((n, i) => <i key={i} data-tone={i === 5 ? 'now' : undefined} style={{ blockSize: `${n}%` }} />)}</div>
  </>,
};

function MiniScreen({ item, phone = false }: { item: Item; phone?: boolean }) {
  const { names } = item;
  return (
    <div className="lb-ms" data-piece={item.piece} data-phone={phone || undefined}>
      <div className="lb-ms-in"><p>{item.line}</p>{PIECES[item.piece]((i) => names[i] ?? '', (i) => names[i % names.length]!)}</div>
    </div>
  );
}

export function ScreensCard({ p }: { p: ScreensProps }) {
  const env = useCardEnv();
  const last = env.picks.at(-1);
  const send = (action: 'choose' | 'any', userMessage: string, item?: string) => void env.send({ type: 'action', action, userMessage, ...(item ? { item } : {}) }).catch(() => undefined);
  return (
    <div className="lb-gu-screens">
      {p.items.map((it) => {
        const chosen = last?.action === 'choose' && last.item === it.id;
        return (
          <button key={it.id} type="button" className="lb-gu-screen" aria-pressed={chosen} disabled={env.busy} onClick={() => send('choose', t('labib.genui.screens.say', { name: it.title }), it.id)}>
            <span className="lb-gu-screen-pic" aria-hidden="true" dir={dirOf(it.line)}><MiniScreen item={it} /><MiniScreen item={it} phone /></span>
            <span className="lb-gu-screen-words"><span><b>{it.title}</b><span>{it.why}</span></span><span className="lb-gu-screen-go" aria-hidden="true">{t(chosen ? 'labib.genui.screens.chosen' : 'labib.genui.screens.choose')}</span></span>
          </button>
        );
      })}
      <div className="lb-gu-screens-foot">
        <button type="button" className="lb-btn" disabled={env.busy} data-picked={last?.action === 'any' || undefined} onClick={() => send('any', t('labib.genui.screens.anySay'))}>{t('labib.genui.screens.any')}</button>
        <span dir="auto">{t('labib.genui.screens.mix')}</span>
      </div>
    </div>
  );
}
