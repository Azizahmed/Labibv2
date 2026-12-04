/**
 * A Settings section's tab row (role="tablist"): one tab per page, the open one selected. Only the open tab is in the
 * Tab order; the arrows move along the row and open the tab they reach (right to left in Arabic), Home and End the
 * first and the last (`settingsTabKey`).
 */
import { getLocale, isRtl, t } from '@appubot/chat-core';
import { useRef, type KeyboardEvent, type ReactNode } from 'react';
import { settingsTabKey } from './model';
import './settingsGroups.css';

export interface SettingsTab {
  id: string;
  label: string;
  /** a longer line for the pointer (the page's description) */
  title?: string;
  /** drawn after the label (Permissions' dot while the system still has to allow something) */
  after?: ReactNode;
}

/** the id of a tab's button and of its panel, for `aria-controls` / `aria-labelledby` */
export const settingsTabId = (id: string): string => `settings-tab-${id}`;
export const SETTINGS_TAB_PANEL = 'settings-tab-panel';

export function SettingsTabs({ section, tabs, value, onChange }: {
  /** the section's name (the row's accessible name) */
  section: string;
  tabs: readonly SettingsTab[];
  value: string;
  onChange: (id: string) => void;
}) {
  const row = useRef<HTMLDivElement>(null);
  const onKey = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
    const at = Math.max(0, tabs.findIndex((x) => x.id === value));
    // the way the row reads where it is drawn; the interface's language before it is (a test's render)
    const rtl = row.current ? getComputedStyle(row.current).direction === 'rtl' : isRtl(getLocale());
    const to = settingsTabKey(e.key, at, tabs.length, rtl);
    if (to === null) return;
    e.preventDefault();
    const tab = tabs[to]!;
    if (tab.id !== value) onChange(tab.id);
    row.current?.querySelector<HTMLElement>(`#${CSS.escape(settingsTabId(tab.id))}`)?.focus();
  };
  return (
    <div ref={row} role="tablist" aria-label={t('labib.settings.tabs', { section })} className="lb-settings-tabs no-drag" onKeyDown={onKey}>
      {tabs.map((x) => {
        const on = x.id === value;
        return (
          <button
            key={x.id}
            id={settingsTabId(x.id)}
            type="button"
            role="tab"
            aria-selected={on}
            aria-controls={on ? SETTINGS_TAB_PANEL : undefined}
            tabIndex={on || (!tabs.some((y) => y.id === value) && x === tabs[0]) ? 0 : -1}
            title={x.title}
            className="lb-settings-tab"
            onClick={() => { if (!on) onChange(x.id); }}
          >
            {x.label}{x.after}
          </button>
        );
      })}
    </div>
  );
}
