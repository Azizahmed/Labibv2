// The side panel's tab switcher, shared (2026-11-18): the panel's own rows (Threads / Computer / Browser / Advanced and
// the row under it) and the look pickers' Shapes / Generate / Image (New bot, the side panel's avatar).
// LABIB: wave 4 (the owner's screenshot, 2026-12-08): the app's one bar (@labib/ui Segmented), the open tab a filled block.
import { Tabs, type TabItem } from './Tabs';

/**
 * The panel's tabs, centred under the bot's name in a shaded rounded bar, the open one a filled block. A row wider than
 * the panel scrolls sideways inside its bar. `small`: Advanced's own row under the top one, quieter still.
 */
export function PanelTabs<T extends string>({ items, value, onChange, label, small }: {
  items: TabItem<T>[]; value: T; onChange: (t: T) => void;
  /** what a screen reader calls the row */
  label: string;
  small?: boolean;
}) {
  return <Tabs items={items} value={value} onChange={onChange} label={label} size={small ? 'sm' : 'md'} />;
}
