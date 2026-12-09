/**
 * LABIB (wave 5): the chat's tabs per agent (lib/chatTabs.ts). Home has no entry and can't close; a tab opens once,
 * after the others, and comes back to screen when opened again; closing one closes the tab only and shows its
 * neighbour; each agent keeps its own; a thread made here takes the computer's id; Home never shows a thread open as a
 * tab; and what is kept on this device reads back the same (wave 4's Conversation tab read in once).
 */
import { describe, expect, it } from 'vitest';
import type { Thread } from '@appubot/protocol';
import {
  CHAT_TABS_KEY, VOICE, closeTab, dropThreadTabs, hasTab, homeThreadOf, openTab, readKept, renameTab, showHome, showTab, tabsOf,
  writeKept, type ChatTabs,
} from './chatTabs';

type T = Pick<Thread, 'id' | 'botId' | 'source' | 'createdAt' | 'lastActiveAt'> & { voice?: boolean };
const th = (id: string, botId: string, lastActiveAt: number, extra: Partial<T> = {}): T => ({ id, botId, source: 'desktop', createdAt: lastActiveAt, lastActiveAt, ...extra });

describe("an agent's tabs", () => {
  it('opens a tab after the others and puts it on screen; opened again, it comes back rather than twice', () => {
    let s: ChatTabs = {};
    s = openTab(s, 'a', 't1');
    s = openTab(s, 'a', 't2');
    expect(tabsOf(s, 'a')).toEqual({ open: ['t1', 't2'], on: 't2' });
    s = openTab(s, 'a', 't1');
    expect(tabsOf(s, 'a')).toEqual({ open: ['t1', 't2'], on: 't1' });
    // nothing changed: the same map (the store keeps its state as is)
    expect(openTab(s, 'a', 't1')).toBe(s);
  });

  it("has no entry for Home, so Home can't close; Home on screen leaves the tabs open", () => {
    let s = openTab({}, 'a', 't1');
    expect(closeTab(s, 'a', 'home')).toBe(s);
    s = showHome(s, 'a');
    expect(tabsOf(s, 'a')).toEqual({ open: ['t1'], on: null });
    expect(showTab(s, 'a', 't1')).toEqual({ a: { open: ['t1'], on: 't1' } });
    // a tab that isn't open isn't shown
    expect(showTab(s, 'a', 'nope')).toBe(s);
  });

  it('closes the tab only, and shows the one after it, else the one before, else Home', () => {
    let s: ChatTabs = {};
    for (const id of ['t1', 't2', 't3']) s = openTab(s, 'a', id);
    s = showTab(s, 'a', 't2');
    s = closeTab(s, 'a', 't2');
    expect(tabsOf(s, 'a')).toEqual({ open: ['t1', 't3'], on: 't3' });
    s = closeTab(s, 'a', 't3');
    expect(tabsOf(s, 'a')).toEqual({ open: ['t1'], on: 't1' });
    // a tab not on screen closes without moving the one that is
    s = openTab(openTab(s, 'a', 't4'), 'a', 't1');
    expect(tabsOf(closeTab(s, 'a', 't4'), 'a')).toEqual({ open: ['t1'], on: 't1' });
    s = closeTab(closeTab(s, 'a', 't4'), 'a', 't1');
    expect(tabsOf(s, 'a')).toEqual({ open: [], on: null });
    expect(s).toEqual({});
  });

  it('keeps each agent its own tabs and the one on screen', () => {
    let s = openTab(openTab({}, 'a', 'ta1'), 'a', 'ta2');
    s = openTab(s, 'b', 'tb1');
    s = showHome(s, 'b');
    expect(tabsOf(s, 'a')).toEqual({ open: ['ta1', 'ta2'], on: 'ta2' });
    expect(tabsOf(s, 'b')).toEqual({ open: ['tb1'], on: null });
    expect(hasTab(s, 'a', 'tb1')).toBe(false);
    expect(tabsOf(closeTab(s, 'b', 'tb1'), 'a')).toBe(tabsOf(s, 'a'));
  });

  it('has the Conversation tab among them, opened and closed like the others', () => {
    let s = openTab(openTab({}, 'a', 't1'), 'a', VOICE);
    expect(tabsOf(s, 'a')).toEqual({ open: ['t1', VOICE], on: VOICE });
    s = closeTab(s, 'a', VOICE);
    expect(tabsOf(s, 'a')).toEqual({ open: ['t1'], on: 't1' });
  });

  it("drops a thread that's gone from every agent's tabs", () => {
    const s = openTab(openTab(openTab({}, 'a', 't1'), 'a', 't2'), 'b', 't1');
    const after = dropThreadTabs(s, 't1');
    expect(after).toEqual({ a: { open: ['t2'], on: 't2' } });
  });

  it("gives a thread made here the computer's id, and shows Home where the computer gave back Home's own", () => {
    let s = openTab(openTab({}, 'a', 't1'), 'a', 'local:1');
    expect(renameTab(s, 'a', 'local:1', 't9', 'home1')).toEqual({ a: { open: ['t1', 't9'], on: 't9' } });
    // already open as a tab: one tab, on screen
    expect(renameTab(s, 'a', 'local:1', 't1', 'home1')).toEqual({ a: { open: ['t1'], on: 't1' } });
    // the computer handed back Home's empty chat: no tab for it, Home on screen
    expect(renameTab(s, 'a', 'local:1', 'home1', 'home1')).toEqual({ a: { open: ['t1'], on: null } });
    s = {};
    expect(renameTab(s, 'a', 'local:1', 't9', null)).toBe(s);
  });
});

describe("Home's thread", () => {
  const threads = [th('t1', 'a', 10), th('t2', 'a', 30), th('t3', 'a', 20), th('v', 'a', 0, { voice: true }), th('g', 'a', 50, { source: 'group' }), th('x', 'b', 99)];

  it("is the agent's pick, else its current chat; never its voice conversation, a team's thread or another agent's", () => {
    expect(homeThreadOf(threads, 'a', undefined, { open: [], on: null })).toBe('t2');
    expect(homeThreadOf(threads, 'a', 't1', { open: [], on: null })).toBe('t1');
    expect(homeThreadOf(threads, 'a', 'v', { open: [], on: null })).toBe('t2');
    expect(homeThreadOf(threads, 'a', 'x', { open: [], on: null })).toBe('t2');
    expect(homeThreadOf(threads, 'c', undefined, { open: [], on: null })).toBeNull();
  });

  it('is never a thread open as a tab, so Home and a tab never show the same one', () => {
    // the newest chat is a tab's (the person talked there last): Home keeps to the others
    expect(homeThreadOf(threads, 'a', undefined, { open: ['t2'], on: 't2' })).toBe('t3');
    expect(homeThreadOf(threads, 'a', 't2', { open: ['t2'], on: null })).toBe('t3');
    expect(homeThreadOf(threads, 'a', undefined, { open: ['t1', 't2', 't3'], on: null })).toBeNull();
  });
});

describe('kept on this device', () => {
  it('reads back the same tabs, the one on screen and Home’s thread after a restart', () => {
    let tabs = openTab(openTab({}, 'a', 't1'), 'a', VOICE);
    tabs = openTab(showHome(openTab(tabs, 'b', 'tb1'), 'b'), 'a', 't1');
    const picks = { a: 'home-a', c: 'home-c' };
    const back = readKept(writeKept(tabs, picks), null);
    expect(back.tabs).toEqual(tabs);
    expect(back.picks).toEqual(picks);
  });

  it("keeps nothing the computer hasn't made yet", () => {
    const tabs = openTab(openTab({}, 'a', 't1'), 'a', 'local:9');
    const back = readKept(writeKept(tabs, { a: 'local:8' }), null);
    expect(back.tabs).toEqual({ a: { open: ['t1'], on: null } });
    expect(back.picks).toEqual({});
  });

  it("reads wave 4's Conversation tab in once, and anything broken as nothing", () => {
    expect(readKept(null, JSON.stringify({ a: 'shown', b: 'open', c: 'weird' })).tabs).toEqual({ a: { open: [VOICE], on: VOICE }, b: { open: [VOICE], on: null } });
    // once the new key is written the old one isn't read again
    expect(readKept('{}', JSON.stringify({ a: 'shown' })).tabs).toEqual({});
    expect(readKept('not json', null)).toEqual({ tabs: {}, picks: {} });
    expect(readKept(JSON.stringify({ a: { open: [1, 't1', 't1'], on: 'zz' }, b: null }), null).tabs).toEqual({ a: { open: ['t1'], on: null } });
    expect(CHAT_TABS_KEY).toBe('labib:chatTabs:v1');
  });
});
