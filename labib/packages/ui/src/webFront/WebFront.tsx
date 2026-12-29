/**
 * One of the web version's first screens: who is on the card's edge (Labib alone while the account is read, then the
 * browser and the cloud computer), what is happening, and at most two things to do. The look is the sign-in page's, so
 * signing in and opening read as one thing. The page's first paint (firstPaint.ts) is this same card, before any script.
 */
import type { ReactNode } from 'react';
import { LABIB_TOKENS, markParts, WEB_FONT, webFontCss, webVars, type MarkEyes, type MarkKind } from '@labib/brand';
import '@labib/brand/mark.css';
import './front.css';

const FONTS = import.meta.glob<string>('../../../brand/assets/fonts/IBMPlexSansArabic-{Regular,Bold}.woff2', { eager: true, query: '?url', import: 'default' });
const fontUrl = (file: string): string => Object.entries(FONTS).find(([path]) => path.endsWith(`/${file}`))?.[1] ?? '';
const CSS = `${webFontCss(fontUrl)}.wf{${webVars('light')};font-family:${WEB_FONT.stack}}.dark .wf{${webVars('dark')}}.wf-ground{background:${LABIB_TOKENS.light.surface}}.dark .wf-ground{background:${LABIB_TOKENS.dark.surface}}`;

function Mark({ kind, eyes }: { kind: MarkKind; eyes: MarkEyes }) {
  const m = markParts(kind);
  return <svg className="mark" viewBox={m.viewBox} width={m.width} data-eyes={eyes} aria-hidden="true" focusable="false" dangerouslySetInnerHTML={{ __html: m.inner }} />;
}

/** how the browser and the cloud computer stand to each other */
export type Pair = 'opening' | 'waking' | 'setting-up' | 'failed' | 'paused' | 'cut';
const PAIR: Record<Pair, { browser: MarkEyes; cloud: MarkEyes; link: 'find' | 'on' | 'off' }> = {
  opening: { browser: 'end', cloud: 'open', link: 'find' },
  waking: { browser: 'end', cloud: 'closed', link: 'find' },
  'setting-up': { browser: 'end', cloud: 'down', link: 'find' },
  failed: { browser: 'open', cloud: 'closed', link: 'off' },
  paused: { browser: 'end', cloud: 'closed', link: 'off' },
  cut: { browser: 'closed', cloud: 'open', link: 'off' },
};

export interface WebFrontProps {
  /** none: Labib's own face, while what there is to open isn't known */
  pair?: Pair;
  /** Labib's own eyes, without a pair */
  eyes?: MarkEyes;
  title: string;
  line?: ReactNode;
  hint?: ReactNode;
  /** something is under way: a screen reader says each change */
  live?: boolean;
  /** more of the page comes under the card */
  short?: boolean;
  head?: ReactNode;
  actions?: ReactNode;
}

export function WebFront({ pair, eyes = 'open', title, line, hint, live, short, head, actions }: WebFrontProps) {
  const p = pair ? PAIR[pair] : null;
  return (
    <div className={short ? 'wf short' : 'wf'}>
      <style>{CSS}</style>
      {head ? <header className="front-head">{head}</header> : null}
      <main className="front-stage">
        {p ? (
          <div className="mark-scene" data-link={p.link}>
            <Mark kind="browser" eyes={p.browser} /><span className="mark-wire" aria-hidden="true" /><Mark kind="cloud" eyes={p.cloud} />
          </div>
        ) : <div className="wf-top"><Mark kind="labib" eyes={eyes} /></div>}
        <div className="wf-card">
          <div role={live ? 'status' : undefined}>
            <h1>{title}</h1>
            {line ? <p>{line}</p> : null}
          </div>
          {actions ? <div className="wf-acts">{actions}</div> : null}
          {hint ? <p className="hint">{hint}</p> : null}
        </div>
      </main>
    </div>
  );
}

/** the same ground under a longer page: a front with the plans below it, or the plans alone */
export const FrontGround = ({ children }: { children: ReactNode }) => <div className="wf-ground"><style>{CSS}</style>{children}</div>;

export const FrontButton = ({ main, onClick, children }: { main?: boolean; onClick: () => void; children: ReactNode }) => (
  <button type="button" className={main ? 'wf-btn main' : 'wf-btn'} onClick={onClick}>{children}</button>
);
