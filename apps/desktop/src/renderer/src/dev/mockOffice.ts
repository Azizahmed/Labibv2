/**
 * LABIB: `?office=1|2|4`: the Office manager in the preview, pinned, with its id in the system info (what a computer with
 * the manager sends), so the sidebar's pinned row shows its order and centring:
 * - `1`: the manager alone (Labib, pinned in the seed, is unpinned);
 * - `2`: the manager and Labib;
 * - `4`: the manager, Labib, Ledger and Scout.
 * The manager was made after the others, as on a real install, so it comes first only by the sidebar's order. It is
 * named in the window's language, as a computer names it in its system's: Labib («لبيب»), the system's own agent with
 * its badge (item 49), and the seed's first bot, Labib too, is the Assistant («المساعد») as office-mcp names it, with the
 * core's English job as 2026.1206.1 left it (the window says it in Arabic: `jobWords`).
 */
import type { Bot, Message, Snapshot } from '@appubot/protocol';
// the Office manager's own card words (office-mcp), read from its source so the preview shows what the core sends
import { ANSWERS, CARD_TEXT, MANAGER_FALLBACK } from '@labib/office-mcp/cardText';
import { SETTING_KEYS } from '@labib/office-mcp/settings';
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
    ...base, id: OFFICE_ID, slug: 'office-manager', name: ar ? 'لبيب' : 'Labib',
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
    bots: [...s.bots.map((b) => ({ ...b, pinned: pinned(b), ...(b.id === IDS.appu ? { name: ar ? 'المساعد' : 'Assistant', job: 'General assistant on this computer' } : {}) })), ...(n === 4 ? [scout] : []), manager],
    system: { ...s.system, officeManagerId: OFFICE_ID },
  };
}

/**
 * LABIB: `?office=1&bot=bot_office&thread=office`: the Office manager's approval cards waiting in its chat, their words
 * from office-mcp's own cardText (the very strings the core sends), in the window's language: a setting, a safety
 * change, a settings page and a bot's change.
 */
export function officeCardsThread(threadId: string, t0: number): Message[] {
  const lang = arabic() ? 'ar' : 'en';
  const say = CARD_TEXT[lang];
  const who = MANAGER_FALLBACK[lang];
  const theme = SETTING_KEYS.theme;
  const words: Readonly<Record<string, string>> = theme.ar.words;
  const word = (v: string) => (lang === 'ar' ? words[v] ?? v : v);
  const card = (id: string, title: string, lines: string[]) => ({
    type: 'question', questionId: id, question: [title, '', ...lines].join('\n'), options: [ANSWERS[lang].allow, ANSWERS[lang].deny],
  }) as unknown as Message['parts'][number];
  const m = (id: string, role: 'user' | 'agent', at: number, parts: Message['parts']): Message => ({
    id, threadId, role, parts, status: 'complete', createdAt: at, updatedAt: at, rev: 1,
  } as Message);
  return [
    m('m_office_1', 'user', t0, [{ type: 'text', text: lang === 'ar' ? 'خلّ المظهر داكنًا، وخلّ Ledger على «وافق عنّي».' : 'Make the theme dark, and put Ledger on Approve for me.' }]),
    m('m_office_2', 'agent', t0 + 2_000, [
      card('q_office_setting', say.setting(who), [say.settingLine(lang === 'ar' ? theme.ar.label : 'theme', word('dark'), word('system')), '', lang === 'ar' ? theme.ar.describe : theme.describe]),
      card('q_office_safety', say.safety(who), [say.botAuto('Ledger')]),
      card('q_office_page', say.openPage(who), [`• ${say.pages.vault}`, '', say.openPageNote]),
      card('q_office_bot', say.change(who, 'Ledger'), [say.rows.job(lang === 'ar' ? 'يتابع الفواتير' : 'Chases invoices', lang === 'ar' ? 'يمسك الحسابات' : 'Keeps the books'), say.pinned(true)]),
    ]),
  ];
}
