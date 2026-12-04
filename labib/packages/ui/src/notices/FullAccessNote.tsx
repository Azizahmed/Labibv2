/**
 * The warning under a Full access choice for an engine whose terminal commands the countdown can't hold (Codex, Cursor,
 * Grok, GitHub Copilot, an agent the person added: labib/packages/outward engines.ts). It says what can happen and what
 * keeps the countdown, and blocks nothing: Full access is the person's to choose, and some want it. Shown in the agent's
 * settings, Settings' default for new agents, the New agent page's approvals and (short) in the permission menu itself.
 * On a computer that holds its agents' network sends (`netHold.ts`) it is softer: what is held, and what still isn't.
 */
import { t } from '@appubot/chat-core';
import { engineName, fullAccessWarns } from '@labib/outward';
import { useNetHold } from './netHold';
import './fullAccess.css';

// a first-strong isolate: an engine's Latin name keeps its own order inside the Arabic sentence
const isolate = (s: string): string => `⁨${s}⁩`;

/** The engine as the sentence names it: the window's own name for it, a built-in's, else "this agent". */
export function fullAccessEngine(providerId: string | undefined, name?: string): string {
  return isolate(name || engineName(providerId) || t('labib.fullAccess.thisEngine'));
}

export function FullAccessNote({ providerId, full, engine, short, className }: {
  providerId: string | undefined;
  /** Full access is the choice on screen */
  full: boolean;
  /** the engine's name as the window lists it (a profile's or an added agent's own) */
  engine?: string;
  /** one line, for the permission menu's Full access row */
  short?: boolean;
  className?: string;
}) {
  const held = useNetHold();
  if (!fullAccessWarns(providerId, full)) return null;
  const name = fullAccessEngine(providerId, engine);
  // dir="auto": the menu's rows are left to right, and an Arabic line inside one still reads right to left
  if (short) return <span dir="auto" className={['lb-full-access-short', className].filter(Boolean).join(' ')}>{t(held ? 'labib.fullAccess.held.short' : 'labib.fullAccess.short')}</span>;
  // the place's spacing goes on a wrapper: a settings card resets its rows' own borders, which would take the bar away
  return (
    <div className={className}>
      <div role="note" className="lb-full-access">
        <strong>{t(held ? 'labib.fullAccess.held.title' : 'labib.fullAccess.title', { engine: name })}</strong>
        <span>{t(held ? 'labib.fullAccess.held.body' : 'labib.fullAccess.body', { engine: name })}</span>
      </div>
    </div>
  );
}
