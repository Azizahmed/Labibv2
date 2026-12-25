/** The pieces every page shares: Labib's mark with its eyes, the agents' faces, the app's icons. */
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { parseFaceLine, styleSvg, type AvatarState } from '../../../../labib/packages/avatar/src/core';

export type Lang = 'ar' | 'en';
export type W = { ar: string; en: string };
export const w = (ar: string, en: string): W => ({ ar, en });

/**
 * Labib's mark, drawn as shapes from the owner's picture (icon-512.png: tile 438px, eyes 69 by 161px at 69 and 300px
 * in, 122px down). `eyes`: open, closed, down, side, happy.
 */
export const mark = (eyes = 'open', cls = '', label = ''): string =>
  `<svg class="mark ${cls}" viewBox="0 0 100 100" data-eyes="${eyes}" ${label ? `role="img" aria-label="${label}"` : 'aria-hidden="true" focusable="false"'}><rect class="tile" width="100" height="100" rx="9.5"/><g class="eyes"><rect class="eye" x="15.75" y="27.9" width="15.75" height="36.8" rx="7.87"/><rect class="eye" x="68.5" y="27.9" width="15.75" height="36.8" rx="7.87"/></g><g class="shut"><rect class="lid" x="14.5" y="49" width="18.25" height="6.6" rx="3.3"/><rect class="lid" x="67.25" y="49" width="18.25" height="6.6" rx="3.3"/></g><g class="smile"><path d="M14 54q9.6-17 19.2 0M66.8 54q9.6-17 19.2 0"/></g></svg>`;

const teamsDir = new URL('../../../../labib/packages/catalogue/data/', import.meta.url);
/** an agent of the catalogue: its face line, its name and its role line, read from Labib's own files */
export interface Agent { face: string; name: W; role: W }
function entry(path: string): Map<string, Record<string, string>> {
  const out = new Map<string, Record<string, string>>();
  let cur: Record<string, string> | null = null;
  for (const line of readFileSync(new URL(path, teamsDir), 'utf8').split(/\r?\n/)) {
    const head = /^@@@ (.+)$/.exec(line);
    if (head) { cur = {}; out.set(head[1]!.trim(), cur); continue; }
    const kv = /^([a-z][a-z ]*):\s?(.*)$/.exec(line);
    if (cur && kv && !(kv[1]! in cur)) cur[kv[1]!] = kv[2]!.trim();
  }
  return out;
}
const pick = (s: Map<string, Record<string, string>>, a: string, en: string, ar: string): Agent => ({
  face: s.get(a)!.face!, name: w(s.get(ar)!.name!, s.get(en)!.name!), role: w(s.get(ar)!['role line']!, s.get(en)!['role line']!),
});
export function team(id: string): { title: W; agents: Agent[] } {
  const s = entry(`teams/${id}.md`);
  const agents: Agent[] = [];
  for (let n = 1; s.has(`agent ${n}`); n++) agents.push(pick(s, `agent ${n}`, `en agent ${n}`, `ar agent ${n}`));
  return { title: w(s.get('ar')!.title!, s.get('en')!.title!), agents };
}
export const starter = (id: string): Agent => pick(entry(`starters/${id}.md`), 'agent', 'en', 'ar');

let n = 0;
/** an agent's own face, drawn by the app's own code */
export function face(a: Agent, size: number, state: AvatarState = 'idle', o: { live?: boolean; cls?: string } = {}): string {
  const r = parseFaceLine(`face: ${a.face}`);
  if (!r.ok) throw new Error(`${a.name.en}: ${r.error}`);
  return `<span class="ff-host ${o.cls ?? ''}" style="width:${size}px;height:${size}px"${o.live ? ' data-animate="always"' : ''} aria-hidden="true">${styleSvg(r.style, { id: `f${++n}`, size, state } as never)}</span>`;
}

const req = createRequire(new URL('../../../../apps/desktop/package.json', import.meta.url));
const huge = req('@hugeicons/core-free-icons') as Record<string, [string, Record<string, string>][]>;
const NAMES = {
  chat: 'BubbleChatIcon', tasks: 'CheckListIcon', store: 'Store01Icon', dash: 'DashboardSquare02Icon', folder: 'Folder01Icon', pages: 'BrowserIcon',
  routine: 'AlarmClockIcon', flow: 'Route01Icon', cloud: 'CloudIcon', gear: 'Settings01Icon', phone: 'SmartPhone01Icon', laptop: 'LaptopIcon',
  arrow: 'ArrowRight02Icon', check: 'Tick02Icon', lock: 'SquareLock01Icon', shield: 'ShieldQuestionMarkIcon', plus: 'PlusSignIcon', mic: 'Mic01Icon',
  qr: 'QrCodeIcon', camera: 'Camera01Icon', back: 'ArrowRight01Icon', down: 'ArrowDown01Icon', mail: 'Mail01Icon', alert: 'Alert02Icon', refresh: 'RefreshIcon',
  puzzle: 'PuzzleIcon', note: 'Note01Icon', brain: 'AiBrain01Icon', download: 'Download01Icon', wifi: 'Wifi01Icon', flag: 'Flag01Icon', close: 'Cancel01Icon',
  menu: 'Menu01Icon', send: 'ArrowUp02Icon', voice: 'AudioWave01Icon', share: 'Link01Icon', disk: 'HardDriveIcon', sun: 'Sun01Icon', moon: 'Moon02Icon',
  calendar: 'Calendar03Icon', user: 'UserIcon', team: 'UserMultipleIcon', card: 'CreditCardIcon', undo: 'Undo02Icon', telegram: 'TelegramIcon', copy: 'Copy01Icon',
} as const;
export type IconName = keyof typeof NAMES;
export const missingIcons = (): string[] => Object.entries(NAMES).filter(([, v]) => !huge[v]).map(([k, v]) => `${k}:${v}`);
/** one of the app's icons (Hugeicons, as apps/desktop components/ui/icons.tsx); `flip` turns it in right to left */
export function icon(name: IconName, size = 18, o: { flip?: boolean; cls?: string } = {}): string {
  const parts = huge[NAMES[name]];
  if (!parts) throw new Error(`no icon ${NAMES[name]}`);
  const kebab = (k: string) => k.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`);
  const inner = parts.map(([tag, at]) => `<${tag} ${Object.entries(at).filter(([k]) => k !== 'key').map(([k, v]) => `${k === 'fillRule' || k === 'clipRule' ? kebab(k) : kebab(k)}="${v}"`).join(' ')}/>`).join('');
  return `<svg class="ic${o.flip ? ' flip' : ''} ${o.cls ?? ''}" viewBox="0 0 24 24" width="${size}" height="${size}" fill="none" aria-hidden="true" focusable="false">${inner}</svg>`;
}
export const GOOGLE = '<svg viewBox="0 0 18 18" width="18" height="18" aria-hidden="true" focusable="false"><path fill="#4285F4" d="M17.64 9.2c0-.64-.06-1.25-.16-1.84H9v3.48h4.84a4.14 4.14 0 0 1-1.8 2.72v2.26h2.92c1.7-1.57 2.68-3.88 2.68-6.62Z"/><path fill="#34A853" d="M9 18c2.43 0 4.47-.8 5.96-2.18l-2.92-2.26c-.8.54-1.84.86-3.04.86-2.34 0-4.32-1.58-5.03-3.7H.96v2.33A9 9 0 0 0 9 18Z"/><path fill="#FBBC05" d="M3.97 10.72a5.41 5.41 0 0 1 0-3.44V4.95H.96a9 9 0 0 0 0 8.1l3.01-2.33Z"/><path fill="#EA4335" d="M9 3.58c1.32 0 2.5.45 3.44 1.35l2.58-2.59A9 9 0 0 0 .96 4.95l3.01 2.33C4.68 5.16 6.66 3.58 9 3.58Z"/></svg>';
