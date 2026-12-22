import type { ReactNode } from 'react';
import { Check, ChevronsUpDown, Cloud, Laptop, Plus } from '../../components/ui/icons';
import { Icon, Menu, Spinner, Tooltip, cn, type MenuItem } from '../../components/ui';
import { useMacName } from '../../lib/macName';
import { ui, useStore } from '../../lib/store';
import { DOT_CLASS, computerDot, computerDotWords } from './computerDot'; // LABIB: the rail's status dot (wave 2 item 8)
import { ACCOUNT_COMPUTERS_TITLE, BILLING_PLANS_TITLE, settingAnchorId } from '../settings/nav';
import { paywallStart, useCloud } from './cloudAccount';
import { switchComputer, useCloudLink } from './cloudClient';
import { listsThisComputer, teamTint } from '@appubot/chat-core';
import { useT } from '../../lib/i18n'; // LABIB: the menu's own words in the interface's language (release check 6cb8435, Found B)
import { iso } from '@labib/ui/appWords';
import { useHeldFor } from '../../lib/connectionQuiet';
import { useCloudOnly } from './cloudOnly';
import { runsWords, useSameAsHere, useSync } from './oneLabib'; // LABIB: one Labib on the person's computers
import { useHomeInCloud } from './home'; // LABIB: the home (docs/HOME-DESIGN.md)
import { cloudPhase, cloudTargets, hasPersonalPlan, ownComputerName, targetName, type CloudTarget } from './cloudView';
import { IS_WEB } from '../../lib/platform'; // LABIB

/** the "Add a cloud computer" row's icon: a plus in a tile's outline */
function AddComputerIcon() {
  return (
    <span className="flex size-4 shrink-0 items-center justify-center rounded-[4px] text-muted shadow-[inset_0_0_0_1.25px_currentColor]">
      <Icon icon={Plus} size={10} strokeWidth={2.5} />
    </span>
  );
}

/**
 * A cloud computer in the switcher, drawn like This Mac's laptop: a cloud, a team's in its colour (`teamTint`, kept
 * subtle: the icon alone), amber on hold or suspended.
 */
function CloudMark({ team, size, warn }: { team?: string; size: number; warn?: boolean }) {
  return (
    <span className={cn('flex shrink-0', warn ? 'text-warning' : !team && 'text-fg-2')} style={!warn && team ? { color: teamTint(team) } : undefined}>
      <Icon icon={Cloud} size={size} />
    </span>
  );
}

/**
 * The sidebar's computer picker (plan §4.3), a round button at its foot beside Connect apps (2026-11-27), always
 * there: the icon alone of the computer on screen (this Mac's laptop, a cloud for the person's own cloud computer, a
 * team's in its colour; a spinner while switching), no name (the owner's call, 2026-11-17; the name is its label and in
 * the menu). Its menu: this Mac by its own name (`useMacName`; left out while "Only in the cloud" holds: chat-core
 * `listsThisComputer`), the person's own cloud computer (once they have a plan of their own; greyed while it's being
 * set up), each team's shared computer (§6.11, its cloud in the team's colour), else "Add a cloud computer" (no plan
 * of their own: Billing's plan cards, Personal), a check on the one on screen (no state beside it: only on hold or
 * suspended turns its cloud amber). No "Settings…" (the owner's call, 2026-11-24).
 * LABIB: once the person's own cloud computer has the same agents as this one (oneLabib.ts) it isn't listed, except while it
 * is on screen; where the agents run now is said in the button's hover label and at the menu's end.
 * LABIB: with the home in the cloud it is the other way round: their own cloud computer is listed and this one isn't,
 * except while it is on screen (the daily copy). Teams' computers stay.
 */
export function ComputerMenu({ inSettings = false }: {
  /**
   * Settings' own switcher (the head of its per-computer half): a full-width row with the whole name, the same
   * computers to pick from. Nothing where there is only this computer.
   */
  inSettings?: boolean;
} = {}) {
  const view = useCloud((s) => s.view);
  const supported = useCloud((s) => s.supported);
  const computer = useCloudLink((s) => s.computer);
  const team = useCloudLink((s) => s.team);
  const switching = useCloudLink((s) => s.switching);
  const onCloud = computer === 'cloud';
  const targets = supported ? cloudTargets(view) : [];
  const ownTarget = targets.find((t) => !t.team);
  const homeCloud = useHomeInCloud(); // LABIB
  const same = useSameAsHere() && !(onCloud && !team) && !homeCloud;
  const own = same ? undefined : ownTarget;
  const runs = runsWords(useSync((s) => s.status));
  const teams = targets.filter((t) => !!t.team);
  // a plan of their own whose computer isn't ready yet (being set up): listed, greyed
  const ownPending = !ownTarget && supported !== false && hasPersonalPlan(view) && cloudPhase(view) === 'provisioning';
  const addOwn = supported !== false && !ownTarget && !ownPending && !hasPersonalPlan(view);
  // a spinner only while switching (pairing); waking or connecting says nothing (lib/connectionQuiet.ts)
  const busy = switching;
  const macName = useMacName();
  const t = useT(); // LABIB: in the interface's language
  const label = onCloud ? targetName(view, team) : macName;
  const shown = targets.find((t) => onCloud && t.team === team);
  // "Only in the cloud" (Settings › Account): this computer leaves the list, unless the cloud computer on screen has
  // been out of reach for a while (or refuses this one), so it is never a dead end
  const cloudOnly = useCloudOnly();
  const conn = useCloudLink((s) => s.conn);
  // LABIB: the window's connection to the computer on screen (this computer's core, or the cloud computer's), for the dot
  const windowConn = useStore((s) => s.conn);
  const late = useHeldFor(onCloud && conn !== 'connected') || (onCloud && (conn === 'unauthorized' || conn === 'incompatible'));
  const listsMac = listsThisComputer({ inEffect: cloudOnly.inEffect, onThis: !onCloud, late, homeCloud }); // LABIB: `homeCloud`

  // LABIB: the tick leads the row, before the computer's mark, so in Arabic it reads first, on the right beside the
  // name (owner, 2026-12-07); a row with no tick keeps its room so the marks stay in one column
  const check = (on: boolean) => <Icon icon={Check} size={14} className={cn('shrink-0 text-fg', on ? '' : 'invisible')} />;
  const lead = (on: boolean, mark: ReactNode) => <>{check(on)}{mark}</>;
  const row = (t: CloudTarget): MenuItem => {
    const on = onCloud && t.team === team;
    return {
      label: t.name,
      leading: lead(on, switching && on ? <Spinner size={14} className="shrink-0 text-muted" /> : <CloudMark team={t.team ? (t.teamName ?? t.name) : undefined} size={16} warn={t.warn} />),
      current: on,
      onSelect: () => void switchComputer('cloud', t.team),
    };
  };
  const addComputer = () => {
    paywallStart.kind = 'personal';
    ui.openSettings('billing', settingAnchorId(BILLING_PLANS_TITLE));
  };
  const items: (MenuItem | 'separator')[] = [
    ...(listsMac && !IS_WEB ? [{ label: macName, leading: lead(!onCloud, <Icon icon={Laptop} size={16} className="shrink-0 text-muted" />), current: !onCloud, onSelect: () => void switchComputer('local') }] : []),
    ...(own ? [row(own)] : []),
    ...(ownPending ? [{ label: ownComputerName(view), leading: lead(false, <Spinner size={14} className="shrink-0 text-muted" />), disabled: true, onSelect: () => {} }] : []),
    ...teams.map(row),
    ...(addOwn ? [{ label: t('labib.app.computer.add'), leading: lead(false, <AddComputerIcon />), onSelect: addComputer }] : []), // LABIB: in the interface's language
  ];
  const mark = busy ? <Spinner size={inSettings ? 15 : 13} className="shrink-0 text-muted" />
    : onCloud ? <CloudMark team={team ? (shown?.teamName ?? label) : undefined} size={16} warn={shown?.warn} />
      : <Icon icon={Laptop} size={16} className="shrink-0 text-fg-2" />;

  if (inSettings) {
    // this computer alone, and no cloud computer to add (or, only in the cloud, one cloud computer): nothing to switch between
    if (items.length < 2) return null;
    return (
      <Menu
        align="start"
        className="min-w-[252px] whitespace-nowrap"
        anchorClassName="flex w-full min-w-0"
        items={items}
        trigger={(p) => (
          <button
            {...p}
            type="button"
            aria-label={/* LABIB: in the interface's language */ t('labib.app.computer.settingsFor', { name: iso(label) })}
            className={cn(
              // Settings' nav row (SettingsView), with a hairline round it: it picks whose settings these are
              'no-drag flex h-8 w-full min-w-0 items-center gap-2 rounded-[10px] pe-2 ps-[9px] text-start outline-none shadow-[inset_0_0_0_1px_var(--st-field-edge)]',
              'hover:bg-[var(--st-hover)] focus-visible:shadow-[0_0_0_2px_var(--ab-ring)]', p['aria-expanded'] && 'bg-[var(--st-selected)] hover:bg-[var(--st-selected)]',
            )}
          >
            {mark}
            <span className="min-w-0 flex-1 truncate text-[15px] text-fg">{label}</span>
            <Icon icon={ChevronsUpDown} size={14} className="shrink-0 text-muted" />
          </button>
        )}
      />
    );
  }

  // the sidebar's: the computer's icon alone in a round button at its foot, beside Connect apps (its name is in the menu).
  // LABIB: the dot on its top end edge is the computer's status (wave 2 item 8: it was a blue dot always there, meant
  // only to make the button read as a switch): green while the computer on screen runs and this window is connected,
  // gray otherwise; its hover label says which in words, and that a click switches computers (computerDot.ts)
  // LABIB: and where the one Labib runs now, which leads to Settings › Account (what runs it is chosen there)
  const runsRow: (MenuItem | 'separator')[] = runs && !team ? ['separator', { label: runs, onSelect: () => ui.openSettings('account', settingAnchorId(ACCOUNT_COMPUTERS_TITLE)) }] : [];
  const dot = computerDot(windowConn);
  const words = computerDotWords(dot);
  return (
    <Menu
      align="end"
      className="min-w-[248px] whitespace-nowrap"
      anchorClassName="flex shrink-0"
      items={[...items, ...runsRow]}
      trigger={(p) => (
        <Tooltip
          side="end"
          always // the status is said only here, so it shows even while tooltips are off (Settings › Appearance)
          label={<span className="flex flex-col"><span><bdi>{label}</bdi>: {words.state}</span>{runs && !team ? <span>{runs}</span> : null}{items.length > 1 ? <span className="opacity-70">{words.hint}</span> : null}</span>}
        >
          <button
            {...p}
            type="button"
            aria-label={/* LABIB: in the interface's language */ `${t('labib.app.computer.aria', { name: iso(label) })}. ${words.state}${runs && !team ? `. ${runs}` : ''}`}
            data-computer-menu=""
            data-computer-dot={dot}
            className={cn(
              'ab-edge ab-press ab-pill squircle no-drag relative grid size-[35px] shrink-0 place-items-center rounded-control bg-surface-2 outline-none',
              'hover:bg-surface-3 focus-visible:shadow-[0_0_0_2px_var(--ab-ring)]', p['aria-expanded'] && 'bg-surface-3',
            )}
          >
            {mark}
            <span aria-hidden className={cn('absolute top-px end-px size-2 rounded-full ring-2 ring-[var(--ab-coat-solid,var(--ab-bg))]', DOT_CLASS[dot])} />
          </button>
        </Tooltip>
      )}
    />
  );
}
