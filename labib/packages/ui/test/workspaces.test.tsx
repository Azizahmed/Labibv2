/**
 * Workspaces in the window: which workspace shows, what picking one does, the Join field, refusals in words, what
 * deleting does; the switch with its busy question and Switch anyway, making one (here or a team's), joining; then the
 * switcher, New workspace, Join a workspace and Settings › Workspace drawn in English and in Arabic with a stand-in kit.
 */
import { createElement, type ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { TRANSLATIONS, addTranslations, setLocale } from '@appubot/chat-core';
import type { MethodName, Workspace } from '@appubot/protocol';
import { installTranslations } from '../src/i18n';
import {
  JoinDialog, NewWorkspaceDialog, SwitchingMoment, WorkspaceGeneral, WorkspaceNavHeading, WorkspaceSwitcher, busyNames, createWorkspace,
  deleteOutcome, joinInput, joinWorkspace, newFormProblem, openJoin, pickAction, pickWorkspace, refusal, resetWorkspacesUi, shownWorkspace,
  sixMonthsAfter, switcherItems, workspaceName, workspacesUi, type WorkspacesBridge, type WorkspacesKit,
} from '../src/workspaces';

const h = createElement;
const ws = (o: Partial<Workspace> & Pick<Workspace, 'id' | 'name'>): Workspace => ({ kind: 'local', mark: { colour: 0, pattern: 0 }, state: 'active', current: false, createdAt: 1, muted: false, ...o });
const personal = ws({ id: 'personal', name: 'Personal', current: true, createdAt: 0, usedAt: 5 });
const studio = ws({ id: 'wstudio123', name: 'Studio', mark: { colour: 5, pattern: 7 }, createdAt: 10, usedAt: 20 });
const fresh = ws({ id: 'wfresh1234', name: 'Fresh', mark: { colour: 2, pattern: 2 }, createdAt: 30 });
const acme = ws({ id: 'wteamacme1', name: 'Acme', kind: 'team', team: 'team_acme', mark: { colour: 6, pattern: 3 }, createdAt: 20 });
const old = ws({ id: 'wold123456', name: 'Wedding', state: 'archived', archivedAt: Date.UTC(2026, 10, 10), usedAt: Date.UTC(2026, 9, 1) });
const ITEMS = [personal, studio, acme, old];

class Refusal extends Error { constructor(public code: string, message: string, public data?: unknown) { super(message); } }

/** a bridge that records what the window asked for and answers from `answers` */
function fakeBridge(answers: Partial<Record<MethodName, (p: unknown) => unknown>> = {}, o: { paid?: boolean; onScreen?: { cloud: boolean; team?: string }; admin?: boolean } = {}) {
  const calls: [string, unknown][] = [];
  const did: string[] = [];
  const bridge: WorkspacesBridge = {
    call: (async (method: MethodName, params: unknown) => {
      calls.push([method, params]);
      const a = answers[method];
      if (!a) throw new Refusal('unavailable', 'no');
      return a(params);
    }) as WorkspacesBridge['call'],
    onUpdated: () => () => {},
    useOnScreen: () => o.onScreen ?? { cloud: false },
    usePlan: () => ({ name: o.paid ? 'Pro' : 'Free', paid: !!o.paid }),
    useTeam: (team) => (team ? { name: 'Acme', members: 3, admin: !!o.admin } : undefined),
    openTeam: async (team) => { did.push(`team:${team}`); },
    openLocal: async () => { did.push('local'); },
    openPlan: () => { did.push('plan'); },
    openTeamMembers: (team) => { did.push(`members:${team}`); },
    openSettings: () => { did.push('settings'); },
    copy: (text) => { did.push(`copy:${text}`); },
    toast: (title, level) => { did.push(`toast:${level}:${title}`); },
    confirm: (c) => { did.push(`confirm:${c.title}|${c.body}|${c.confirmLabel}`); },
    reloadsOnSwitch: true,
  };
  return { bridge, calls, did };
}

/** the app's controls, as plain elements: enough to see what each part draws */
const kit: WorkspacesKit = {
  Menu: ({ trigger, items }: { trigger: (p: object) => ReactNode; items: ({ label: string; leading?: ReactNode; hint?: ReactNode; items?: { label: string }[] } | 'separator')[] }) =>
    h('div', { 'data-menu': '' }, trigger({ onClick: () => {}, 'aria-expanded': false, 'aria-haspopup': 'menu' }),
      items.map((i, n) => (i === 'separator' ? h('hr', { key: n }) : h('div', { key: n, role: 'menuitem' }, i.leading ?? null, i.label, i.hint ?? null, (i.items ?? []).map((s) => h('i', { key: s.label }, s.label)))))),
  Dialog: ({ title, description, children, footer }: { title?: ReactNode; description?: ReactNode; children?: ReactNode; footer?: ReactNode }) => h('section', { role: 'dialog' }, h('h2', null, title), description ? h('p', null, description) : null, children, footer),
  Button: ({ children, disabled }: { children?: ReactNode; disabled?: boolean }) => h('button', { disabled }, children),
  Input: (p: Record<string, unknown>) => h('input', { placeholder: p.placeholder as string, defaultValue: p.value as string, dir: p.dir as string }),
  Switch: ({ checked, label }) => h('button', { role: 'switch', 'aria-checked': checked, 'aria-label': label }),
  Tooltip: ({ children }) => children,
  Spinner: () => h('span', null, '…'),
  SettingsGroup: ({ title, description, children }) => h('section', null, title ? h('h2', null, title) : null, description ? h('p', null, description) : null, children),
  SettingRow: ({ title, description, children }) => h('div', { className: 'row' }, h('h3', null, title), description ? h('p', null, description) : null, children),
};
/** the markup, without the isolates set round names (the tests read the words) */
const html = (el: ReactNode): string => renderToStaticMarkup(h('div', null, el)).replace(/[\u2068\u2069]/g, '');
const text = (s: string): string => s.replace(/<[^>]+>/g, ' ').replace(/[\u2068\u2069]/g, '').replace(/\s+/g, ' ');

beforeAll(() => {
  installTranslations();
  addTranslations(TRANSLATIONS);
});
afterEach(() => { setLocale('en'); resetWorkspacesUi(); });

describe('which workspace shows, and what picking one does', () => {
  it('shows the one this computer serves, or a team’s while its computer is on screen', () => {
    expect(shownWorkspace(ITEMS, { cloud: false })?.id).toBe('personal');
    expect(shownWorkspace(ITEMS, { cloud: true, team: 'team_acme' })?.id).toBe('wteamacme1');
    // the person's own cloud computer, or a team without a workspace here: the computer's current one still names it
    expect(shownWorkspace(ITEMS, { cloud: true })?.id).toBe('personal');
    expect(shownWorkspace(ITEMS, { cloud: true, team: 'team_other' })?.id).toBe('personal');
  });

  it('lists Personal first, then the rest as made, and leaves archived ones to Settings', () => {
    expect(switcherItems([fresh, old, acme, studio, personal]).map((w) => w.id)).toEqual(['personal', 'wstudio123', 'wteamacme1', 'wfresh1234']);
  });

  it('opens a team’s computer, comes back to this one, or moves this computer', () => {
    expect(pickAction(personal, ITEMS, { cloud: false })).toEqual({ kind: 'none' });
    expect(pickAction(acme, ITEMS, { cloud: false })).toEqual({ kind: 'team', team: 'team_acme' });
    expect(pickAction(personal, ITEMS, { cloud: true, team: 'team_acme' })).toEqual({ kind: 'local' });
    expect(pickAction(studio, ITEMS, { cloud: false })).toEqual({ kind: 'switch', id: 'wstudio123', fromCloud: false });
    expect(pickAction(studio, ITEMS, { cloud: true, team: 'team_acme' })).toEqual({ kind: 'switch', id: 'wstudio123', fromCloud: true });
  });
});

describe('the Join field', () => {
  it('takes a code in any case, with or without its dash, or an invite link', () => {
    expect(joinInput('K7QF-M2XR')).toBe('K7QF-M2XR');
    expect(joinInput(' k7qf m2xr ')).toBe('K7QF-M2XR');
    expect(joinInput('k7qfm2xr')).toBe('K7QF-M2XR');
    expect(joinInput('labib.bot/j/K7QF-M2XR')).toBe('https://labib.bot/j/K7QF-M2XR');
    expect(joinInput('https://labib.azoz.cloud/j/K7QF-M2XR')).toBe('https://labib.azoz.cloud/j/K7QF-M2XR');
  });
  it('refuses what is neither', () => {
    for (const bad of ['', 'K7QF', 'K7QF-M2X', 'hello world', 'labib.bot/x/K7QF-M2XR', 'K7QF_M2XR']) expect(joinInput(bad), bad).toBeNull();
  });
});

describe('refusals and deleting', () => {
  it('say each refusal in a line of its own, in both languages, and keep the computer’s words for the rest', async () => {
    expect(refusal(new Refusal('expired', 'x'))).toBe('That invite has expired. Ask for a new one.');
    expect(refusal(new Refusal('archived', 'x'), 'Studio')).toBe('Studio is archived. Restore it in Workspace settings first.');
    expect(refusal(new Refusal('cloud_error', 'The checkout didn’t come back.'))).toBe('That didn’t work: The checkout didn’t come back.');
    for (const code of ['invalid_code', 'already_member', 'plan_required', 'not_admin', 'offline', 'mark_taken', 'desktop_only']) expect(refusal(new Refusal(code, 'raw'))).not.toContain('raw');
    expect(refusal(new Refusal('desktop_only', 'x'))).toMatch(/^Do this from Labib on your computer\./);
    setLocale('ar');
    await new Promise((r) => setTimeout(r, 50)); // the Arabic table arrives a moment later, as in the app
    expect(refusal(new Refusal('invalid_code', 'x'))).toBe('لا توجد مساحة عمل بهذا الرمز. تحقق منه مع من أرسله.');
    expect(refusal(new Refusal('desktop_only', 'x'))).toMatch(/^الدفع وأرشفة الفرق متاحان من لبيب على كمبيوترك/);
  });

  it('reads a busy refusal’s bots', () => {
    expect(busyNames(new Refusal('busy', 'x', { botIds: ['a', 'b'], names: ['Ada', 'Omar'] }))).toEqual(['Ada', 'Omar']);
    expect(busyNames(new Refusal('busy', 'x'))).toEqual([]);
    expect(busyNames(new Refusal('archived', 'x'))).toBeNull();
  });

  it('knows Personal stays, a fresh one goes now, a used one is archived and a team’s is archived by its backend', () => {
    expect([personal, fresh, studio, acme].map(deleteOutcome)).toEqual(['forbidden', 'now', 'archive', 'team']);
    expect(new Date(sixMonthsAfter(Date.UTC(2026, 7, 31, 12))).getUTCMonth()).toBe(1); // 31 August → the end of February
  });

  it('asks before deleting, saying whether it goes now or is archived for 6 months', async () => {
    const { deleteWorkspace } = await import('../src/workspaces');
    const f = fakeBridge();
    deleteWorkspace(f.bridge, fresh);
    deleteWorkspace(f.bridge, studio);
    expect(f.did[0]).toContain('It was never used, so it’s deleted now');
    expect(f.did[0]).toMatch(/\|Delete$/);
    expect(f.did[1]).toContain('archived for 6 months');
    expect(f.did[1]).toMatch(/\|Archive$/);
  });
});

describe('switching, making and joining', () => {
  it('asks when bots are mid-turn, and Switch anyway sends force', async () => {
    resetWorkspacesUi(ITEMS);
    let first = true;
    const f = fakeBridge({ 'workspaces.switch': (p) => { if (first) { first = false; throw new Refusal('busy', 'x', { botIds: ['b1'], names: ['Ada'] }); } return { ok: true, p }; } });
    await pickWorkspace(f.bridge, studio, { cloud: false });
    expect(workspacesUi().busy).toEqual({ target: studio, names: ['Ada'] });
    expect(workspacesUi().switching).toBeNull();
    await pickWorkspace(f.bridge, studio, { cloud: false }, true);
    expect(f.calls.map((c) => c[1])).toEqual([{ id: 'wstudio123', force: false }, { id: 'wstudio123', force: true }]);
    expect(workspacesUi().busy).toBeNull();
    expect(workspacesUi().switching).toBe('Studio');
  });

  it('comes back from a cloud computer before moving this one, and opens a team’s computer without a switch', async () => {
    resetWorkspacesUi(ITEMS);
    const f = fakeBridge({ 'workspaces.switch': () => ({ ok: true }) });
    await pickWorkspace(f.bridge, studio, { cloud: true, team: 'team_acme' });
    await pickWorkspace(f.bridge, acme, { cloud: false });
    expect(f.did).toEqual(['local', 'team:team_acme']);
    expect(f.calls.map((c) => c[0])).toEqual(['workspaces.switch']);
  });

  it('makes a workspace here and then switches to it; a team one says its checkout is open or opens its computer', async () => {
    resetWorkspacesUi(ITEMS);
    const made = ws({ id: 'wclients12', name: 'Clients', mark: { colour: 1, pattern: 1 } });
    const f = fakeBridge({
      'workspaces.create': () => made,
      'workspaces.switch': () => ({ ok: true }),
      'workspaces.team': (p) => ((p as { name: string }).name === 'Pay' ? { status: 'checkout', checkoutUrl: 'https://pay.example/c' } : { status: 'created', workspace: { ...acme, id: 'wteamnew12', team: 'team_new' } }),
    });
    expect(await createWorkspace(f.bridge, { name: ' Clients ', who: 'me', mark: { colour: 1, pattern: 1, logo: 'x' } }, { cloud: false })).toBeNull();
    expect(f.calls[0]).toEqual(['workspaces.create', { name: 'Clients', mark: { colour: 1, pattern: 1 }, switchTo: false }]);
    expect(f.calls[1]).toEqual(['workspaces.switch', { id: 'wclients12', force: false }]);
    expect(await createWorkspace(f.bridge, { name: 'Pay', who: 'team', mark: { colour: 1, pattern: 2 } }, { cloud: false })).toBeNull();
    expect(await createWorkspace(f.bridge, { name: 'New team', who: 'team', mark: { colour: 1, pattern: 3 } }, { cloud: false })).toBeNull();
    // the core opened the payment page: the window only says so
    expect(f.did.filter((d) => d.startsWith('team:'))).toEqual(['team:team_new']);
    expect(f.did).toContain('team:team_new');
  });

  it('says a refused New workspace in the dialog', async () => {
    const f = fakeBridge({ 'workspaces.create': () => { throw new Refusal('plan_required', 'x'); } });
    expect(await createWorkspace(f.bridge, { name: 'X', who: 'me', mark: { colour: 1, pattern: 1 } }, { cloud: false })).toBe('A workspace beside Personal needs a paid plan.');
  });

  it('joins: pending waits for an admin; joined opens the team’s computer by its id, named by its name', async () => {
    const f = fakeBridge({ 'workspaces.join': (p) => ((p as { code: string }).code === 'K7QF-M2XR' ? { status: 'pending', team: 'Acme' } : { status: 'joined', team: 'Acme', workspace: acme }) });
    expect(await joinWorkspace(f.bridge, 'K7QF-M2XR')).toEqual({ status: 'pending' });
    expect(await joinWorkspace(f.bridge, 'J0IN-0000')).toEqual({ status: 'joined', name: 'Acme' });
    expect(f.did).toEqual(['team:team_acme']);
    const g = fakeBridge({ 'workspaces.join': () => { throw new Refusal('already_member', 'x'); } });
    expect(await joinWorkspace(g.bridge, 'K7QF-M2XR')).toEqual({ error: 'You’re already in that workspace.' });
  });

  it('refused for an unconfirmed email: its own words, and the way to confirm it only where the app has one', async () => {
    const refuse = () => { throw new Refusal('email_unverified', 'x'); };
    const f = fakeBridge({ 'workspaces.join': refuse, 'workspaces.team': refuse }, { paid: true });
    const did: string[] = [];
    const able = { ...f.bridge, confirmEmail: { can: () => true, open: () => { did.push('confirm'); } } };
    expect(await joinWorkspace(able, 'K7QF-M2XR')).toEqual({ error: expect.stringMatching(/^Verify your email first, from Settings › Account/) });
    expect(workspacesUi().emailAsk).toBe(true);
    // another try starts clean
    await joinWorkspace(fakeBridge({ 'workspaces.join': () => ({ status: 'pending' }) }).bridge, 'K7QF-M2XR');
    expect(workspacesUi().emailAsk).toBe(false);
    expect(await createWorkspace(able, { name: 'New team', who: 'team', mark: { colour: 1, pattern: 3 } }, { cloud: false })).toMatch(/^Verify your email first/);
    expect(workspacesUi().emailAsk).toBe(true);
    for (const b of [f.bridge, { ...f.bridge, confirmEmail: { can: () => false, open: () => {} } }]) {
      expect(await joinWorkspace(b, 'K7QF-M2XR')).toHaveProperty('error');
      expect(workspacesUi().emailAsk).toBe(false);
    }
  });

  it('checks the New workspace form: a name, a free mark, a paid plan for a team', () => {
    expect(newFormProblem({ name: ' ', who: 'me', mark: { colour: 1, pattern: 1 } }, ITEMS, false)).toBe('name');
    expect(newFormProblem({ name: 'X', who: 'me', mark: studio.mark }, ITEMS, false)).toBe('mark');
    expect(newFormProblem({ name: 'X', who: 'team', mark: { colour: 1, pattern: 1 } }, ITEMS, false)).toBe('plan');
    expect(newFormProblem({ name: 'X', who: 'team', mark: { colour: 1, pattern: 1 } }, ITEMS, true)).toBeNull();
  });
});

describe('drawn in English and in Arabic', () => {
  for (const lang of ['en', 'ar'] as const) {
    const say = (en: string, ar: string) => (lang === 'en' ? en : ar);
    it(`${lang}: the switcher shows the workspace, a ✓ on it, a team badge and the menu`, () => {
      setLocale(lang);
      resetWorkspacesUi(ITEMS);
      const out = html(h(WorkspaceSwitcher, { kit, bridge: fakeBridge({}, { paid: true }).bridge }));
      const words = text(out);
      expect(out).toContain(say('aria-label="Workspace: Personal"', 'aria-label="مساحة العمل: الشخصية"'));
      expect(words).toContain(say('Studio', 'Studio'));
      expect(words).toContain(say('Team', 'فريق'));
      for (const item of say('Join a workspace|New workspace|Workspace settings|Plan|Mute|Mute notifications|All notifications', 'الانضمام إلى مساحة عمل|مساحة عمل جديدة|إعدادات مساحة العمل|الباقة|الإشعارات|كتم الإشعارات|كل الإشعارات').split('|')) expect(words).toContain(item);
      expect(words).toContain('Pro');
      expect(words).not.toContain('Wedding');
      // one ✓, on the one showing
      expect(out.match(/M20 6 9 17l-5-5/g)?.length).toBe(1);
      // each workspace in the list is its name alone, with nothing before it (finding #75)
      const rows = [...out.matchAll(/<div role="menuitem">(.*?)<\/div>/g)].map((m) => m[1]!);
      const studioRow = rows.find((r) => r.includes('Studio'))!;
      expect(studioRow.startsWith('Studio')).toBe(true);
      expect(rows.find((r) => r.startsWith(say('Personal', 'الشخصية')))).toBeTruthy();
      expect(out).not.toMatch(/lb-ws-mark|<img/);
    });

    it(`${lang}: at the chats panel's top the switcher is a full-width button with only the name and a chevron down, the menu the same`, () => {
      setLocale(lang);
      resetWorkspacesUi(ITEMS);
      const out = html(h(WorkspaceSwitcher, { kit, bridge: fakeBridge({}, { paid: true }).bridge, layout: 'panel' }));
      expect(out).toContain('class="lb-ws lb-ws-panel"');
      expect(out).toContain('class="lb-ws-trigger lb-ws-panelbtn ab-press no-drag"');
      expect(out).toContain(say('aria-label="Workspace: Personal"', 'aria-label="مساحة العمل: الشخصية"'));
      // the name first, then a chevron pointing down (it does not mirror), and no icon at all for the workspace: not the
      // dots, not a coloured initial, not a logo (finding #75, the owner's word)
      const btn = out.slice(out.indexOf('lb-ws-panelbtn'), out.indexOf('</button>'));
      expect(btn).toMatch(new RegExp(`^lb-ws-panelbtn ab-press no-drag"><span class="lb-ws-name" dir="auto">${say('Personal', 'الشخصية')}</span><span class="lb-ws-dim"><svg`));
      expect(btn.match(/<svg/g)?.length).toBe(1);
      expect(btn).toContain('m6 9 6 6 6-6');
      expect(btn).not.toMatch(/lb-ws-mark|<img|<circle|aria-hidden="true" class="lb-ws/);
      expect(out).not.toContain('lb-ws-compact');
      for (const item of say('Studio|Join a workspace|New workspace|Workspace settings', 'Studio|الانضمام إلى مساحة عمل|مساحة عمل جديدة|إعدادات مساحة العمل').split('|')) expect(text(out)).toContain(item);
    });

    it(`${lang}: with the chats panel closed the switcher draws no button, and its dialogs still show`, () => {
      setLocale(lang);
      resetWorkspacesUi(ITEMS);
      const bridge = fakeBridge().bridge;
      expect(html(h(WorkspaceSwitcher, { kit, bridge, layout: 'hidden' }))).toBe('<div></div>');
      openJoin('K7QF-M2XR');
      const out = html(h(WorkspaceSwitcher, { kit, bridge, layout: 'hidden' }));
      expect(out).not.toContain('<button aria-label');
      expect(out).toContain('role="dialog"');
      expect(text(out)).toContain(say('Ask to join', 'طلب الانضمام'));
    });

    it(`${lang}: New workspace has the name, who uses it, and Upgrade without a paid plan; no mark to pick`, () => {
      setLocale(lang);
      resetWorkspacesUi(ITEMS);
      const out = html(h(NewWorkspaceDialog, { kit, bridge: fakeBridge().bridge, onClose: () => {} }));
      const words = text(out);
      for (const item of say('New workspace|Its own agents, memory, keys and rooms.|Name|Who uses it|Just me|Team|Create', 'مساحة عمل جديدة|لها وكلاؤها وذاكرتها ومفاتيحها وغرفها.|الاسم|من يستخدمها|أنا فقط|فريق|إنشاء').split('|')) expect(words).toContain(item);
      // no mark, colours, Shuffle or pattern to pick, and no preview tile (finding #75); a free mark is sent unseen
      for (const gone of say('Mark|Colour|Shuffle|Pattern', 'الشارة|اللون|عشوائي|النقش').split('|')) expect(words, gone).not.toContain(gone);
      expect(out).not.toMatch(/lb-ws-mark|lb-ws-preview|lb-ws-swatch|role="radiogroup" aria-label="(Colour|اللون)"/);
      // one close button: the dialog's ✕ (and Esc), no Cancel in the footer
      expect(words).not.toContain(say('Cancel', 'إلغاء'));
      expect(words).not.toMatch(/Business|Its own name/);
    });

    it(`${lang}: Join a workspace has its field, its line and Ask to join`, () => {
      setLocale(lang);
      resetWorkspacesUi(ITEMS);
      const out = html(h(JoinDialog, { kit, bridge: fakeBridge().bridge, onClose: () => {} }));
      expect(out).toContain(say('placeholder="labib.bot/j/… or K7QF-M2XR"', 'placeholder="labib.bot/j/… أو K7QF-M2XR"'));
      expect(text(out)).toContain(say('It opens beside Personal. Nothing moves between them.', 'تُفتح بجانب الشخصية، ولا ينتقل شيء بينهما.'));
      expect(text(out)).toContain(say('Ask to join', 'طلب الانضمام'));
      expect(text(out)).not.toContain(say('Cancel', 'إلغاء'));
      expect(out).toContain('value=""');
    });

    it(`${lang}: a join link opens Join a workspace with its code in the field, and closing forgets it`, () => {
      setLocale(lang);
      resetWorkspacesUi(ITEMS);
      openJoin('K7QF-M2XR');
      expect(workspacesUi()).toMatchObject({ dialog: 'join', joinCode: 'K7QF-M2XR' });
      const out = html(h(WorkspaceSwitcher, { kit, bridge: fakeBridge().bridge }));
      expect(out).toContain('value="K7QF-M2XR"');
      expect(out).toContain('dir="ltr"');
      openJoin();
      expect(workspacesUi()).toMatchObject({ dialog: 'join', joinCode: null });
    });

    it(`${lang}: Settings › Workspace on Personal: its kind, just you, mute, the archive and why it can’t be deleted`, () => {
      setLocale(lang);
      resetWorkspacesUi(ITEMS);
      const out = html(h(WorkspaceGeneral, { kit, bridge: fakeBridge().bridge }));
      const words = text(out);
      for (const item of say(
        'Name|Kind|Personal is the workspace Labib has always had.|Just you|Mute this workspace|Archived workspaces|Wedding|Restore|Danger zone|Personal can’t be deleted',
        'الاسم|النوع|مساحة العمل الأصلية في لبيب.|أنت فقط|كتم مساحة العمل هذه|مساحات العمل المؤرشفة|Wedding|استعادة|منطقة الخطر|لا يمكن حذف المساحة الشخصية',
      ).split('|')) expect(words, item).toContain(item);
      // no Mark group (no tile, colours, Shuffle or logo), and the archived rows and the nav heading are names alone (#75)
      for (const gone of say('Mark|Upload logo|Remove logo|Shuffle', 'الشارة|رفع شعار|إزالة الشعار|عشوائي').split('|')) expect(words, gone).not.toContain(gone);
      expect(out).not.toMatch(/lb-ws-mark|<img|type="file"/);
      expect(out).toContain('<span class="lb-ws-row-title"><bdi>Wedding</bdi></span>');
      expect(html(h(WorkspaceNavHeading, { bridge: fakeBridge().bridge }))).toBe(`<div><div class="lb-ws-nav-heading"><span dir="auto">${say('Personal', 'الشخصية')}</span></div></div>`);
      // Personal's Delete is there but off; no invite for a workspace that isn't a team's
      expect(out).toMatch(/<button disabled="">[^<]*(Delete workspace|حذف مساحة العمل)/);
      expect(words).not.toContain(say('Join requests', 'طلبات الانضمام'));
      expect(html(h(WorkspaceNavHeading, { bridge: fakeBridge().bridge }))).toContain(say('Personal', 'الشخصية'));
    });

    it(`${lang}: Settings › Workspace on a team, for its admin: members, the invite and the join requests`, () => {
      setLocale(lang);
      resetWorkspacesUi(ITEMS);
      const words = text(html(h(WorkspaceGeneral, { kit, bridge: fakeBridge({}, { onScreen: { cloud: true, team: 'team_acme' }, admin: true }).bridge })));
      for (const item of say('Team|3 people|Team members|Invite|Show the invite|Join requests|Accepting someone adds a seat', 'فريق|3 أشخاص|أعضاء الفريق|الدعوة|إظهار الدعوة|طلبات الانضمام|قبول أي شخص يضيف مقعدا').split('|')) expect(words, item).toContain(item);
      // a member who isn't an admin sees neither
      const member = text(html(h(WorkspaceGeneral, { kit, bridge: fakeBridge({}, { onScreen: { cloud: true, team: 'team_acme' } }).bridge })));
      expect(member).not.toContain(say('Show the invite', 'إظهار الدعوة'));
    });

    it(`${lang}: the switching moment names where it goes`, () => {
      setLocale(lang);
      const out = html(h(SwitchingMoment, { kit, name: 'Studio' }));
      const words = text(out);
      expect(out).not.toMatch(/lb-ws-mark|<img/);
      expect(words).toContain(say('Switching to Studio…', 'يجري الانتقال إلى Studio…'));
      expect(words).toContain(say('your phones follow', 'وتتبعه جوالاتك'));
    });
  }

  it('names Personal in the interface’s word until it is renamed', () => {
    setLocale('ar');
    expect(workspaceName(personal)).toBe('الشخصية');
    expect(workspaceName({ ...personal, name: 'Home' })).toBe('Home');
  });
});
