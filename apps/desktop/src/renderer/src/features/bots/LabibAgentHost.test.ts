/**
 * LABIB: Labib's own agent in the window (the owner, item 49): the bot whose id the computer gives as
 * `system.officeManagerId` wears Labib's mark beside its name in the sidebar's list and tiles, the chat's header and
 * hero, and the Marketplace's own agents, and its name in the hero is text, not a field. No other bot wears it, a bot
 * named Labib included, and with no Office manager (a cloud computer) none does.
 */
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Bot, Thread } from '@appubot/protocol';

// the server render reads the store's first state: here it reads the state the test sets
vi.mock('../../lib/store', async (orig) => {
  const real = await orig<typeof import('../../lib/store')>();
  return { ...real, useStore: Object.assign(<T,>(sel: (s: ReturnType<typeof real.getState>) => T): T => sel(real.getState()), real.useStore) };
});

describe('Labib’s own agent in the window', async () => {
  beforeAll(() => { (globalThis as { window?: unknown }).window ??= { addEventListener() {}, removeEventListener() {} }; });
  (await import('@labib/ui/i18n')).installTranslations();
  const { getState, setState } = await import('../../lib/store');
  const { Sidebar } = await import('../../components/layout/Sidebar');
  const { ChatHeader } = await import('../chat/ChatHeader');
  const { BotHero } = await import('./BotHero');
  const { MarketAgents } = await import('../apps/MarketAgents');
  const base = { emoji: '🤖', color: '#0E7C66', shape: 'hex', job: '', instructions: '', providerId: 'claude-code', effort: 'medium', fast: false, computerUse: false, autoApprove: 'safe', appsOff: [], chief: false, createdAt: 1, updatedAt: 1 };
  const labib = { ...base, id: 'bot_office', slug: 'office-manager', name: 'Labib', workspace: '/w/office-manager', pinned: true } as unknown as Bot;
  const assistant = { ...base, id: 'bot_first', slug: 'labib', name: 'Assistant', workspace: '/w/labib', pinned: false } as unknown as Bot;
  const namedLabib = { ...base, id: 'bot_other', slug: 'other', name: 'Labib', workspace: '/w/other', pinned: false } as unknown as Bot;
  const thread = (b: Bot) => ({ id: `t_${b.id}`, botId: b.id, title: 'x', status: 'idle' } as unknown as Thread);
  const badges = (html: string) => html.match(/class="lb-agent-badge"/g)?.length ?? 0;
  const html = (el: Parameters<typeof renderToStaticMarkup>[0]) => renderToStaticMarkup(el);

  beforeEach(() => {
    setState({ bots: [assistant, namedLabib, labib], threads: [], system: { ...(getState().system ?? {}), officeManagerId: 'bot_office' } as never });
  });

  it('wears the badge in the sidebar, once, beside its own name: not beside a bot the person named Labib', () => {
    const out = html(createElement(Sidebar));
    expect(badges(out)).toBe(1);
    expect(out).toMatch(/>Labib<\/span><span class="lb-agent-badge"[^>]*aria-label="Labib’s own agent, the Office manager"/);
  });

  it('wears it in the chat header and the hero, where its name is text, not a field', () => {
    expect(badges(html(createElement(ChatHeader, { bot: labib, thread: thread(labib) })))).toBe(1);
    expect(badges(html(createElement(ChatHeader, { bot: namedLabib, thread: thread(namedLabib) })))).toBe(0);
    const hero = html(createElement(BotHero, { bot: labib, working: false }));
    expect(badges(hero)).toBe(1);
    expect(hero).toContain('title="This is Labib’s own agent: its name stays as it is."');
    expect(hero).not.toMatch(/aria-label="Name: Labib"/);
    const other = html(createElement(BotHero, { bot: namedLabib, working: false }));
    expect(badges(other)).toBe(0);
    expect(other).toMatch(/<button[^>]*>.*Labib/);
  });

  it('wears it among the Marketplace’s own agents', () => {
    expect(badges(html(createElement(MarketAgents)))).toBe(1);
  });

  it('with no Office manager (a cloud computer), no bot wears it', () => {
    setState({ system: { ...(getState().system ?? {}), officeManagerId: undefined } as never });
    expect(badges(html(createElement(Sidebar)))).toBe(0);
    expect(badges(html(createElement(BotHero, { bot: labib, working: false })))).toBe(0);
  });
});
