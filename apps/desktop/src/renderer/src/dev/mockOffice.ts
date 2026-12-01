/**
 * LABIB: `?office=1|2|4`: the Office manager in the preview, pinned, with its id in the system info (what a computer with
 * the manager sends), so the sidebar's pinned row shows its order and centring:
 * - `1`: the manager alone (Labib, pinned in the seed, is unpinned);
 * - `2`: the manager and Labib;
 * - `4`: the manager, Labib, Ledger and Scout.
 * The manager was made after the others, as on a real install, so it comes first only by the sidebar's order. It is
 * named in the window's language, as a computer names it in its system's.
 */
import type { Bot, Snapshot } from '@appubot/protocol';
import { IDS } from './mockIds';

export const OFFICE_ID = 'bot_office';
const SCOUT_ID = 'bot_office_scout';

const office = (): 1 | 2 | 4 | undefined => {
  const n = typeof location === 'undefined' ? null : new URLSearchParams(location.search).get('office');
  return n === '1' ? 1 : n === '2' ? 2 : n === '4' ? 4 : undefined;
};

const arabic = (): boolean => {
  try { return typeof localStorage !== 'undefined' && localStorage.getItem('appubot:language') === 'ar'; } catch { return false; }
};

export function mockOffice(s: Snapshot): Snapshot {
  const n = office();
  if (!n || !s.bots[0]) return s;
  const ar = arabic();
  const base = s.bots[0];
  const now = Date.now();
  const manager: Bot = {
    ...base, id: OFFICE_ID, slug: 'office-manager', name: ar ? 'مدير المكتب' : 'Office manager',
    job: ar ? 'يرى كل المحادثات، ويكلّم أي وكيل، ويضبط لبيب بموافقتك' : 'Sees every conversation, talks to any agent, sets Labib up with your approval',
    color: '#0E7C66', shape: 'hex', avatarStyle: undefined, characterId: undefined, chief: false, computerUse: false, pinned: true,
    workspace: '/Users/sarthak/Labib/office-manager', createdAt: now - 3_600_000, updatedAt: now - 3_600_000,
  };
  const scout: Bot = {
    ...base, id: SCOUT_ID, slug: 'scout', name: 'Scout', job: 'Research and lists', color: '#14B8A6', shape: 'drop',
    avatarStyle: undefined, characterId: undefined, chief: false, pinned: true, workspace: '/Users/sarthak/Labib/scout',
    createdAt: now - 2 * 86_400_000, updatedAt: now - 2 * 86_400_000,
  };
  const pinned = (b: Bot): boolean => (b.id === IDS.appu ? n >= 2 : b.id === IDS.ledger ? n === 4 : b.pinned);
  return {
    ...s,
    bots: [...s.bots.map((b) => ({ ...b, pinned: pinned(b) })), ...(n === 4 ? [scout] : []), manager],
    system: { ...s.system, officeManagerId: OFFICE_ID },
  };
}
