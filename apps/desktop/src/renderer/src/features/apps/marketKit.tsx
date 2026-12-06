/**
 * LABIB: the Marketplace's shared pieces (AppsView.tsx is its frame and its Apps; MarketAgents.tsx and MarketSkills.tsx
 * its Agents and Skills): a section's head, the search, a shelf with its count and See all, a row, the + Add pill and
 * the All / Verified / Public filter. The words are Labib's (`labib.market.*`, labib/packages/ui/src/market/strings.ts).
 */
import type { ReactNode } from 'react';
import { ChevronLeft, ChevronRight, Plus, Search, ShieldCheck, X, type LucideIcon } from '../../components/ui/icons';
import { Icon, Spinner, Tooltip, cn } from '../../components/ui';
import { SEGMENT, SEGMENT_SIZE, SEGMENT_TRACK, SegmentChip } from '../../components/ui/Tabs';
import { useT } from '../../lib/i18n';
import type { MarketFilter } from '@labib/ui/market';

/** one column, two from 560px of the pane */
export const COLUMNS = 'grid grid-cols-1 gap-x-8 @min-[560px]:grid-cols-2';
/** the pane scrolls as one under a top that stays put */
export const SCROLLER = 'min-h-0 flex-1 overflow-y-auto [scrollbar-gutter:stable]';
export const TOP = 'sticky top-0 z-10 bg-[var(--ab-content)] px-7';
export const LIST = '@container flex flex-col px-7 pb-8';
const FOCUS = 'focus-visible:outline-none focus-visible:shadow-[inset_0_0_0_1.5px_color-mix(in_srgb,var(--ab-fg)_35%,transparent)]';

/** A pane's title and what it holds, with a control at the far end (the filter, the connected apps). */
export function PaneHead({ title, subtitle, action }: { title: string; subtitle: string; action?: ReactNode }) {
  return (
    <div className="flex items-start gap-4 pt-5">
      <div className="min-w-0 flex-1">
        <h3 className="text-[22px] leading-tight font-semibold tracking-ui text-fg">{title}</h3>
        <p className="mt-1 text-copy leading-snug text-muted">{subtitle}</p>
      </div>
      {action}
    </div>
  );
}

/** The search field; Escape clears a query first (the next one closes the dialog). */
export function MarketSearch({ value, onChange, placeholder, inputRef, busy }: {
  value: string; onChange: (v: string) => void; placeholder: string; inputRef?: React.Ref<HTMLInputElement>; busy?: boolean;
}) {
  const t = useT();
  return (
    <label className="ab-pill squircle no-drag flex h-9 min-w-0 flex-1 items-center gap-2 rounded-control bg-surface-2 px-3 transition-[box-shadow,background-color] duration-150 ease-rare hover:bg-surface-3 focus-within:shadow-[0_0_0_2px_var(--ab-ring)]">
      {busy ? <Spinner size={14} className="shrink-0 text-muted" /> : <Icon icon={Search} size={14} className="shrink-0 text-muted" />}
      <input
        ref={inputRef}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={(e) => { if (e.key === 'Escape' && value) { e.preventDefault(); e.stopPropagation(); onChange(''); } }}
        placeholder={placeholder}
        aria-label={placeholder}
        spellCheck={false}
        dir="auto"
        className="min-w-0 flex-1 bg-transparent text-copy text-fg outline-none placeholder:text-muted"
      />
      {value ? (
        <Tooltip label={t('labib.market.clear')}>
          <button type="button" aria-label={t('labib.market.clear')} className="ab-pill flex size-5 items-center justify-center rounded-md text-muted hover:bg-surface-2 hover:text-fg" onClick={() => onChange('')}>
            <Icon icon={X} size={12} />
          </button>
        </Tooltip>
      ) : null}
    </label>
  );
}

/** "See all ›" (the arrow points onward in either direction of reading). */
export function SeeAll({ onClick }: { onClick: () => void }) {
  const t = useT();
  return (
    <button type="button" onClick={onClick} className={cn('no-drag -me-1 inline-flex h-7 shrink-0 items-center gap-0.5 rounded-control-sm ps-2 pe-1 text-copy text-muted hover:bg-surface-2 hover:text-fg', FOCUS)}>
      {t('labib.market.seeAll')}<Icon icon={ChevronRight} size={14} className="rtl:-scale-x-100" />
    </button>
  );
}

/** The way back from one shelf or one view to the whole pane. */
export function BackLink({ label, onClick, buttonRef }: { label: string; onClick: () => void; buttonRef?: React.Ref<HTMLButtonElement> }) {
  return (
    <button ref={buttonRef} type="button" onClick={onClick} className={cn('no-drag ab-pill squircle -ms-1 inline-flex h-7 items-center gap-1 rounded-control-sm ps-1 pe-2.5 text-copy text-muted hover:bg-surface-2 hover:text-fg', FOCUS)}>
      <Icon icon={ChevronLeft} size={15} className="rtl:-scale-x-100" />{label}
    </button>
  );
}

/** A shelf: a line above it, its name and how many, See all at the far end. */
export function Shelf({ title, count, action, hint, children, sectionRef }: {
  title: ReactNode; count?: number; action?: ReactNode; hint?: ReactNode; children: ReactNode; sectionRef?: React.Ref<HTMLElement>;
}) {
  return (
    <section ref={sectionRef} className="border-t border-[var(--ab-hairline)] pt-5 pb-4 first:border-t-0">
      <div className="mb-2 flex min-h-7 items-center justify-between gap-3">
        <div className="min-w-0">
          <h4 className="flex min-w-0 items-baseline gap-2 text-lead font-semibold text-fg">
            <span className="truncate">{title}</span>
            {count !== undefined ? <span className="shrink-0 text-copy font-normal text-muted tabular-nums">{count}</span> : null}
          </h4>
          {hint ? <p className="mt-0.5 text-ui leading-snug text-muted">{hint}</p> : null}
        </div>
        {action}
      </div>
      {children}
    </section>
  );
}

/**
 * A row: its picture, its name (and who made it), one line about it, and its action at the far end. With `onOpen` the
 * whole row is pressable (it opens the row's brief), and its action still answers on its own.
 */
export function MarketRow({ picture, title, badge, by, line, action, lang, onOpen, openLabel }: {
  /** LABIB: `badge`, beside the title: Labib's own agent's mark (item 49) */
  picture: ReactNode; title: string; badge?: ReactNode; by?: string; line: string; action?: ReactNode; lang?: string;
  onOpen?: () => void; openLabel?: string;
}) {
  return (
    <div className={cn('relative flex min-w-0 items-center gap-3 py-2', onOpen && '-mx-2 rounded-control px-2 hover:bg-[color-mix(in_srgb,var(--ab-fg)_4%,transparent)]')} lang={lang}>
      {/* the row's own button lies under its text and over nothing else: the action, positioned after it, stays on top */}
      {onOpen ? <button type="button" aria-haspopup="dialog" aria-label={openLabel ?? title} title={line} onClick={onOpen} className={cn('no-drag absolute inset-0 rounded-control', FOCUS)} /> : null}
      {picture}
      <div className="min-w-0 flex-1">
        <div className="flex min-w-0 items-baseline gap-1.5">
          <span className="truncate text-copy leading-5 font-medium text-fg [text-align:match-parent]" dir="auto">{title}</span>
          {badge /* LABIB: Labib's own agent's mark (item 49) */}
          {by ? <span className="shrink-0 text-ui text-muted">{by}</span> : null}
        </div>
        <div className="truncate text-copy leading-[18px] text-muted [text-align:match-parent]" title={line} dir="auto">{line}</div>
      </div>
      {action ? <span className="relative inline-flex shrink-0">{action}</span> : null}
    </div>
  );
}

export const PILL =
  'ab-press ab-pill squircle no-drag inline-flex h-8 shrink-0 items-center justify-center gap-1.5 rounded-[9px] bg-surface-2 px-3 text-ui font-semibold tracking-ui text-fg ' +
  'hover:bg-surface-3 disabled:opacity-60 disabled:hover:bg-surface-2 focus-visible:outline-none focus-visible:shadow-[0_0_0_2px_var(--ab-bg),0_0_0_4px_var(--ab-ring)]';

/** "+ Add" (or another word and icon): the shelves' one button. */
export function AddPill({ label, onClick, icon = Plus, busy, disabled, title }: {
  label: string; onClick: () => void; icon?: LucideIcon | null; busy?: boolean; disabled?: boolean; title?: string;
}) {
  const pill = (
    <button type="button" className={PILL} onClick={onClick} disabled={disabled || busy} aria-label={title ? `${label}: ${title}` : undefined}>
      {busy ? <Spinner size={13} /> : icon ? <Icon icon={icon} size={14} /> : null}{label}
    </button>
  );
  return title ? <Tooltip label={title}>{pill}</Tooltip> : pill;
}

/** All / Verified / Public. */
export function FilterTabs({ value, onChange }: { value: MarketFilter; onChange: (v: MarketFilter) => void }) {
  const t = useT();
  const items: { id: MarketFilter; label: string; icon?: LucideIcon; hint?: string }[] = [
    { id: 'all', label: t('labib.market.filter.all') },
    { id: 'verified', label: t('labib.market.filter.verified'), icon: ShieldCheck, hint: t('labib.market.filter.verifiedHint') },
    { id: 'public', label: t('labib.market.filter.public') },
  ];
  return (
    <div role="radiogroup" aria-label={t('labib.market.filter')} className={cn(SEGMENT_TRACK, 'shrink-0')}>
      {items.map((it) => {
        const on = it.id === value;
        const chip = (
          <button
            key={it.id} type="button" role="radio" aria-checked={on} onClick={() => onChange(it.id)}
            className={cn(SEGMENT, SEGMENT_SIZE.md, on ? 'text-fg' : 'text-muted hover:text-fg')}
          >
            {on ? <SegmentChip /> : null}
            <span className="relative inline-flex items-center gap-1">{it.icon ? <Icon icon={it.icon} size={13} /> : null}{it.label}</span>
          </button>
        );
        return it.hint ? <Tooltip key={it.id} label={it.hint}>{chip}</Tooltip> : chip;
      })}
    </div>
  );
}

/** A line said where a shelf would be (nothing matches, nothing published). */
export function Quiet({ children }: { children: ReactNode }) {
  return <p className="py-12 text-center text-copy leading-relaxed text-muted">{children}</p>;
}
