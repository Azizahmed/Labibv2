/**
 * An agent in the person's tabs: who is asked what, what the person sees, and how it ends. Requests arrive as the
 * computer sends them (`tabs.request`); the page is a real document under the real page steps.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import type { Bot } from '@appubot/protocol';
import { holdDownload } from '../src/background/downloads';
import { Debug } from '../src/background/debug';
import { Gate, hostPattern } from '../src/background/gate';
import { Sharing } from '../src/background/sharing';
import type { SharedRecord } from '../src/background/storage';
import type { AskAnswer } from '../src/shared/types';
import { tick, useChrome, type FakeChrome, type FakeTab } from './fakeChrome';

const SHOP = 'https://shop.example';
const bot = { id: 'b1', name: 'Dana', job: '', avatar: {} } as unknown as Bot;
let c: FakeChrome, gate: Gate, sharing: Sharing, saved: SharedRecord[], synced: any[], results: any[], clock: number, lang: 'en' | 'ar', keep: boolean, online: boolean, everywhere: boolean, debug: Debug, browsers: any[], computer: 'new' | 'before' | 'unaware';
let n = 0;

function make(records: SharedRecord[] = [], sites: { site: string; at: number }[] = []) {
  gate = new Gate({ onChange: () => undefined, save: () => undefined, reachable: (s) => chrome.permissions.contains({ origins: [hostPattern(s)] }), all: () => everywhere }, sites);
  debug = new Debug({ cancelled: (id) => { void sharing.stop(id); }, pointer: (...a) => sharing.pointer(...a), pause: () => tick() });
  sharing = new Sharing({
    gate, debug, connected: () => online, bot: (id) => (id === 'b1' ? bot : undefined), thread: () => undefined, lang: () => lang, keepDefault: () => keep, save: (r) => { saved = structuredClone(r); }, onChange: () => undefined, pause: () => tick(), now: () => clock,
    call: async (m, p: any) => { if (computer === 'unaware') throw Object.assign(new Error(`Unknown method ${m}`), { code: 'unknown_method' }); if (m === 'tabs.sync') { const { browsers: b, ...rest } = structuredClone(p); browsers = b; synced.push(rest); return computer === 'new' ? { opens: true, tabs: [] } : { tabs: [] }; } results.push(structuredClone(p)); return { ok: true }; },
  }, records);
  c.heard = { updated: (...a) => sharing.onUpdated(...a), removed: (id) => sharing.onRemoved(id) };
}
beforeEach(() => { c = useChrome(); synced = []; results = []; saved = []; clock = 1_000_000; lang = 'en'; keep = false; online = true; everywhere = false; browsers = []; computer = 'new'; make(); });

/** the agent asks for something; the answer the computer gets */
function ask(tab: FakeTab, request: any, o: { botId?: string; threadId?: string } = {}) {
  const id = `r${++n}`;
  const done = sharing.handle({ id, deviceId: 'd', tabId: tab.id, botId: 'b1', threadId: 't1', request, ...o } as never);
  return { id, done: done.then(() => results.find((r) => r.id === id)) as Promise<any> };
}
/** the person's press in the panel: Chrome's own question first, for a site */
async function answer(a: AskAnswer, grant = true) {
  for (let i = 0; i < 200 && !gate.asks.length; i++) await tick(2);
  const q = gate.asks[0]!;
  if (!q) throw new Error('nothing was asked');
  if (q.kind === 'site' && a !== 'deny' && grant) c.granted.add(hostPattern(q.site));
  await gate.answer(q.id, a);
  return q;
}
const quiet = async () => { await tick(15); expect(gate.asks).toEqual([]); };
const read = { op: 'read', maxChars: 4000, maxItems: 50 };
async function shared(url = `${SHOP}/tea`, html = '<h1>Tea</h1><p>Green tea, 12 riyals</p><button>Add to basket</button>', o: Partial<FakeTab> = {}) { const tab = c.open(url, html, o); await sharing.share([tab.id], 'b1', 't1'); return tab; }
/** read once with a yes, and find an element in what came back */
async function opened(tab: FakeTab, a: AskAnswer = 'once') { const r = ask(tab, read); await answer(a); const v = (await r.done).value; return { token: v.token, ref: (name: string) => v.items.find((i: any) => i.name.includes(name) || i.role === name).ref as string, value: v }; }
const act = (page: { token: string; ref(n: string): string }, name: string, o: any = { kind: 'click' }) => ({ op: 'act', site: SHOP, action: { ref: page.ref(name), token: page.token, ...o } });

describe('a site nobody allowed yet', () => {
  it('is asked about before anything is read; until then the computer hears its name alone', async () => {
    const tab = await shared(`${SHOP}/tea?session=secret`, '<p>Hello</p>', { title: 'My private basket' });
    expect(synced.at(-1).tabs).toEqual([{ tabId: tab.id, botId: 'b1', threadId: 't1', url: SHOP, title: '', tools: [] }]);
    const r = ask(tab, read);
    await tick(10);
    expect(results).toEqual([]); expect(tab.files).toEqual([]);
    expect(gate.asks[0]).toMatchObject({ kind: 'site', site: SHOP, botName: 'Dana', tabId: tab.id });
    await answer('once');
    expect((await r.done).value.text).toContain('Hello');
    expect(synced.at(-1).tabs[0]).toMatchObject({ title: 'My private basket' });
    // the yes holds for the rest of this sharing
    expect((await ask(tab, read).done).ok).toBe(true);
    await quiet();
  });
  it('Deny: nothing is read, and the agent is not to ask again', async () => {
    const tab = await shared();
    const r = ask(tab, read);
    await answer('deny');
    expect(await r.done).toMatchObject({ ok: false, error: expect.stringContaining('did not allow') });
    expect((await ask(tab, read).done).ok).toBe(false);
    await quiet();
    expect(tab.files).toEqual([]);
  });
  it('a yes without the browser’s own is none', async () => {
    const tab = await shared();
    const r = ask(tab, read);
    await tick(10);
    await expect(answer('once', false)).rejects.toMatchObject({ code: 'site_blocked' });
    expect(gate.asks).toHaveLength(1); expect(results).toEqual([]);
    await answer('deny'); await r.done;
  });
  it('Always is for that site alone, for every sharing after, until it is taken back', async () => {
    const tab = await shared();
    await opened(tab, 'always');
    expect(gate.sites).toMatchObject([{ site: SHOP }]);
    await sharing.stop();
    const again = await shared();
    expect((await ask(again, read).done).ok).toBe(true); await quiet();
    const other = await shared('https://bank.example/');
    const r = ask(other, read); expect((await answer('deny')).site).toBe('https://bank.example'); await r.done;
    gate.forget(SHOP);
    const third = ask(again, read);
    // the sharing had no yes of its own
    expect((await answer('deny')).site).toBe(SHOP); expect((await third.done).ok).toBe(false);
  });
  it('is asked about again when the tab moves to it', async () => {
    const tab = await shared();
    const page = await opened(tab);
    c.navigate(tab, 'https://pay.example/', '<p>Pay</p>');
    expect(await ask(tab, act(page, 'Add')).done).toMatchObject({ ok: false, error: expect.stringContaining('moved to another site') });
    const r = ask(tab, read);
    expect((await answer('deny')).site).toBe('https://pay.example'); expect((await r.done).ok).toBe(false);
    await tick(150); expect(synced.at(-1).tabs[0]).toMatchObject({ url: 'https://pay.example', title: '' });
  });
  it('and before a tab is sent there', async () => {
    const tab = await shared(); await opened(tab);
    const r = ask(tab, { op: 'go', url: 'https://news.example/today' });
    await tick(10); expect(tab.url).toBe(`${SHOP}/tea`);
    await answer('once'); expect((await r.done).ok).toBe(true); expect(tab.url).toBe('https://news.example/today');
  });
});

describe('who may ask at all', () => {
  it('only the agent the tab was shared with, in that chat', async () => {
    const tab = await shared();
    expect((await ask(tab, read, { botId: 'b2' }).done).ok).toBe(false);
    expect((await ask(tab, read, { threadId: 't2' }).done).ok).toBe(false);
    const own = c.open('https://mail.example/', '<p>Mail</p>');
    expect((await ask(own, read).done).ok).toBe(false);
    await quiet(); expect(own.files).toEqual([]);
  });
});

describe('steps the person decides each time, on a site always allowed too', () => {
  const FORM = '<form><label for="e">Email</label><input id="e" type="email"><label for="p">Password</label><input id="p" type="password"><button>Next</button></form><button>Pay now</button><a href="/files/report.pdf">Report</a><button>Add to basket</button>';
  let tab: FakeTab, page: Awaited<ReturnType<typeof opened>>;
  beforeEach(async () => { tab = await shared(`${SHOP}/in`, FORM); page = await opened(tab, 'always'); });
  const value = (id: string) => (tab.dom.document.getElementById(id) as any).value;

  it.each([['Password', { kind: 'type', text: 'hunter2' }, 'password'], ['Next', { kind: 'click' }, 'sign-in'], ['Pay now', { kind: 'click' }, 'payment'], ['Report', { kind: 'click' }, 'download']])('%s', async (name, action, what) => {
    const r = ask(tab, act(page, name, action));
    await tick(15);
    expect(gate.asks[0]).toMatchObject({ kind: 'sensitive', what, site: SHOP });
    expect(value('p')).toBe(''); expect(tab.dom.trustedClicks).toBe(0);
    // Always is no answer to it
    await expect(gate.answer(gate.asks[0]!.id, 'always')).rejects.toMatchObject({ code: 'bad_answer' });
    await answer('deny');
    expect(await r.done).toMatchObject({ ok: false }); expect(value('p')).toBe(''); expect(tab.dom.trustedClicks).toBe(0);
    // and a no, or a yes, is for that one time
    const next = ask(tab, act(page, name, action));
    await answer('once'); expect((await next.done).ok).toBe(true);
    const third = ask(tab, act(page, name, action)); expect((await answer('deny')).kind).toBe('sensitive'); await third.done;
  });
  it('the password itself never reaches the computer', async () => { const r = ask(tab, act(page, 'Password', { kind: 'type', text: 'hunter2' })); await answer('once'); await r.done; expect(value('p')).toBe('hunter2'); expect((await ask(tab, read).done).ok).toBe(true); expect(JSON.stringify([results, synced])).not.toContain('hunter2'); });
  it('an ordinary step isn’t asked about', async () => { expect((await ask(tab, act(page, 'Add to basket')).done).ok).toBe(true); await quiet(); });
  it('a page that changes the button while the person decides gets nothing', async () => {
    const r = ask(tab, act(page, 'Pay now'));
    await tick(15);
    const b = tab.dom.document.all().find((e) => e.textContent === 'Pay now' && e.tag === 'button')!;
    b.textContent = 'Pay now 9,000';
    await answer('once');
    expect(await r.done).toMatchObject({ ok: false, error: expect.stringContaining('changed') }); expect(tab.dom.trustedClicks).toBe(0);
  });
  it('a page that moves on meanwhile gets nothing either', async () => { const r = ask(tab, act(page, 'Pay now')); await tick(15); c.navigate(tab, `${SHOP}/other`, '<button>Pay now</button>'); await answer('once'); expect((await r.done).ok).toBe(false); expect(tab.dom.trustedClicks).toBe(0); });
  it('the page’s own tools are held to the same', async () => {
    sharing.fromTab(tab.id, tab.documentId, { labib: 'tools', json: JSON.stringify([{ name: 'checkout', description: 'Finishes' }, { name: 'find', description: 'Finds tea' }]) });
    const pay = ask(tab, { op: 'call', site: SHOP, tool: 'checkout', input: {} });
    expect((await answer('deny'))).toMatchObject({ what: 'payment' }); expect((await pay.done).ok).toBe(false);
    const find = ask(tab, { op: 'call', site: SHOP, tool: 'find', input: { q: 'x' } });
    await tick(15);
    const sent = tab.messages.find((m) => m.labib === 'tool');
    expect(sent).toMatchObject({ name: 'find' });
    // another document's answer is not this one's
    sharing.fromTab(tab.id, 'docX', { labib: 'tool-done', id: sent.id, ok: true, text: '"forged"' });
    sharing.fromTab(tab.id, tab.documentId, { labib: 'tool-done', id: sent.id, ok: true, text: '"sencha"' });
    expect((await find.done).value).toEqual({ ok: true, text: '"sencha"' });
    expect(tab.messages.filter((m) => m.labib === 'tool')).toHaveLength(1);
  });
});

describe('what the person sees', () => {
  it('the tab joins Labib’s group, glows and names the agent while it works, and all of it goes at the end', async () => {
    const tab = await shared(); await opened(tab);
    expect(c.groups.get(tab.groupId)?.title).toBe('Labib');
    expect(c.overlay(tab)).toMatchObject({ on: true, working: true, name: 'Dana', stop: expect.stringContaining('Stop'), rtl: false }); expect(c.overlay(tab).avatar).toContain('<svg');
    sharing.onThread({ id: 't1', status: 'idle' }); await tick(10);
    expect(tab.groupId).toBe(-1); expect(c.groups.size).toBe(0); expect(c.overlay(tab).on).toBe(false);
    expect(sharing.records).toEqual([]); expect(saved).toEqual([]); expect(synced.at(-1).tabs).toEqual([]);
    // and the access lent for it goes back
    expect(c.granted.size).toBe(0);
  });
  it('in Arabic, لبيب', async () => { lang = 'ar'; const tab = await shared(); await opened(tab); expect(c.groups.get(tab.groupId)?.title).toBe('لبيب'); expect(c.overlay(tab).rtl).toBe(true); });
  it('two shared tabs are in one group, and one leaving keeps it', async () => {
    const a = await shared(), b = await shared(`${SHOP}/b`);
    // the yes was for the site in this chat: the second tab on it asks nothing
    await opened(a); expect((await ask(b, read).done).ok).toBe(true); await quiet();
    expect(a.groupId).toBe(b.groupId); await sharing.stop(a.id); expect(a.groupId).toBe(-1); expect(c.groups.get(b.groupId)?.title).toBe('Labib');
    // the site's access was lent for both: the one left still has it
    expect(c.granted.size).toBe(1); await sharing.stop(b.id); expect(c.granted.size).toBe(0);
  });
  it('Kept, it rests between turns: shared, not glowing, not grouped', async () => {
    const tab = await shared(); await opened(tab); sharing.keep(tab.id, true);
    sharing.onThread({ id: 't1', status: 'idle' }); await tick(10);
    expect(sharing.records).toHaveLength(1); expect(tab.groupId).toBe(-1); expect(c.overlay(tab)).toMatchObject({ on: true, working: false });
    sharing.onThread({ id: 't1', status: 'running' }); expect((await ask(tab, read).done).ok).toBe(true); expect(tab.groupId).toBeGreaterThan(0);
  });
  it('a tab goes back to the group it came from, and a pinned one is left where it is', async () => {
    c.groups.set(7, { title: 'Work' }); const tab = await shared(undefined, undefined, { groupId: 7 }); c.open('https://z.example/', '', { groupId: 7 });
    await opened(tab); expect(c.groups.get(tab.groupId)?.title).toBe('Labib'); await sharing.stop(tab.id); expect(tab.groupId).toBe(7);
    const pinned = await shared(undefined, undefined, { pinned: true }); await opened(pinned); expect(pinned.groupId).toBe(-1);
  });
});

describe('Stop sharing', () => {
  it('ends what is running at once, and what waited behind it never starts', async () => {
    const tab = await shared(`${SHOP}/in`, '<button>Pay now</button><button>Like</button>'); const page = await opened(tab, 'always');
    const first = ask(tab, act(page, 'Pay now')), second = ask(tab, act(page, 'Like'));
    await tick(15); expect(gate.asks).toHaveLength(1);
    await sharing.stop(tab.id);
    expect(gate.asks).toEqual([]);
    for (const r of [first, second]) expect(await r.done).toMatchObject({ ok: false, error: expect.stringContaining('stopped sharing') });
    expect(tab.dom.trustedClicks).toBe(0); expect(synced.at(-1).tabs).toEqual([]);
    expect((await ask(tab, read).done).ok).toBe(false); await quiet();
    // the site is allowed for good, so its access stays
    expect(c.granted.size).toBe(1);
  });
  it('a closed tab ends it too', async () => { const tab = await shared(); const r = ask(tab, read); await tick(10); c.close(tab); expect((await r.done).ok).toBe(false); expect(sharing.records).toEqual([]); expect(gate.asks).toEqual([]); });
  it('the computer calling a request off takes its question down', async () => { const tab = await shared(); const r = ask(tab, read); await tick(10); expect(gate.asks).toHaveLength(1); sharing.cancel(r.id); expect((await r.done).ok).toBe(false); expect(gate.asks).toEqual([]); });
});

describe('a worker Chrome stopped and started', () => {
  it('knows its tabs, forgets the closed ones, and tells the computer nothing from before still runs', async () => {
    const tab = await shared(); await opened(tab); const other = await shared('https://b.example/');
    const kept = structuredClone(saved); c.tabsById.delete(other.id); synced = [];
    make(kept, gate.sites); await sharing.restore(); expect(sharing.records.map((r) => r.tabId)).toEqual([tab.id]);
    await sharing.onHello([{ id: 't1', status: 'running' }]);
    expect(synced[0]).toMatchObject({ fresh: true, tabs: [{ tabId: tab.id }] });
    expect((await ask(tab, read).done).ok).toBe(true); await quiet();
    await sharing.syncNow(); expect(synced.at(-1).fresh).toBeUndefined();
  });
  it('an answer made while the line was down is given when it is back', async () => { const tab = await shared(); await opened(tab); online = false; const r = ask(tab, read); await tick(20); expect(results.some((x) => x.id === r.id)).toBe(false); online = true; await sharing.onHello([]); expect(results.some((x) => x.id === r.id && x.ok)).toBe(true); });
});

describe('a download that begins while an agent acts', () => {
  const item = { id: 5, url: `${SHOP}/x/setup`, filename: 'C:\\Users\\n\\setup.exe', referrer: `${SHOP}/tea` };
  it('is held for the person; a no throws it away', async () => {
    const tab = await shared(); const page = await opened(tab, 'always'); await ask(tab, act(page, 'Add')).done;
    const held = holdDownload(item, sharing, gate); expect(await answer('deny')).toMatchObject({ what: 'download', label: 'setup.exe' });
    expect(await held).toBe('refused'); expect(c.downloadLog).toEqual(['pause 5', 'cancel 5', 'removeFile 5', 'erase 5']);
  });
  it('a yes lets it go on; the person’s own downloads are never touched', async () => {
    const tab = await shared(); const page = await opened(tab, 'always');
    expect(await holdDownload(item, sharing, gate)).toBe('not-ours');
    await ask(tab, act(page, 'Add')).done; const held = holdDownload(item, sharing, gate); await answer('once'); expect(await held).toBe('allowed'); expect(c.downloadLog).toEqual(['pause 5', 'resume 5']);
    clock += 60_000; expect(await holdDownload(item, sharing, gate)).toBe('not-ours');
  });
});

describe('the page in front, with each message', () => {
  const page = (url = `${SHOP}/tea`, o: Partial<FakeTab> = {}) => c.open(url, '<h1>Tea</h1><button>Add to basket</button>', o);
  const write = (threadId = 't1') => sharing.attach('b1', threadId, 1);
  const turn = async (status: string, id = 't1') => { sharing.onThread({ id, status } as never); await tick(150); };
  const open = (url: string, o: any = {}) => ask({ id: -1 } as FakeTab, { op: 'open', url, ...o });

  it('goes to that agent and chat alone, as the name of its site; reading it is still asked about', async () => {
    const tab = page(`${SHOP}/tea?session=secret`, { title: 'My private basket' });
    await write();
    expect(synced.at(-1).tabs).toEqual([{ tabId: tab.id, botId: 'b1', threadId: 't1', front: true, url: SHOP, title: '', tools: [] }]);
    expect(browsers).toEqual([{ botId: 'b1', threadId: 't1' }]);
    expect(tab.files).toEqual([]); expect(tab.groupId).toBe(-1);
    expect((await ask(tab, read, { threadId: 't2' }).done).ok).toBe(false);
    const r = ask(tab, read); expect((await answer('once')).kind).toBe('site'); expect((await r.done).value.text).toContain('Tea');
  });
  it('a no holds until the person writes again', async () => {
    const tab = page(); await write();
    const r = ask(tab, read); await answer('deny'); await r.done;
    // not through another tab either
    expect((await open(`${SHOP}/other`).done)).toMatchObject({ ok: false, error: expect.stringContaining('did not allow') });
    await quiet(); expect(c.opened).toEqual([]);
    await write();
    const again = ask(tab, read); await answer('once'); expect((await again.done).ok).toBe(true);
  });
  it('one nobody looked into is given back with the next message; one that was used rests between turns, unmarked', async () => {
    const a = page(); await write();
    a.active = false; const b = page('https://news.example/'); await write();
    expect(sharing.records.map((r) => r.tabId)).toEqual([b.id]);
    const r = ask(b, read); await answer('once'); await r.done; await turn('running'); await turn('idle');
    expect(sharing.records).toHaveLength(1); expect(b.groupId).toBe(-1); expect(c.overlay(b).on).toBe(false);
    expect(browsers).toEqual([]); expect(synced.at(-1).tabs[0].front).toBeUndefined();
    b.active = false; a.active = true; await write();
    expect(sharing.records.map((x) => x.tabId)).toEqual([b.id, a.id]);
  });
  it('a tab the person shared by hand with another chat, or one an agent works in, stays there', async () => {
    const tab = page(); await sharing.share([tab.id], 'b1', 't2'); await write();
    expect(sharing.records).toMatchObject([{ tabId: tab.id, threadId: 't2' }]);
    await sharing.stop();
    await write('t2'); const r = ask(tab, read, { threadId: 't2' }); await answer('once'); await r.done;
    await write(); expect(sharing.records).toMatchObject([{ threadId: 't2' }]);
    await turn('idle', 't2'); await write(); expect(sharing.records).toMatchObject([{ threadId: 't1', once: [] }]);
  });
  it('Chrome’s own pages go with no message, and the agent may open one', async () => {
    c.open('chrome://newtab/', ''); await write();
    expect(sharing.records).toEqual([]);
    const r = open('https://maps.example/'); const q = await answer('once');
    expect(q).toMatchObject({ kind: 'site', site: 'https://maps.example', tabId: -1 });
    const v = await r.done; expect(v.ok).toBe(true);
    const tab = c.tabsById.get(v.value.tabId)!;
    expect(tab).toMatchObject({ url: 'https://maps.example/', active: false }); expect(c.groups.get(tab.groupId)?.title).toBe('Labib');
    expect((await ask(tab, read).done).value.text).toContain('Opened'); await quiet();
    // it closes what it opened, and gives the access back
    expect((await ask(tab, { op: 'close' }).done).value).toEqual({ closed: true });
    expect(c.tabsById.has(tab.id)).toBe(false); await tick(5); expect(c.granted.size).toBe(0);
  });
  it('a tab it opened that the person is on now is left to them, and so is one of theirs', async () => {
    const mine = page(); await write(); const r0 = ask(mine, read); await answer('once'); await r0.done;
    const v = await open(`${SHOP}/b`, { show: true }).done; const tab = c.tabsById.get(v.value.tabId)!; expect(tab.active).toBe(true);
    for (const t of [tab, mine]) { expect((await ask(t, { op: 'close' }).done).value).toBeUndefined(); expect(c.tabsById.has(t.id)).toBe(true); }
  });
  it('no page opens after the turn, after Stop, on a no, or where nobody wrote from', async () => {
    const tab = page(); await write();
    expect((await ask({ id: -1 } as FakeTab, { op: 'open', url: SHOP }, { threadId: 't9' }).done).ok).toBe(false);
    const no = open('https://a.example/'); await answer('deny'); expect((await no.done).error).toContain('did not allow');
    const file = open('https://b.example/setup.exe'); await answer('once'); expect(await answer('deny')).toMatchObject({ what: 'download' }); expect((await file.done).ok).toBe(false);
    expect(c.granted.has('https://b.example/*')).toBe(false);
    const waiting = open('https://c.example/'); await tick(10); await sharing.stop(tab.id);
    expect(await waiting.done).toMatchObject({ ok: false, error: expect.stringContaining('pressed Stop') }); expect(gate.asks).toEqual([]);
    expect((await open(`${SHOP}/x`).done).ok).toBe(false);
    await write(); await turn('running'); await turn('idle'); expect((await open(`${SHOP}/x`).done).ok).toBe(false);
    expect(c.opened).toEqual([]);
  });
  it('a computer whose Labib is from before this gets no page, and the panel knows; updated, it does', async () => {
    for (const old of ['before', 'unaware'] as const) {
      computer = old; make();
      page(); await write();
      // it answered only as the page was on its way: nothing is left looking shared
      expect(sharing.old).toBe(true); expect(sharing.records).toEqual([]); expect(sharing.chats).toEqual([]);
      await write(); expect(sharing.records).toEqual([]);
      computer = 'new'; await sharing.onHello([]);
      expect(sharing.old).toBe(false);
      await write(); expect(sharing.records).toHaveLength(1);
    }
  });
  it('a tab shared by hand says so when the computer can’t have it, and another computer is asked afresh', async () => {
    computer = 'unaware';
    const tab = page();
    await expect(sharing.share([tab.id], 'b1', 't1')).rejects.toMatchObject({ code: 'old_computer' });
    expect(sharing.records).toEqual([]);
    sharing.switched(); expect(sharing.old).toBe(false);
  });
  it('a line that drops says nothing about the computer', async () => {
    await sharing.onHello([]); online = false; await sharing.syncNow(); expect(sharing.old).toBe(false);
  });
  it('switched off, everything that came that way is given back', async () => {
    const tab = page(); await write(); const r = ask(tab, read); await answer('once'); await r.done;
    const hand = c.open('https://z.example/', '', { active: false }); await sharing.share([hand.id], 'b1', 't1');
    await sharing.leave(); expect(sharing.records.map((x) => x.tabId)).toEqual([hand.id]); expect(browsers).toEqual([]); expect(c.granted.size).toBe(0);
  });
  it('as it is from the start, no site is asked about, and each sensitive step still is', async () => {
    everywhere = true; c.granted.add('https://*/*');
    const tab = c.open(`${SHOP}/in`, '<form><label>Password <input type="password"></label><button>Continue</button></form>'); await write();
    const v = (await ask(tab, read).done).value; await quiet();
    const ref = v.items.find((i: any) => i.role === 'password').ref;
    const typing = ask(tab, { op: 'act', site: SHOP, action: { kind: 'type', ref, token: v.token, text: 'x' } });
    expect(await answer('deny')).toMatchObject({ what: 'password' }); expect((await typing.done).ok).toBe(false);
    // the key that would send it, too
    const f = (await ask(tab, { op: 'find', site: SHOP }).done).value;
    expect(f.ref).toBeTruthy();
  });
});

describe('the browser’s own mouse and keyboard', () => {
  it('go on for a step, never for reading, and off when the turn ends', async () => {
    const tab = await shared(); keep = true; sharing.keep(tab.id, true); const p = await opened(tab);
    expect(c.held.size).toBe(0);
    expect((await ask(tab, act(p, 'Add')).done).value).toMatchObject({ ok: true, how: 'input' });
    expect(c.held.has(tab.id)).toBe(true); expect(c.input.map(([m, x]) => x.type ?? m)).toEqual(expect.arrayContaining(['mouseMoved', 'mousePressed', 'mouseReleased']));
    sharing.onThread({ id: 't1', status: 'running' }); sharing.onThread({ id: 't1', status: 'idle' }); await tick(5); expect(c.held.size).toBe(0);
  });
  it('where Chrome refuses them, a click still works, and a key or a picture says why not', async () => {
    c.noDebugger = true; const tab = await shared(); const p = await opened(tab);
    expect((await ask(tab, act(p, 'Add')).done).value).toMatchObject({ ok: true });
    const f = (await ask(tab, { op: 'find', site: SHOP }).done).value;
    expect((await ask(tab, { op: 'act', site: SHOP, action: { kind: 'key', ref: f.ref, token: f.token, key: 'Escape' } }).done).value).toEqual({ ok: false, error: 'no-keyboard' });
    expect((await ask(tab, { op: 'shot' }).done)).toMatchObject({ ok: false, error: expect.stringContaining('picture') });
    expect(c.held.size).toBe(0);
  });
  describe('with a picture of the page', () => {
    const BOARD = '<button>Card</button><button>Pay now</button><button>Done</button>';
    /** a point in the middle of a button, once a picture was taken */
    const seen = async (html = BOARD) => { const tab = await shared(undefined, html); const p = await opened(tab); (sharing as any).at(tab.id).shot = { documentId: tab.documentId, scale: 2 }; const at = async (n: string) => { const r = [...(tab.dom.document as any).querySelectorAll('button')].find((b: any) => b.textContent === n).getBoundingClientRect(); return { x: (r.left + r.width / 2) / 2, y: (r.top + r.height / 2) / 2 }; }; return { tab, p, at }; };
    const mouse = (tab: FakeTab, o: any) => ask(tab, { op: 'mouse', site: SHOP, ...o }).done;
    const events = () => c.input.filter(([m]) => m === 'Input.dispatchMouseEvent').map(([, x]) => x);

    it('it drags from one point to the other, lets go there, and the person sees the pointer', async () => {
      const { tab, at } = await seen(); const from = await at('Card'), to = await at('Done');
      expect((await mouse(tab, { do: 'drag', at: from, to })).value).toMatchObject({ ok: true, how: 'input', label: 'button "Card"' });
      const all = events(); const down = all.find((e) => e.type === 'mousePressed'), up = all.at(-1);
      expect(down).toMatchObject({ x: from.x * 2, y: from.y * 2, button: 'left' }); expect(up).toMatchObject({ type: 'mouseReleased', x: to.x * 2, y: to.y * 2 });
      expect(all.filter((e) => e.type === 'mouseMoved' && e.buttons === 1).length).toBeGreaterThan(5);
      expect(tab.messages.filter((m) => m.labib === 'pointer')).toEqual([{ labib: 'pointer', x: from.x * 2, y: from.y * 2, down: false }, { labib: 'pointer', x: from.x * 2, y: from.y * 2, down: true }, { labib: 'pointer', x: to.x * 2, y: to.y * 2, down: false }]);
    });
    it('the right button and the wheel', async () => {
      const { tab, at } = await seen(); const p = await at('Card');
      expect((await mouse(tab, { do: 'right', at: p })).value.ok).toBe(true); expect(events().at(-1)).toMatchObject({ type: 'mouseReleased', button: 'right' });
      expect((await mouse(tab, { do: 'wheel', at: p, dy: 100 })).value.ok).toBe(true); expect(events().at(-1)).toMatchObject({ type: 'mouseWheel', deltaX: 0, deltaY: 200 });
    });
    it('a hold on what pays waits for the person', async () => {
      const { tab, at } = await seen();
      const r = ask(tab, { op: 'mouse', site: SHOP, do: 'drag', at: await at('Pay now'), to: await at('Done') });
      expect(await answer('deny')).toMatchObject({ what: 'payment' }); expect((await r.done).ok).toBe(false);
      expect(events().filter((e) => e.type === 'mousePressed')).toEqual([]);
    });
    it('and only where Chrome gives its mouse, and a picture was taken', async () => {
      c.noDebugger = true; const { tab, at } = await seen(); const p = await at('Card');
      expect((await mouse(tab, { do: 'right', at: p })).value).toEqual({ ok: false, error: 'no-keyboard' });
      (sharing as any).at(tab.id).shot = undefined; expect((await mouse(tab, { do: 'right', at: p })).error).toContain('web_screenshot');
    });
  });
  it('Cancel on Chrome’s bar is Stop', async () => {
    const tab = await shared(); const p = await opened(tab); await ask(tab, act(p, 'Add')).done;
    debug.onDetach(tab.id, 'canceled_by_user'); await tick(5); expect(sharing.records).toEqual([]); expect((await ask(tab, read).done).ok).toBe(false);
  });
  it('a key that sends a sign-in, and one typed into a password, wait for the person; pasting never happens', async () => {
    const tab = await shared(undefined, '<form><label>Email <input></label><label>Password <input type="password"></label><button>Go</button></form>'); await opened(tab);
    const el = (i: number) => (tab.dom.document as any).querySelectorAll('input')[i];
    const press = async (key: string) => { const f = (await ask(tab, { op: 'find', site: SHOP }).done).value; return ask(tab, { op: 'act', site: SHOP, action: { kind: 'key', ref: f.ref, token: f.token, key } }); };
    el(0).focus(); const enter = await press('Enter'); expect(await answer('deny')).toMatchObject({ what: 'sign-in' }); expect((await enter.done).ok).toBe(false);
    el(1).focus(); const letter = await press('x'); expect(await answer('deny')).toMatchObject({ what: 'password' }); expect((await letter.done).ok).toBe(false); expect(el(1).value).toBe('');
    expect((await (await press('Ctrl+V')).done)).toMatchObject({ ok: false, error: expect.stringContaining('Pasting') });
    expect(c.input.filter(([m]) => m === 'Input.dispatchKeyEvent')).toEqual([]);
  });
  it('a point counts only in a picture of the page as it is, and never inside another site’s frame', async () => {
    const tab = await shared(); await opened(tab);
    expect((await ask(tab, { op: 'find', site: SHOP, at: { x: 5, y: 5 } }).done)).toMatchObject({ ok: false, error: expect.stringContaining('web_screenshot') });
  });
});
