/**
 * An agent in the person's tabs: who is asked what, what the person sees, and how it ends. Requests arrive as the
 * computer sends them (`tabs.request`); the page is a real document under the real page steps.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import type { Bot } from '@appubot/protocol';
import { holdDownload } from '../src/background/downloads';
import { Gate, hostPattern } from '../src/background/gate';
import { Sharing } from '../src/background/sharing';
import type { SharedRecord } from '../src/background/storage';
import type { AskAnswer } from '../src/shared/types';
import { tick, useChrome, type FakeChrome, type FakeTab } from './fakeChrome';

const SHOP = 'https://shop.example';
const bot = { id: 'b1', name: 'Dana', job: '', avatar: {} } as unknown as Bot;
let c: FakeChrome, gate: Gate, sharing: Sharing, saved: SharedRecord[], synced: any[], results: any[], clock: number, lang: 'en' | 'ar', keep: boolean, online: boolean;
let n = 0;

function make(records: SharedRecord[] = [], sites: { site: string; at: number }[] = []) {
  gate = new Gate({ onChange: () => undefined, save: () => undefined, reachable: (s) => chrome.permissions.contains({ origins: [hostPattern(s)] }) }, sites);
  sharing = new Sharing({
    gate, connected: () => online, bot: (id) => (id === 'b1' ? bot : undefined), thread: () => undefined, lang: () => lang, keepDefault: () => keep, save: (r) => { saved = structuredClone(r); }, onChange: () => undefined, pause: () => tick(), now: () => clock,
    call: async (m, p: any) => { if (m === 'tabs.sync') synced.push(structuredClone(p)); else results.push(structuredClone(p)); },
  }, records);
  c.heard = { updated: (...a) => sharing.onUpdated(...a), removed: (id) => sharing.onRemoved(id) };
}
beforeEach(() => { c = useChrome(); synced = []; results = []; saved = []; clock = 1_000_000; lang = 'en'; keep = false; online = true; make(); });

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
    await opened(a); const r = ask(b, read); await answer('once'); await r.done;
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
