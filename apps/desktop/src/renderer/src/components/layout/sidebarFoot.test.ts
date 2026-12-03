/**
 * The sidebar's foot (2026-11-27): who is signed in at the left, their picture and name, with Settings
 * and Account in its menu; the computer picker and a round Connect apps button at the right. The top strip keeps only
 * search and +. LABIB: all of these now sit on the icon rail at the sidebar's start (@labib/ui/rail): search, + and Hire a
 * team at its top, the computer picker, the Marketplace and the avatar at its foot.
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

  // LABIB: the icon rail (the owner's reference, 2026-12-01): Labib's mark, then the panel toggle, chats (#76), search, +, Hire a team and My tasks at
  // its top (findings #72, #73); the computer picker, the Marketplace and the avatar last at its foot, under a short line; the
  // list's own top strip has only the workspace button (none here: no workspaces in this test)
  it('puts Labib\'s mark, the panel toggle, chats, search, +, Hire a team and My tasks at the rail\'s top, and the computer, the Marketplace and the avatar at its foot', () => {
    Object.assign(cloudState, { view: mockCloudView('running'), supported: true });
    // LABIB: the sidebar's buttons moved to the icon rail
    const html = render();
    const railEnd = html.indexOf('</nav>');
    const [top, foot] = html.slice(0, railEnd).split('lb-rail-space');
    expect(top!.match(/<button/g)?.length).toBe(6); // LABIB: the panel toggle and Chats first (findings #72, #73, #76), My tasks («مهامي») after Hire a team
    expect(top).toMatch(/class="lb-rail-mark"><img src="data:image\/svg\+xml;[^"]*" [^>]*alt="Labib"/); // LABIB: Labib's mark (the theme's markSvg), not the workspace's
    const order = [...top!.matchAll(/<button[^>]*aria-label="([^"]*)"/g)].map((m) => m[1]);
    expect(order.slice(0, 3)).toEqual(['Hide chats', 'Chats', 'Search']); // LABIB: the panel toggle under the mark, then Chats (#76)
    expect(top).toContain('aria-label="Search"');
    expect(top).toMatch(/aria-label="(Hire a team|labib\.hire\.open)"/);
    expect(top).toMatch(/aria-label="(My tasks|labib\.tasks\.rail)[^"]*"/); // LABIB: My tasks, its badge's count in its name
    expect(foot).toContain('lb-rail-line');
    const labels = [...foot!.matchAll(/<button[^>]*aria-label="([^"]*)"/g)].map((m) => m[1]);
    expect(labels).toEqual([expect.stringMatching(/^Computer: /), 'Marketplace', expect.stringMatching(/, Settings$/)]);
    const list = html.slice(railEnd).split('<nav')[0]!;
    expect(list).not.toContain('<button');
    expect(list).toContain('lb-rail-panelbar'); // LABIB: the workspace button's place (findings #72, #73)
  });

  // LABIB: the chats icon closes the chats panel (finding #73): the rail alone, the chat takes the rest of the window
  it('closes the chats panel from the rail, leaving the rail alone, and opens it again', async () => {
    Object.assign(cloudState, { view: mockCloudView('running'), supported: true });
    const { setChatsPanelOpen } = await import('@labib/ui/rail');
    setChatsPanelOpen(false);
    try {
      const html = render();
      expect(html).toContain('<aside class="relative flex h-full shrink-0" style="width:60px">');
      expect(html).not.toContain('id="lb-chats-panel"');
      expect(html).not.toContain('aria-label="Bots"');
      expect(html).not.toContain('role="separator"'); // no resize handle
      expect(html).toContain('aria-label="Show chats"');
    } finally {
      setChatsPanelOpen(true);
    }
    const html = render();
    expect(html).toContain('id="lb-chats-panel"');
    expect(html).toContain('aria-label="Hide chats"');
  });
});
