// LABIB: whole file. The chat's header of wave 3 (owner's reference wave3-02): the agent's (or team's) picture, its name
// and its short description (the role line of wave 2, @labib/ui/appWords `roleLine`) on one line in the middle, and a
// row of icon buttons at its end, each one a thing Labib already does: talk by voice (the call), the computer's screen
// (the side panel's Computer tab, on a cloud computer), the browser (its Browser tab, on this computer) and the agent
// panel itself, opened and closed. A button with nothing behind it isn't shown (a team has no call and no browser).
// The grid is logical, so in Arabic it mirrors: the buttons on the left, by the window's own buttons there.
import type { ReactNode, RefObject } from 'react';
import { SidebarRightIcon } from '@hugeicons/core-free-icons';
import { Tooltip, cn } from '../../components/ui';
import { Globe, Monitor, Video, VoiceWave, createIcon, type IconComponent } from '../../components/ui/icons';
import { setState, ui, useStore, type RightTab } from '../../lib/store';
import { t as say } from '../../lib/i18n';

/** The agent panel's button: a window with its right side drawn as a panel (mirrored in Arabic, where the panel opens on the left). */
const PanelSide = createIcon(SidebarRightIcon, 'PanelSide');

/** The middle of the header: picture, name and role line on one line (as a button that opens the panel, as before). */
export const HEAD_ID = 'no-drag ab-pill flex h-10 min-w-0 max-w-full items-center gap-2 rounded-control-lg px-2.5 hover:bg-fg/5 focus-visible:outline-none focus-visible:shadow-[0_0_0_2px_var(--ab-ring)]';
/** the name: 14px medium, never shrunk before the role line */
export const HEAD_NAME = 'max-w-[14rem] shrink-0 truncate text-copy font-medium leading-5 text-fg';
/**
 * the role line: muted and smaller, the first to give way: cut short with an ellipsis at its own end where room runs
 * short, and gone where the header is too narrow for more than a letter or two of it (LABIB, wave 3 follow-up: with
 * the agent panel open it showed as "Y…"; `@container/head` is the header strip, `HEADER_STRIP`)
 */
export const HEAD_ROLE = 'hidden min-w-0 truncate text-note leading-5 text-muted @[22rem]/head:block';
/** The row of icon buttons at the header's end. */
export const HEAD_TOOLS = 'no-drag flex shrink-0 items-center gap-0.5';
/** One icon button: 32px, muted, a soft fill under the pointer and while its panel is open. */
export const HEAD_BUTTON = 'ab-pill inline-flex size-8 items-center justify-center rounded-control text-muted hover:bg-fg/5 hover:text-fg aria-pressed:bg-fg/8 aria-pressed:text-fg focus-visible:outline-none focus-visible:shadow-[0_0_0_2px_var(--ab-ring)]';

/** The picture, the name and the role line, one line; a press opens or closes the panel. */
export function HeaderIdentity({ picture, name, role, label, extra }: { picture: ReactNode; name: string; role: string; label: string; extra?: ReactNode }) {
  const open = useStore((s) => s.rightOpen);
  return (
    <button type="button" onClick={() => (open ? setState({ rightOpen: false }) : ui.openRight('threads'))} aria-label={label} aria-expanded={open} className={HEAD_ID}>
      {picture}
      <span dir="auto" className={HEAD_NAME}>{name}</span>
      {extra}
      {role ? <span dir="auto" className={HEAD_ROLE}>{role}</span> : null}
    </button>
  );
}

function HeadButton({ icon, label, pressed, onClick, mirror, btnRef }: { icon: IconComponent; label: string; pressed?: boolean; onClick: () => void; mirror?: boolean; btnRef?: RefObject<HTMLButtonElement | null> }) {
  const Glyph = icon;
  return (
    <Tooltip label={label}>
      <button ref={btnRef} type="button" aria-label={label} aria-pressed={pressed} onClick={onClick} className={HEAD_BUTTON}>
        <Glyph size={16} aria-hidden className={cn('shrink-0', mirror && 'rtl:-scale-x-100')} />
      </button>
    </Tooltip>
  );
}

/** What each button may do here: a missing one isn't drawn. */
export interface HeaderTools {
  /** start a voice call (useVoiceConversation `startVoice`); none where voice can't be heard */
  voice?: () => void;
  /** LABIB: open the local meeting popover for this agent */
  meeting?: () => void;
  meetingActive?: boolean;
  meetingLabel?: string;
  meetingRef?: RefObject<HTMLButtonElement | null>;
  /** the computer's screen in the panel: a cloud computer only (this computer can't watch itself) */
  screen?: boolean;
  /** the agent's pages in the Labib browser: this computer only */
  browser?: boolean;
  /** a team's panel rather than an agent's (its words) */
  team?: boolean;
}

/** Opens the panel on a tab, or closes it when that tab is already showing. */
function toggleTab(tab: RightTab): void {
  const s = useStore.getState();
  if (s.rightOpen && s.rightTab === tab) setState({ rightOpen: false });
  else ui.openRight(tab);
}

/** The row at the header's end: voice, meeting, the screen, the browser and the panel, each only where Labib has it. */
export function HeaderButtons({ voice, meeting, meetingActive, meetingLabel, meetingRef, screen, browser, team }: HeaderTools) {
  const open = useStore((s) => s.rightOpen);
  const tab = useStore((s) => s.rightTab);
  const panel = team
    ? say(open ? 'labib.chatLook.header.closeTeamPanel' : 'labib.chatLook.header.openTeamPanel')
    : say(open ? 'labib.chatLook.header.closePanel' : 'labib.chatLook.header.openPanel');
  return (
    <div className={HEAD_TOOLS}>
      {voice ? <HeadButton icon={VoiceWave} label={say('labib.chatLook.header.voice')} onClick={voice} /> : null}
      {meeting ? <HeadButton icon={Video} label={meetingLabel ?? say('labib.meetings.button')} pressed={meetingActive} onClick={meeting} btnRef={meetingRef} /> : null}
      {screen ? <HeadButton icon={Monitor} label={say('labib.chatLook.header.screen')} pressed={open && tab === 'computer'} onClick={() => toggleTab('computer')} /> : null}
      {browser ? <HeadButton icon={Globe} label={say('labib.chatLook.header.browser')} pressed={open && tab === 'browser'} onClick={() => toggleTab('browser')} /> : null}
      <HeadButton icon={PanelSide} mirror label={panel} pressed={open} onClick={() => (open ? setState({ rightOpen: false }) : ui.openRight('threads'))} />
    </div>
  );
}
