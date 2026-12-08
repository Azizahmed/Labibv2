/**
 * The app's one look for a row of choices (wave 4, the owner's screenshots 2026-12-08): every tab bar, menu row and
 * segmented switch sits in a shaded rounded bar, and the chosen entry is a filled block inside it (in dark, a block
 * darker than the bar; in light, a raised one), with its words in the text colour and the rest muted.
 *
 *   <Segmented kind="tabs" label={t('…')} items={[{ id: 'threads', label: t('…') }, …]} value={tab} onChange={setTab} />
 *   <Segmented label={t('…')} items={…} value={scheme} onChange={setScheme} fill />   // a choice, full width
 *
 * `kind="tabs"` is a tablist of tabs (it switches what shows below it); `choice` (the default) is a radiogroup of radios
 * (it sets a value). Either way the arrows move along it and pick as they go (← is the next one in Arabic, where the
 * row runs right to left), Home and End go to the ends, and only the chosen one is in the Tab order. Logical CSS only
 * (segmented.css), so the row mirrors in Arabic; its colours are the theme's tokens, so it follows the original look and
 * the Labib theme, light and dark.
 */
import { useEffect, useLayoutEffect, useRef, useState, type HTMLAttributes, type KeyboardEvent, type ReactElement, type ReactNode } from 'react';
import './segmented.css';

export interface SegmentItem<T extends string> {
  id: T;
  /** its words; with `iconOnly`, its accessible name and tooltip */
  label: string;
  /** a small icon before the words (an element: the caller's own icon set) */
  icon?: ReactNode;
  /** a count after the words (shown when above 0) */
  badge?: number;
  /** a few more words after them in their own style (a saving, a note); not part of the width the words hold */
  extra?: ReactNode;
  /** a tooltip (the `title`) when the words need one more line */
  hint?: string;
  /** this entry as its icon alone (its words stay its accessible name): a long row that names only the chosen one */
  iconOnly?: boolean;
  disabled?: boolean;
}

export interface SegmentedProps<T extends string> {
  items: readonly SegmentItem<T>[];
  /** the chosen entry's id (none is chosen when it matches no item) */
  value: T;
  onChange: (id: T) => void;
  /** what a screen reader calls the row */
  label: string;
  /** `tabs`: a tablist (switches what shows below); `choice` (default): a radiogroup (sets a value) */
  kind?: 'tabs' | 'choice';
  /** `sm` 26px, `md` 30px (default), `lg` 34px tall */
  size?: 'sm' | 'md' | 'lg';
  /** stretch to the width it is given, the entries sharing it */
  fill?: boolean;
  /** icons only; the words stay as the accessible name and tooltip */
  iconOnly?: boolean;
  /** tabs: the id of the panel they control */
  controls?: string;
  /** wraps an entry (a tooltip of the caller's own); it must render the entry it is given */
  wrap?: (entry: ReactElement<HTMLAttributes<Element>>, item: SegmentItem<T>) => ReactNode;
  /** places the row (margins, alignment); segmented.css is unlayered, so it can't restyle it */
  className?: string;
}

/**
 * Where an arrow key goes from entry `at` among `count`, skipping the `disabled` ones; `rtl` swaps ← and → (in Arabic
 * the row runs right to left, so ← is the next one). Null for a key that does not move.
 */
export function segmentTarget(key: string, at: number, count: number, rtl = false, disabled: (i: number) => boolean = () => false): number | null {
  if (count <= 0) return null;
  let step: 1 | -1;
  let from = at;
  if (rtl && (key === 'ArrowLeft' || key === 'ArrowRight')) key = key === 'ArrowLeft' ? 'ArrowRight' : 'ArrowLeft';
  switch (key) {
    case 'ArrowRight': case 'ArrowDown': step = 1; break;
    case 'ArrowLeft': case 'ArrowUp': step = -1; break;
    case 'Home': step = 1; from = -1; break;
    case 'End': step = -1; from = count; break;
    default: return null;
  }
  for (let n = 1; n <= count; n++) {
    const i = (((from + step * n) % count) + count) % count;
    if (!disabled(i)) return i;
  }
  return null;
}

/**
 * A row wider than its room scrolls sideways: which physical sides hide more of it (`left`, `right`), from its scroll
 * position. Both false when it fits.
 */
export function hiddenSides(scrollLeft: number, scrollWidth: number, clientWidth: number, rtl: boolean): { left: boolean; right: boolean } {
  const over = scrollWidth - clientWidth;
  if (over <= 1) return { left: false, right: false };
  // right to left, the row starts scrolled to its right end and scrollLeft runs from 0 down to -over
  const fromLeft = rtl ? over + scrollLeft : scrollLeft;
  return { left: fromLeft > 1, right: fromLeft < over - 1 };
}

/**
 * How far to scroll a row whose box is `row` so the entry `entry` (both from getBoundingClientRect) shows whole, with
 * `margin` beside it: negative to the left, positive to the right, 0 when it already shows.
 */
export function scrollToShow(row: { left: number; right: number }, entry: { left: number; right: number }, margin = 16): number {
  if (entry.left < row.left) return entry.left - row.left - margin;
  if (entry.right > row.right) return entry.right - row.right + margin;
  return 0;
}

const useIsoLayoutEffect = typeof window === 'undefined' ? useEffect : useLayoutEffect;

/** Whether the row reads right to left: its own direction (a screen can set it), else the page's. */
function isRtl(el: HTMLElement | null): boolean {
  if (!el) return typeof document !== 'undefined' && document.documentElement.dir === 'rtl';
  return getComputedStyle(el).direction === 'rtl';
}

export function Segmented<T extends string>({
  items, value, onChange, label, kind = 'choice', size = 'md', fill, iconOnly, controls, wrap, className,
}: SegmentedProps<T>) {
  const row = useRef<HTMLDivElement>(null);
  const tabs = kind === 'tabs';
  const chosen = items.findIndex((it) => it.id === value);
  // a row wider than its room scrolls (segmented.css): the sides hiding more fade out, and the chosen entry stays in view
  const [hidden, setHidden] = useState({ left: false, right: false });
  const words = items.map((it) => it.label).join('\u0000');
  useIsoLayoutEffect(() => {
    const el = row.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const measure = () => {
      const next = hiddenSides(el.scrollLeft, el.scrollWidth, el.clientWidth, isRtl(el));
      setHidden((h) => (h.left === next.left && h.right === next.right ? h : next));
    };
    measure();
    const seen = new ResizeObserver(measure);
    seen.observe(el);
    el.addEventListener('scroll', measure, { passive: true });
    return () => { seen.disconnect(); el.removeEventListener('scroll', measure); };
  }, [words]);
  useIsoLayoutEffect(() => {
    const el = row.current;
    const entry = el?.querySelectorAll<HTMLElement>('.lb-seg-item')[chosen];
    if (!el || !entry || el.scrollWidth <= el.clientWidth + 1) return;
    const by = scrollToShow(el.getBoundingClientRect(), entry.getBoundingClientRect());
    if (by) el.scrollLeft += by;
  }, [chosen, words]);
  // the one entry in the Tab order: the chosen one, or the first that can be picked when none is chosen
  const focusable = chosen >= 0 && !items[chosen]?.disabled ? chosen : items.findIndex((it) => !it.disabled);

  const onKey = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.altKey || e.ctrlKey || e.metaKey) return;
    const buttons = row.current ? Array.from(row.current.querySelectorAll<HTMLButtonElement>('.lb-seg-item')) : [];
    const at = Math.max(0, buttons.findIndex((b) => b === document.activeElement));
    const next = segmentTarget(e.key, at, items.length, isRtl(row.current), (i) => !!items[i]?.disabled);
    if (next === null) return;
    const target = items[next];
    if (!target) return;
    e.preventDefault();
    if (target.id !== value) onChange(target.id);
    buttons[next]?.focus();
  };

  return (
    <div
      ref={row}
      role={tabs ? 'tablist' : 'radiogroup'}
      aria-label={label}
      aria-orientation={tabs ? 'horizontal' : undefined}
      className={className ? `lb-seg ${className}` : 'lb-seg'}
      data-size={size}
      data-fill={fill || undefined}
      data-more-left={hidden.left || undefined}
      data-more-right={hidden.right || undefined}
      onKeyDown={onKey}
    >
      {items.map((it, i) => {
        const on = i === chosen;
        const bare = !!(iconOnly || it.iconOnly) && !!it.icon;
        const entry = (
          <button
            key={it.id}
            type="button"
            role={tabs ? 'tab' : 'radio'}
            aria-selected={tabs ? on : undefined}
            aria-checked={tabs ? undefined : on}
            aria-controls={tabs && on ? controls : undefined}
            aria-label={bare ? it.label : undefined}
            title={it.hint ?? (bare ? it.label : undefined)}
            tabIndex={i === focusable ? 0 : -1}
            disabled={it.disabled}
            data-on={on || undefined}
            data-id={it.id}
            data-bare={bare || undefined}
            className="lb-seg-item"
            onClick={() => { if (!on) onChange(it.id); }}
          >
            {it.icon ? <span className="lb-seg-icon" aria-hidden>{it.icon}</span> : null}
            {/* the words, with a hidden semibold copy holding their width, so choosing one never shifts the row */}
            {bare ? null : <span className="lb-seg-text" data-text={it.label}>{it.label}</span>}
            {it.extra ? <span className="lb-seg-extra">{it.extra}</span> : null}
            {it.badge ? <span className="lb-seg-badge">{it.badge}</span> : null}
          </button>
        );
        return wrap ? <span key={it.id} className="lb-seg-wrap">{wrap(entry, it)}</span> : entry;
      })}
    </div>
  );
}
