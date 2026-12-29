// LABIB: the search and the order in the head of a list Pages and the Dashboard both have (feedback 2026-12-29 #5)
import { Search } from '../../components/ui/icons';
import { Icon, cn } from '../../components/ui';
import { t } from '../../lib/i18n';

export type ListOrder = 'newest' | 'oldest' | 'name';
const ORDERS: readonly ListOrder[] = ['newest', 'oldest', 'name'];

export function ListControls({ query, onQuery, searchLabel, order, onOrder }: {
  query: string; onQuery: (q: string) => void; searchLabel: string; order: ListOrder; onOrder: (o: ListOrder) => void;
}) {
  return (
    <div className="flex items-center gap-2">
      <label className="flex h-7 items-center gap-1.5 rounded-[8px] bg-[var(--page-chip)] px-2 text-[var(--page-muted)]" data-page-drop="">
        <Icon icon={Search} size={13} />
        <input
          type="search" dir="auto" value={query} onChange={(e) => onQuery(e.target.value)} placeholder={searchLabel} aria-label={searchLabel}
          className="w-36 bg-transparent text-ui text-[var(--page-fg)] outline-none placeholder:text-[var(--page-placeholder)]"
        />
      </label>
      <div role="radiogroup" aria-label={t('labib.pages.sort')} className="flex items-center gap-0.5 rounded-[9px] bg-[var(--page-chip)] p-0.5">
        {ORDERS.map((o) => (
          <button
            key={o} type="button" role="radio" aria-checked={order === o} onClick={() => onOrder(o)}
            className={cn('h-6 rounded-[7px] px-2 text-note outline-none focus-visible:shadow-[0_0_0_2px_var(--ab-ring)]', order === o ? 'bg-[var(--page-card)] text-[var(--page-fg)] shadow-[0_0_0_1px_var(--page-card-ring)]' : 'text-[var(--page-muted)] hover:text-[var(--page-fg)]')}
          >
            {t(`labib.pages.sort.${o}`)}
          </button>
        ))}
      </div>
    </div>
  );
}
