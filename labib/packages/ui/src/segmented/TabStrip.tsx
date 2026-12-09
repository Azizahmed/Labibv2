/**
 * A row of tabs that open and close (wave 5, the chat's tabs): the same shaded rounded bar as `Segmented`, the tab on
 * screen the same filled block, but its tabs can close (a ✕ at each one's end), a "+" follows the last tab, and when there
 * are many they shrink to share the bar, as a browser's do (titles cut with an ellipsis, down to a minimum), instead of
 * scrolling. The `fixed` tabs at its start (the chat's Home) keep their size and have no ✕; so does the "+".
 * The "+" sits after the last tab, as a browser's does (the owner, 2026-12-09; it sat right after the fixed tabs
 * before): with only the fixed tabs open it is right after them, and when the tabs overflow it stays at the bar's end.
 *
 *   <TabStrip label={t('…')} items={[{ id: 'home', label: 'Home', fixed: true }, { id: 't1', label: 'Invoices' }]}
 *     value={on} onChange={show} onClose={close} closeLabel={(it) => t('…', { name: it.label })}
 *     add={{ label: t('…'), onAdd: newTab, icon: <Plus /> }} closeIcon={<X />} />
 *
 * Why not `Segmented` itself: its entries are single buttons of their own width that scroll when they don't fit, with
 * no ✕ and no "+" among them; growing it to do both would change every other bar of choices in the app.
 *
 * Keyboard: the arrows move along the tabs and show them (← is the next one in Arabic), Home and End go to the ends,
 * Delete closes the focused tab where it can close; only the tab on screen is in the Tab order, then its ✕, then "+".
 * A middle click closes a tab too. Logical CSS only (segmented.css), so it mirrors in Arabic; the theme's tokens, so it
 * follows both looks, light and dark. Below the tabs' minimum their part of the bar scrolls after all, keeping the one on
 * screen in view; the fixed tabs and the "+" (pinned at the bar's end, after the part that scrolls) stay in view.
 */
import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type ReactElement, type ReactNode } from 'react';
import { hiddenSides, scrollToShow, segmentTarget } from './Segmented';
import './segmented.css';

export interface TabStripItem<T extends string> {
  id: T;
  /** its words: the tab's accessible name, and what it shows unless `content` is given */
  label: string;
  /** what the tab shows in the words' place (the chat's Home: a small picture, the agent's name, "Home") */
  content?: ReactNode;
  /** a small mark before the words (a call on, a reply not seen) */
  icon?: ReactNode;
  /** after the words, for screen readers mostly (what the mark says) */
  extra?: ReactNode;
  /** the tooltip; a tab that can be cut shows its whole words by default */
  hint?: string;
  /** keeps its size and has no ✕ (the chat's Home) */
  fixed?: boolean;
}

export interface TabStripProps<T extends string> {
  items: readonly TabStripItem<T>[];
  /** the tab on screen */
  value: T;
  onChange: (id: T) => void;
  /** a tab's ✕ (or Delete, or a middle click): never called for a `fixed` one (those lead the row) */
  onClose: (id: T) => void;
  /** what a screen reader calls the row */
  label: string;
  /** the ✕'s accessible name and tooltip for a tab */
  closeLabel: (item: TabStripItem<T>) => string;
  /** the ✕'s icon (an element: the caller's own icon set) */
  closeIcon: ReactNode;
  /** the "+": after the last tab (at the bar's end once the tabs overflow), its accessible name and tooltip `label` */
  add?: { label: string; onAdd: () => void; icon: ReactNode };
  /** wraps the ✕ and the "+" in a tooltip of the caller's own; it must render the element it is given */
  tip?: (el: ReactElement, label: string, kind: 'close' | 'add') => ReactNode;
  /** places the row (margins); segmented.css is unlayered, so it can't restyle it */
  className?: string;
}

const useIsoLayoutEffect = typeof window === 'undefined' ? useEffect : useLayoutEffect;
const isRtl = (el: HTMLElement | null): boolean => (el ? getComputedStyle(el).direction === 'rtl' : typeof document !== 'undefined' && document.documentElement.dir === 'rtl');

export function TabStrip<T extends string>({ items, value, onChange, onClose, label, closeLabel, closeIcon, add, tip, className }: TabStripProps<T>) {
  const row = useRef<HTMLDivElement>(null);
  const run = useRef<HTMLDivElement>(null);
  // the fixed tabs lead the row and the "+" ends it: both stay put, the tabs between them shrink and scroll
  const firstLoose = items.findIndex((it) => !it.fixed);
  const lead = firstLoose < 0 ? items.length : firstLoose;
  const chosen = items.findIndex((it) => it.id === value);
  const focusable = chosen >= 0 ? chosen : 0;
  const ids = items.map((it) => it.id).join('\u0000');
  const wrapTip = (el: ReactElement, words: string, kind: 'close' | 'add') => (tip ? tip(el, words, kind) : el);

  // past the tabs' minimum their part of the bar scrolls: the side hiding more fades (as Segmented), the tab on screen stays in view
  const [hidden, setHidden] = useState({ left: false, right: false });
  // the tab on screen, read by the resize watcher below (the bar narrows when a panel opens beside it)
  const onScreen = useRef(chosen - lead);
  onScreen.current = chosen - lead;
  const keepInView = (el: HTMLDivElement) => {
    const entry = el.querySelectorAll<HTMLElement>('.lb-tab')[onScreen.current];
    if (!entry || el.scrollWidth <= el.clientWidth + 1) return;
    const by = scrollToShow(el.getBoundingClientRect(), entry.getBoundingClientRect());
    if (by) el.scrollLeft += by;
  };
  useIsoLayoutEffect(() => {
    const el = run.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const measure = () => {
      const next = hiddenSides(el.scrollLeft, el.scrollWidth, el.clientWidth, isRtl(el));
      setHidden((h) => (h.left === next.left && h.right === next.right ? h : next));
    };
    measure();
    const seen = new ResizeObserver(() => { keepInView(el); measure(); });
    seen.observe(el);
    el.addEventListener('scroll', measure, { passive: true });
    return () => { seen.disconnect(); el.removeEventListener('scroll', measure); };
  }, [ids]);
  useIsoLayoutEffect(() => {
    if (run.current) keepInView(run.current);
  }, [chosen, ids]);

  const onKey = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.altKey || e.ctrlKey || e.metaKey) return;
    const tabs = row.current ? Array.from(row.current.querySelectorAll<HTMLButtonElement>('.lb-tab-main')) : [];
    const at = tabs.findIndex((b) => b === document.activeElement);
    if (at < 0) return; // the ✕ and the "+" are buttons of their own
    const here = items[at];
    if ((e.key === 'Delete' || e.key === 'Backspace') && here && !here.fixed) {
      e.preventDefault();
      onClose(here.id);
      return;
    }
    const next = segmentTarget(e.key, at, items.length, isRtl(row.current));
    const target = next === null ? undefined : items[next];
    if (next === null || !target) return;
    e.preventDefault();
    if (target.id !== value) onChange(target.id);
    tabs[next]?.focus();
  };

  const tab = (it: TabStripItem<T>, i: number) => {
    const on = i === chosen;
    return (
      <div key={it.id} className="lb-tab" data-on={on || undefined} data-fixed={it.fixed || undefined} data-id={it.id}>
        <button
          type="button"
          role="tab"
          aria-selected={on}
          tabIndex={i === focusable ? 0 : -1}
          title={it.hint ?? (it.fixed ? undefined : it.label)}
          aria-label={it.content ? it.label : undefined}
          className="lb-tab-main"
          onClick={() => { if (!on) onChange(it.id); }}
          onAuxClick={(e) => { if (e.button === 1 && !it.fixed) { e.preventDefault(); onClose(it.id); } }}
        >
          {it.icon ? <span className="lb-tab-icon" aria-hidden>{it.icon}</span> : null}
          {it.content ?? <span className="lb-tab-text" dir="auto">{it.label}</span>}
          {it.extra}
        </button>
        {it.fixed ? null : wrapTip(
          <button type="button" className="lb-tab-close" aria-label={closeLabel(it)} tabIndex={on ? 0 : -1} onClick={() => onClose(it.id)}>
            {closeIcon}
          </button>,
          closeLabel(it), 'close',
        )}
      </div>
    );
  };

  // the fixed tabs and the "+" stay put; the others share the room between them (and scroll only below their minimum).
  // The run sizes to its tabs, so the "+" right after it follows the last tab; once the tabs overflow the run shrinks
  // and scrolls, and the "+" (flex: none) keeps its place at the bar's end, always in view
  return (
    <div ref={row} role="tablist" aria-label={label} aria-orientation="horizontal" className={className ? `lb-seg lb-tabs ${className}` : 'lb-seg lb-tabs'} onKeyDown={onKey}>
      {items.slice(0, lead).map((it, i) => tab(it, i))}
      <div ref={run} className="lb-tabs-run" data-more-left={hidden.left || undefined} data-more-right={hidden.right || undefined}>
        {items.slice(lead).map((it, i) => tab(it, lead + i))}
      </div>
      {add ? wrapTip(<button type="button" className="lb-tab-add" aria-label={add.label} onClick={add.onAdd}>{add.icon}</button>, add.label, 'add') : null}
    </div>
  );
}
