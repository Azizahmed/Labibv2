/**
 * The four permission choices as Orca's picker shows them (wave 3, change 5): a list of cards, each with a radio mark,
 * its name in bold and one line on what it does, the chosen one highlighted. The agent's settings, Settings' default,
 * the chat's picker (inside its menu) and the New agent page all show it. Names and lines come in the interface's
 * language (`choiceWords`); an engine's own mode that isn't one of the four keeps the engine's words.
 */
import { useRef, type KeyboardEvent, type ReactNode } from 'react';
import './permissions.css';

export interface PermissionCard {
  /** what `onPick` gets: the engine's own id, or the choice's own (Claude Code's) */
  id: string;
  name: string;
  description?: string;
  /** under the card: the Full access warning for an engine whose commands the countdown can't hold */
  note?: ReactNode;
}

export function PermissionCards({ cards, value, onPick, label, labelledBy, autoFocus, className }: {
  cards: readonly PermissionCard[];
  value: string;
  onPick: (id: string) => void;
  label?: string;
  labelledBy?: string;
  /** focus the chosen card (in a menu that just opened) */
  autoFocus?: boolean;
  className?: string;
}) {
  const list = useRef<HTMLDivElement>(null);
  const shown = cards.some((c) => c.id === value) ? value : '';
  // a radio group: arrows move between the cards and pick, as the platform's radio buttons do (and flip in Arabic)
  const onKey = (e: KeyboardEvent<HTMLDivElement>) => {
    const keys: Record<string, number> = { ArrowDown: 1, ArrowUp: -1, ArrowRight: 1, ArrowLeft: -1 };
    let step = keys[e.key];
    if (!step) return;
    if ((e.key === 'ArrowRight' || e.key === 'ArrowLeft') && getComputedStyle(e.currentTarget).direction === 'rtl') step = -step;
    e.preventDefault();
    const items = Array.from(list.current?.querySelectorAll<HTMLButtonElement>('[role="radio"]') ?? []);
    const i = items.indexOf(document.activeElement as HTMLButtonElement);
    const next = items[(i + step + items.length) % items.length];
    next?.focus();
    next?.click();
  };
  return (
    <div ref={list} role="radiogroup" aria-label={label} aria-labelledby={labelledBy} onKeyDown={onKey} className={['lb-perms', className].filter(Boolean).join(' ')}>
      {cards.map((c, i) => {
        const on = c.id === shown;
        return (
          <button
            key={c.id}
            type="button"
            role="radio"
            aria-checked={on}
            // one stop in the tab order: the chosen card, else the first
            tabIndex={on || (!shown && i === 0) ? 0 : -1}
            autoFocus={autoFocus && (on || (!shown && i === 0))}
            className="lb-perm"
            onClick={() => { if (!on) onPick(c.id); }}
          >
            <span className="lb-perm-mark" aria-hidden />
            <span className="lb-perm-text">
              <span className="lb-perm-name">{c.name}</span>
              {c.description ? <span className="lb-perm-desc">{c.description}</span> : null}
              {c.note}
            </span>
          </button>
        );
      })}
    </div>
  );
}
