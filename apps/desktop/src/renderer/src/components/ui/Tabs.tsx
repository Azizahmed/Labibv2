// LABIB: wave 4 (the owner's screenshots, 2026-12-08): every row of tabs and every segmented switch is the one
// `Segmented` of @labib/ui (a shaded rounded bar, the chosen entry a filled block); this file only adapts the app's
// icon set to it.
import { Segmented, type SegmentItem } from '@labib/ui/segmented';
import type { LucideIcon } from './icons';
import { Icon } from './Icon';

export interface TabItem<T extends string> { id: T; label: string; icon?: LucideIcon; badge?: number; hint?: string; disabled?: boolean }

/** The app's items with their icon drawn at the bar's size, ready for `Segmented`. */
export function segmentItems<T extends string>(items: readonly TabItem<T>[], size = 15): SegmentItem<T>[] {
  return items.map(({ icon, ...it }) => ({ ...it, icon: icon ? <Icon icon={icon} size={size} /> : undefined }));
}

/** A row of tabs (a tablist): it switches what shows below it. */
export function Tabs<T extends string>({ items, value, onChange, label, className, size = 'md', iconOnly, fill, controls }: {
  items: readonly TabItem<T>[]; value: T; onChange: (v: T) => void;
  /** what a screen reader calls the row */
  label: string;
  className?: string; size?: 'sm' | 'md' | 'lg';
  /** render icons only (labels stay as title / aria-label) */
  iconOnly?: boolean;
  fill?: boolean;
  controls?: string;
}) {
  return (
    <Segmented kind="tabs" label={label} items={segmentItems(items, size === 'sm' ? 13 : 15)} value={value} onChange={onChange}
      className={className} size={size} iconOnly={iconOnly} fill={fill} controls={controls} />
  );
}
