/** The line icons My tasks draws (Lucide's shapes, 24-unit grid, stroked in the text colour). `mirror`: flips in Arabic. */
import type { ReactNode } from 'react';

function Svg({ size = 16, className, children, mirror, fill }: { size?: number; className?: string | undefined; children: ReactNode; mirror?: boolean; fill?: string }) {
  return (
    <svg aria-hidden width={size} height={size} viewBox="0 0 24 24" fill={fill ?? 'none'} stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" className={[mirror ? 'lb-tasks-flip' : '', className ?? ''].join(' ').trim() || undefined} style={{ flexShrink: 0 }}>
      {children}
    </svg>
  );
}

type P = { size?: number; className?: string };
export const ListChecks = (p: P) => <Svg {...p}><path d="m3 17 2 2 4-4" /><path d="m3 7 2 2 4-4" /><path d="M13 6h8" /><path d="M13 12h8" /><path d="M13 18h8" /></Svg>;
/** a clipboard with a check (Lucide's clipboard-check): My tasks' icon on the rail; nothing in it points, so it does not mirror */
export const ClipboardCheck = (p: P) => <Svg {...p}><rect width="8" height="4" x="8" y="2" rx="1" ry="1" /><path d="M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2" /><path d="m9 14 2 2 4-4" /></Svg>;
export const CalendarIcon = (p: P) => <Svg {...p}><path d="M8 2v4" /><path d="M16 2v4" /><rect width="18" height="18" x="3" y="4" rx="2" /><path d="M3 10h18" /></Svg>;
export const Flag = (p: P) => <Svg {...p} fill="currentColor"><path d="M4 15s1-1 4-1 5 2 8 2 4-1 4-1V3s-1 1-4 1-5-2-8-2-4 1-4 1z" /><path d="M4 22v-7" /></Svg>;
export const ChevronEnd = (p: P) => <Svg {...p} mirror><path d="m9 18 6-6-6-6" /></Svg>;
export const ChevronStart = (p: P) => <Svg {...p} mirror><path d="m15 18-6-6 6-6" /></Svg>;
export const ChevronDown = (p: P) => <Svg {...p}><path d="m6 9 6 6 6-6" /></Svg>;
export const Subtasks = (p: P) => <Svg {...p} mirror><path d="M21 12h-8" /><path d="M21 6H8" /><path d="M21 18h-8" /><path d="M3 6v4c0 1.1.9 2 2 2h3" /><path d="M3 10v6c0 1.1.9 2 2 2h3" /></Svg>;
export const Blocked = (p: P) => <Svg {...p}><circle cx="12" cy="12" r="10" /><path d="M8 12h8" /></Svg>;
export const Check = (p: P) => <Svg {...p}><path d="M20 6 9 17l-5-5" /></Svg>;
export const CircleDashed = (p: P) => <Svg {...p}><path d="M10.1 2.18a10 10 0 0 1 3.8 0" /><path d="M13.9 21.82a10 10 0 0 1-3.8 0" /><path d="M17.61 3.72a10 10 0 0 1 2.69 2.7" /><path d="M2.18 13.9a10 10 0 0 1 0-3.8" /><path d="M20.28 17.61a10 10 0 0 1-2.7 2.69" /><path d="M21.82 10.1a10 10 0 0 1 0 3.8" /><path d="M3.72 6.39a10 10 0 0 1 2.7-2.69" /><path d="M6.39 20.28a10 10 0 0 1-2.69-2.7" /></Svg>;
export const Clock = (p: P) => <Svg {...p}><circle cx="12" cy="12" r="10" /><path d="M12 6v6l4 2" /></Svg>;
export const CircleCheck = (p: P) => <Svg {...p}><circle cx="12" cy="12" r="10" /><path d="m9 12 2 2 4-4" /></Svg>;
export const Circle = (p: P) => <Svg {...p}><circle cx="12" cy="12" r="10" /></Svg>;
export const Plus = (p: P) => <Svg {...p}><path d="M5 12h14" /><path d="M12 5v14" /></Svg>;
export const Trash = (p: P) => <Svg {...p}><path d="M3 6h18" /><path d="M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6" /><path d="M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2" /></Svg>;
export const Sparkles = (p: P) => <Svg {...p}><path d="M9.94 15.5A2 2 0 0 0 8.5 14.06l-6.14-1.58a.5.5 0 0 1 0-.96L8.5 9.94A2 2 0 0 0 9.94 8.5l1.58-6.14a.5.5 0 0 1 .96 0l1.58 6.14a2 2 0 0 0 1.44 1.44l6.14 1.58a.5.5 0 0 1 0 .96l-6.14 1.58a2 2 0 0 0-1.44 1.44l-1.58 6.14a.5.5 0 0 1-.96 0z" /></Svg>;
export const Chat = (p: P) => <Svg {...p} mirror><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" /></Svg>;
export const User = (p: P) => <Svg {...p}><path d="M19 21v-2a4 4 0 0 0-4-4H9a4 4 0 0 0-4 4v2" /><circle cx="12" cy="7" r="4" /></Svg>;
export const RefreshCw = (p: P) => <Svg {...p}><path d="M3 12a9 9 0 0 1 9-9 9.75 9.75 0 0 1 6.74 2.74L21 8" /><path d="M21 3v5h-5" /><path d="M21 12a9 9 0 0 1-9 9 9.75 9.75 0 0 1-6.74-2.74L3 16" /><path d="M8 16H3v5" /></Svg>;
export const Users = (p: P) => <Svg {...p}><path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" /><circle cx="9" cy="7" r="4" /><path d="M22 21v-2a4 4 0 0 0-3-3.87" /><path d="M16 3.13a4 4 0 0 1 0 7.75" /></Svg>;
export const NotesIcon = (p: P) => <Svg {...p}><path d="M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7Z" /><path d="M14 2v4a2 2 0 0 0 2 2h4" /><path d="M10 9H8" /><path d="M16 13H8" /><path d="M16 17H8" /></Svg>;
export const MeetingsIcon = (p: P) => <Svg {...p}><path d="m16 13 5.223 3.482a.5.5 0 0 0 .777-.416V7.87a.5.5 0 0 0-.752-.432L16 10.5" /><rect x="2" y="6" width="14" height="12" rx="2" /></Svg>;
/** the board: a column per state */
export const BoardIcon = (p: P) => <Svg {...p}><rect width="18" height="18" x="3" y="3" rx="2" /><path d="M8 7v7" /><path d="M12 7v4" /><path d="M16 7v9" /></Svg>;
/** the list: a row per task */
export const ListIcon = (p: P) => <Svg {...p}><path d="M3 6h.01" /><path d="M3 12h.01" /><path d="M3 18h.01" /><path d="M8 6h13" /><path d="M8 12h13" /><path d="M8 18h13" /></Svg>;
