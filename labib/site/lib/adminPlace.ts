/**
 * Where the operators' panel is, written after `#` in its address (`#ticket/ops_1`, `#customers/acc_1`,
 * `#customers?show=late`), so a refresh, the back button and the other language come to the same place. It holds a
 * section's name, a record's own id and a list's chip, and never anything a person typed: a search for an email stays out
 * of the browser's history.
 */

/** the panel's sections, in the groups they are listed in: a kind of record (lib/opsWords.ts) or a part of its own */
export const GROUPS = [
  ['main', ['overview', 'customers', 'teams']],
  ['support', ['ticket', 'profile', 'reply', 'article']],
  ['sales', ['lead', 'contract', 'code']],
  ['finance', ['payments', 'invoice', 'dispute', 'cost', 'reports']],
  ['tech', ['servers', 'incident', 'models']],
  ['legal', ['privacy', 'authority', 'breach', 'policy']],
  ['team', ['notice', 'staff', 'audit']],
] as const;
export type Tab = (typeof GROUPS)[number][1][number];
const TABS: readonly Tab[] = GROUPS.flatMap(([, tabs]): readonly Tab[] => tabs);

/** the chips over the customers, as the server takes them (`GET /v1/admin/customers?show=`) */
export const CUSTOMER_SHOWS = ['all', 'paying', 'free', 'trial', 'late', 'cancelling', 'none', 'suspended'] as const;
export type CustomerShow = (typeof CUSTOMER_SHOWS)[number];

export interface Place {
  tab: Tab;
  /** the customer, team, record or payment open in the section */
  id?: string;
  /** the customers' chip; absent: all of them */
  show?: CustomerShow;
  /** the open payment is being marked as done by hand, not given back */
  settle?: boolean;
}

/** what the server's ids are made of: an email or a name never passes, so neither is read from an address nor written to one */
const ID = /^[\w-]{1,80}$/;

/** what an address says; a word the panel doesn't know gives the first page */
export function readPlace(hash: string): Place {
  const [path = '', query = ''] = hash.replace(/^#/, '').split('?');
  const [word, id, ...rest] = path.split('/');
  const tab = TABS.find((t) => t === word);
  if (!tab || rest.length || (id !== undefined && !ID.test(id))) return { tab: 'overview' };
  const q = new URLSearchParams(query);
  const show = tab === 'customers' ? CUSTOMER_SHOWS.find((s) => s !== 'all' && s === q.get('show')) : undefined;
  return { tab, ...(id ? { id } : {}), ...(show ? { show } : {}), ...(tab === 'payments' && id && q.get('do') === 'settle' ? { settle: true } : {}) };
}

/** what goes after the page's own address; the first page adds nothing */
export function writePlace(p: Place): string {
  if (p.tab === 'overview') return '';
  const id = p.id && ID.test(p.id) ? `/${p.id}` : '';
  const query = p.show && p.show !== 'all' ? `?show=${p.show}` : p.settle && id ? '?do=settle' : '';
  return `#${p.tab}${id}${query}`;
}
