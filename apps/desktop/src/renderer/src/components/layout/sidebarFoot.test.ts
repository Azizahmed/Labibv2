/**
 * The sidebar's foot (2026-11-27): who is signed in at the left, their picture and name, with Settings
 * and Account in its menu; the computer picker and a round Connect apps button at the right. The top strip keeps only
 * search and +. LABIB: all of these now sit on the icon rail at the sidebar's start (@labib/ui/rail): the computer picker,
 * the Marketplace and the avatar at its foot; search, + and Hire a team are in the + menu beside the workspace switcher
 * (the owner's mock, 2026-12-04).
 */
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeAll, describe, expect, it, vi } from 'vitest';

const cloudState: { view: unknown; supported: boolean; loading: boolean; busy: Record<string, true> } = { view: null, supported: true, loading: false, busy: {} };
vi.mock('../../features/cloud/cloudAccount', async (orig) => {
  const real = await orig<typeof import('../../features/cloud/cloudAccount')>();
  const useCloud = Object.assign(<T,>(sel: (s: typeof cloudState) => T): T => sel(cloudState), {
    getState: () => cloudState, setState: (p: Partial<typeof cloudState>) => Object.assign(cloudState, p), subscribe: () => () => {},
  });
  return { ...real, useCloud };
});

describe('sidebar foot', async () => {
  beforeAll(() => { (globalThis as { window?: unknown }).window ??= { addEventListener() {}, removeEventListener() {} }; });
  // LABIB: Labib's strings (the round button is the Marketplace)
  (await import('@labib/ui/i18n')).installTranslations();
  const { mockCloudView } = await import('../../dev/mockCloud');
  const { Sidebar } = await import('./Sidebar');
  const render = () => renderToStaticMarkup(createElement(Sidebar));

  it('shows the signed-in person, a round Connect apps button and no gear of its own', () => {
    const view = mockCloudView('running');
    Object.assign(cloudState, { view, supported: true });
    const html = render();
    const who = view.account?.name ?? view.account?.email;
    expect(who).toBeTruthy();
    expect(html).toContain(`aria-label="${who}, Settings"`);
    expect(html).toContain('aria-label="Marketplace"'); // LABIB: Connect apps is the Marketplace
    expect(html).not.toMatch(/<span class="truncate">Marketplace<\/span>/);
  });

  it('says Settings where nobody is signed in', () => {
    Object.assign(cloudState, { view: mockCloudView('signed-out'), supported: true });
    expect(render()).toContain('aria-label="Settings"');
  });

  // LABIB: the icon rail (the owner's reference, 2026-12-01; slimmer in the owner's mock, 2026-12-04): Labib's mark, then
  // Chats (#76), My tasks and the Marketplace, the pages and the computer picker (2026-12-14); Usage, Settings and the
  // avatar last at its foot, under a short line. The panel toggle is in the conversation's bar (ChatHeader, 2026-12-14). Search, New agent and Hire a team left the rail for the + menu beside the
  // workspace button at the list's top (no workspace button here: no workspaces in this test)
  it('puts Labib\'s mark, Chats, My tasks, the Marketplace, the pages and the computer at the rail\'s top, Usage, Settings and the avatar at its foot, and the + at the list\'s top', () => {
    Object.assign(cloudState, { view: mockCloudView('running'), supported: true });
    // LABIB: the sidebar's buttons moved to the icon rail
    const html = render();
    const railEnd = html.indexOf('</nav>');
    const [top, foot] = html.slice(0, railEnd).split('lb-rail-space');
    expect(top).toMatch(/class="lb-rail-mark"><img src="data:image\/svg\+xml;[^"]*" [^>]*alt="Labib"/); // LABIB: Labib's mark (the light one, then the dark), not the workspace's
    const order = [...top!.matchAll(/<button[^>]*aria-label="([^"]*)"/g)].map((m) => m[1]);
    // LABIB: the order since 2026-12-14 (Planning took Routines' place; Pages since 2026-12-19); usage, Settings and the avatar at the foot
    expect(order).toEqual(['Chats', expect.stringMatching(/^My tasks/), 'Marketplace', 'Dashboard', 'Library', 'Pages', 'Planning', 'Workflows', expect.stringMatching(/^Computer: /)]); // LABIB: My tasks («مهامي»), its badge's count in its name
    expect(top).not.toMatch(/aria-label="(Search|New bot|New agent|Add a team)"/);
    expect(foot).toContain('lb-rail-line');
    const labels = [...foot!.matchAll(/<button[^>]*aria-label="([^"]*)"/g)].map((m) => m[1]);
    // LABIB: Usage under the Marketplace, above the avatar (item 49)
    expect(labels).toEqual(['Usage', 'Settings', expect.stringMatching(/, Settings$/)]);
    const list = html.slice(railEnd).split('<nav')[0]!;
    expect(list).toContain('lb-rail-panelbar'); // LABIB: the workspace button's place (findings #72, #73)
    // LABIB: the + beside it, its only button: a menu button, closed
    const buttons = [...list.matchAll(/<button[^>]*>/g)].map((m) => m[0]);
    expect(buttons).toHaveLength(1);
    expect(buttons[0]).toContain('aria-label="Search and add"');
    expect(buttons[0]).toContain('aria-haspopup="menu"');
    expect(buttons[0]).toContain('aria-expanded="false"');
    expect(buttons[0]).toContain('class="lb-rail-plus');
  });

  // LABIB: the computer picker's dot is the computer's status (wave 2 item 8), not the blue dot that was always there
  it('marks the computer picker with a status dot, green while connected and gray otherwise, and says so in its name', async () => {
    Object.assign(cloudState, { view: mockCloudView('running'), supported: true });
    const { useStore } = await import('../../lib/store');
    // a static render reads the store's first state
    const first = useStore.getInitialState();
    const was = first.conn;
    try {
      Object.assign(first, { conn: 'connected' });
      let picker = /<button[^>]*data-computer-menu=""[^>]*>[\s\S]*?<\/button>/.exec(render())![0];
      expect(picker).toContain('data-computer-dot="on"');
      expect(picker).toMatch(/aria-label="Computer: [^"]*\. Running and connected"/);
      expect(picker).toContain('bg-success');
      expect(picker).not.toContain('bg-unread');
      Object.assign(first, { conn: 'reconnecting' });
      picker = /<button[^>]*data-computer-menu=""[^>]*>[\s\S]*?<\/button>/.exec(render())![0];
      expect(picker).toContain('data-computer-dot="off"');
      expect(picker).toMatch(/aria-label="Computer: [^"]*\. Not connected"/);
      expect(picker).not.toContain('bg-success');
    } finally {
      Object.assign(first, { conn: was });
    }
  });

  // LABIB: under each agent's name its role line, in place of its last message (wave 2 item 3, the owner's decision)
  it('shows each agent\'s role line under its name, not its last message, and the start of its job until it has one', async () => {
    Object.assign(cloudState, { view: mockCloudView('running'), supported: true });
    const { useStore } = await import('../../lib/store');
    const { BotSchema, ThreadSchema, GroupSchema } = await import('@appubot/protocol');
    const first = useStore.getInitialState();
    const was = { bots: first.bots, threads: first.threads, groups: first.groups };
    const now = Date.now();
    const bot = (id: string, name: string, extra: object) => BotSchema.parse({ id, slug: id, name, workspace: `/w/${id}`, providerId: 'claude-code', createdAt: now, updatedAt: now, ...extra });
    // the list goes by when each was made (chat-core `byPlace`): Sara first
    const sara = bot('bot_sara', 'Sara', { role: 'SEO writer', job: 'Writes the blog', createdAt: now - 1 });
    const omar = bot('bot_omar', 'Omar', { job: 'Collects the NDI documents for every domain and checks them' });
    const thread = (id: string, botId: string) => ThreadSchema.parse({ id, botId, title: 'Chat', providerId: 'claude-code', cwd: '/w', status: 'idle', source: 'desktop', lastMessagePreview: 'The last thing it said', createdAt: now, updatedAt: now });
    const team = GroupSchema.parse({ id: 'grp_c', name: 'Customer care', role: 'Answers customers', botIds: [sara.id, omar.id], lastMessagePreview: 'Samira: the last room message', createdAt: now, updatedAt: now });
    try {
      Object.assign(first, { bots: [sara, omar], threads: [thread('t_s', sara.id), thread('t_o', omar.id)], groups: [team] });
      const lines = [...render().matchAll(/<span dir="auto" data-role-line=""[^>]*>([^<]*)<\/span>/g)].map((m) => m[1]);
      expect(lines).toEqual(['SEO writer', 'Collects the NDI documents for…', 'Answers customers']);
      expect(render()).not.toContain('The last thing it said');
      expect(render()).not.toContain('the last room message');
    } finally {
      Object.assign(first, was);
    }
  });

  // LABIB: closing the chats panel (finding #73) leaves the rail alone, the chat takes the rest of the window. Its button
  // («Hide chats», «Show chats»: @labib/ui rail.test.tsx) is in the conversation's bar since 2026-12-14
  it('leaves the rail alone while the chats panel is closed, its button in the conversation\'s bar, and shows it again', async () => {
    Object.assign(cloudState, { view: mockCloudView('running'), supported: true });
    const { setChatsPanelOpen } = await import('@labib/ui/rail');
    setChatsPanelOpen(false);
    try {
      const html = render();
      expect(html).toContain('<aside class="relative flex h-full shrink-0" style="width:60px">');
      expect(html).not.toContain('id="lb-chats-panel"');
      expect(html).not.toContain('aria-label="Bots"');
      expect(html).not.toContain('role="separator"'); // no resize handle
      expect(html).not.toContain('aria-label="Show chats"');
    } finally {
      setChatsPanelOpen(true);
    }
    const html = render();
    expect(html).toContain('id="lb-chats-panel"');
    expect(html).not.toContain('aria-label="Hide chats"');
    // an agent's conversation and a team's room both have it, naming this panel
    const { readFileSync } = await import('node:fs');
    for (const bar of ['../../features/chat/ChatHeader.tsx', '../../features/groups/GroupView.tsx']) {
      expect(readFileSync(new URL(bar, import.meta.url), 'utf8'), bar).toMatch(/<PanelToggleButton [^>]*controls="lb-chats-panel"/);
    }
  });
});
