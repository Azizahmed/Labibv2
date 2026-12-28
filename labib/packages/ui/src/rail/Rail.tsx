/**
 * The sidebar's icon rail (the owner's reference, 2026-12-01): a narrow column at the sidebar's start with a lighter
 * fill of its own and a hairline between it and the list. Top to bottom: Labib's mark (findings #72, #73: the
 * workspaces moved to the panel's top), then the top group's icons (the panel toggle, chats (#76) and My tasks; search,
 * new agent and hire a team are in the + menu beside the workspace switcher, the owner's mock, 2026-12-04), a flexible space, and the foot: a short line, the computer and the Marketplace, and the person's avatar last, whose
 * menu holds Usage and Settings.
 *
 * Layout only: the app hands it its own buttons. The rail sits at the window's start, so in Arabic it is on the right
 * (logical CSS throughout, rail.css), and it keeps clear of macOS's traffic lights and of Windows' and Linux's window
 * buttons where they sit over it.
 */
import type { ReactNode } from 'react';
import './rail.css';

/** the rail's width in px, beside the list's own (the sidebar is this much wider) */
export const RAIL_WIDTH = 60;

/** the rail's plain icon button: no fill at rest, a light rounded square with a hairline under the pointer or open */
export const RAIL_BUTTON = 'lb-rail-btn';

export function LabibRail({ label, mark, top, bottom, mac = false }: {
  /** the rail's accessible name */
  label: string;
  /** Labib's mark at the very top (`LabibMark`) */
  mark?: ReactNode;
  /** the top group's buttons, in order */
  top: ReactNode;
  /** the foot's buttons under the short line, in order; the avatar goes last */
  bottom: ReactNode;
  /** on a Mac: the traffic lights sit over the rail's top in English, so the rail starts under them */
  mac?: boolean;
}) {
  return (
    <nav className="lb-rail" aria-label={label} {...(mac ? { 'data-mac': '' } : {})}>
      {mark ? <div className="lb-rail-mark">{mark}</div> : null}
      <div className="lb-rail-group">{top}</div>
      {/* the empty room between the two groups; the usage rings measure it to know how many of them fit */}
      <div className="lb-rail-space" data-rail-space="" />
      <div className="lb-rail-group lb-rail-foot">
        <span className="lb-rail-line" aria-hidden="true" />
        {bottom}
      </div>
    </nav>
  );
}
