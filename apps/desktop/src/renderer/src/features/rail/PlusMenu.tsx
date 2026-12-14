// LABIB: the + beside the workspace switcher at the chats panel's top (the owner's mock, 2026-12-04): a square button as
// tall as "Personal" whose menu holds what left the rail's top group: Search (the palette, ⌘K / Ctrl+K), New agent (the
// new-agent wizard) and Hire a team (the gallery). Each does what its rail button did. The menu opens under the +, on
// its end side, so it opens toward the panel's inside: to the left in English, to the right in Arabic. It is the app's
// own menu: ↑↓, Home and End move through it, Esc and a click outside close it, and the focus goes back to the +.
import { getLocale, isRtl, t } from '@appubot/chat-core';
import { openHire } from '@labib/ui/hire';
import { Icon, Menu, Tooltip, type MenuItem } from '../../components/ui';
import { FolderPlus, Plus, Search, Users } from '../../components/ui/icons';
import { shortcut } from '../../lib/platform';
import { ui, useStore } from '../../lib/store';
import { hireBridge } from '../../components/layout/Sidebar';
import { newFolder } from '../folders/folders';

/** what each row does: the rail's own calls, except New agent, which opens the new-agent page (2026-12-04) */
export const plusActions = {
  search: (): void => ui.openModal({ kind: 'quick' }),
  // the new-agent page's two ways in: from scratch (the builder's interview) or the library of ready agents
  newAgent: (): void => openHire(hireBridge(), 'agent'),
  hire: (): void => openHire(hireBridge()),
  newFolder: (): void => ui.openModal({ kind: 'folder', onSave: (name) => newFolder(name) }),
};

/** the menu's rows, top to bottom: Search with its shortcut (read left to right in Arabic too), New agent, Hire a team */
export function plusMenuItems(opts?: { folders?: boolean }): MenuItem[] {
  return [
    { label: t('common.search'), icon: Search, hint: <span dir="ltr" className="text-note text-muted">{shortcut('K')}</span>, onSelect: () => plusActions.search() },
    { label: t('labib.rail.newAgent'), icon: Plus, onSelect: () => plusActions.newAgent() },
    { label: t('labib.hire.open'), icon: Users, onSelect: () => plusActions.hire() },
    ...(opts?.folders ? [{ label: t('sidebar.newFolder'), icon: FolderPlus, onSelect: () => plusActions.newFolder() }] : []),
  ];
}

/** the menu's side: under the +, its end edge on the +'s end edge (the app's menu says `end` for the right) */
export const plusMenuAlign = (rtl: boolean): 'start' | 'end' => (rtl ? 'start' : 'end');

export function PlusMenu() {
  const label = t('labib.rail.plus');
  const folders = useStore((s) => !!s.system?.rosterFolders);
  return (
    <Menu
      align={plusMenuAlign(isRtl(getLocale()))}
      items={plusMenuItems({ folders })}
      anchorClassName="lb-rail-plus-anchor"
      className="lb-rail-menu min-w-[200px]"
      trigger={(props) => (
        <Tooltip label={label}>
          <button type="button" {...props} aria-label={label} className="lb-rail-plus ab-press no-drag">
            <Icon icon={Plus} size={18} />
          </button>
        </Tooltip>
      )}
    />
  );
}
