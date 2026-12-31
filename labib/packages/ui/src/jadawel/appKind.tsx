/** What an app is about, read from its name or its table's in either language: only for its picture and colour. */
import { forwardRef, type ReactNode, type SVGProps } from 'react';

export type AppKind = 'invoices' | 'customers' | 'bookings' | 'stock' | 'money' | 'orders' | 'tasks' | 'projects' | 'people' | 'other';

const KINDS: [AppKind, RegExp][] = [
  ['invoices', /فاتور|فواتير|invoice|billing/i],
  ['bookings', /حجز|حجوز|موعد|مواعيد|تقويم|booking|appointment|reservation|calendar|schedule/i],
  ['stock', /مخزون|مخزن|صنف|أصناف|اصناف|منتج|stock|inventory|warehouse|product/i],
  ['orders', /طلب|مبيعات|متجر|order|sales|shop|store/i],
  ['money', /مصروف|مصاريف|ميزاني|راتب|رواتب|دفع|expense|budget|payment|payroll|spend/i],
  ['tasks', /مهام|مهمة|متابعة يومية|task|to-?do|checklist/i],
  ['projects', /مشروع|مشاريع|project/i],
  ['people', /موظف|فريق|حضور|طلاب|طالب|employee|staff|team|student|attendance/i],
  ['customers', /عميل|عملاء|زبائن|زبون|customer|client|crm|contact|lead/i],
];

export function appKind(name: string, table = ''): AppKind {
  for (const words of [name, table]) {
    // the word that comes first says it: "customers of the shop" is about customers
    const [first] = KINDS.map(([kind, re]) => [kind, words.search(re)] as const).filter(([, at]) => at >= 0).sort((a, b) => a[1] - b[1]);
    if (first) return first[0];
  }
  return 'other';
}

const PATHS: Record<AppKind, ReactNode> = {
  invoices: <><path d="M6 3h12v18l-3-2-3 2-3-2-3 2z" /><path d="M9.5 8.5h5M9.5 12.5h5" /></>,
  customers: <><circle cx="9" cy="8" r="3.5" /><path d="M2.8 20a6.2 6.2 0 0 1 12.4 0M16 4.8a3.5 3.5 0 0 1 0 6.4M18 14.6a6.2 6.2 0 0 1 3.2 5.4" /></>,
  bookings: <><rect x="3.5" y="5" width="17" height="15.5" rx="3" /><path d="M3.5 10h17M8 2.8V6M16 2.8V6M9 15l2.2 2.2L15.2 13" /></>,
  stock: <><path d="M12 2.8 20.5 7v10L12 21.2 3.5 17V7z" /><path d="M3.8 7.2 12 11.4l8.2-4.2M12 11.4v9.6" /></>,
  orders: <><path d="M5.5 8h13l1 12.5h-15z" /><path d="M8.5 10.5V7a3.5 3.5 0 0 1 7 0v3.5" /></>,
  money: <><rect x="3" y="6" width="18" height="13.5" rx="3" /><path d="M3 10.5h18M15.5 15.2h2" /></>,
  tasks: <><path d="m3.5 7 1.8 1.8L8.6 5.4M3.5 16l1.8 1.8 3.3-3.4M12.5 7.2h8M12.5 16.2h8" /></>,
  projects: <><rect x="3" y="7.5" width="18" height="12.5" rx="3" /><path d="M8.5 7.5V6A2.5 2.5 0 0 1 11 3.5h2A2.5 2.5 0 0 1 15.5 6v1.5M3 13h18" /></>,
  people: <><circle cx="12" cy="8" r="4" /><path d="M4.5 20.5a7.5 7.5 0 0 1 15 0" /></>,
  other: <><rect x="3.5" y="4" width="17" height="16" rx="3" /><path d="M3.5 9.5h17M9.5 9.5V20" /></>,
};

/** each kind's own hue, so an app is found by its colour too */
const HUE: Record<AppKind, number> = { invoices: 255, customers: 300, bookings: 190, stock: 75, orders: 45, money: 155, tasks: 145, projects: 275, people: 340, other: 250 };

type IconProps = Omit<SVGProps<SVGSVGElement>, 'ref'> & { size?: number | string; absoluteStrokeWidth?: boolean };
const make = (kind: AppKind) => forwardRef<SVGSVGElement, IconProps>(function AppKindIcon({ size = 22, strokeWidth = 1.7, absoluteStrokeWidth: _, ...rest }, ref) {
  return <svg ref={ref} width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={strokeWidth} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" {...rest}>{PATHS[kind]}</svg>;
});
export const APP_ICONS = Object.fromEntries((Object.keys(PATHS) as AppKind[]).map((k) => [k, make(k)])) as Record<AppKind, ReturnType<typeof make>>;

/** An app's picture on its own colour. */
export function AppTile({ kind }: { kind: AppKind }) {
  const Icon = APP_ICONS[kind];
  return <span className="lb-app-tile" style={{ ['--hue' as string]: HUE[kind] }} aria-hidden="true"><Icon /></span>;
}
