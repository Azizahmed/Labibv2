/**
 * The built extension in a real browser, with a real account server and a real computer. Runs when `LABIB_BROWSER` is
 * the path of Chrome, Edge or Chromium (README.md); `LABIB_SHOTS` is a folder for pictures.
 * The one thing it can't press is the browser's own permission dialog: this build has its test hosts from the start, so
 * `permissions.request` answers yes by itself. Labib's own cards are pressed like a person presses them.
 */
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { GatewayClient } from '@appubot/client';
import { harness, type Harness } from '../../server/test/helpers';
import { Browser, until, type Page } from './chromium';
import { computer, type Computer } from './stack';

const exe = process.env.LABIB_BROWSER;
const SHOP = `<!doctype html><title>Tea shop</title><body style="font:16px sans-serif;padding:40px"><h1>Tea shop</h1><p>Sencha, 24 riyals</p>
<button id="like" onclick="this.textContent='Liked '+event.isTrusted">Like</button>
<form onsubmit="event.preventDefault();document.title='Sent'"><label>Name <input id="name" oninput="this.dataset.heard=this.value"></label></form>
<form onsubmit="event.preventDefault();document.title='In'"><label>Password <input id="pw" type="password"></label><button>Continue</button></form>
<a id="dl" href="/price.csv" download>Price list</a>
`;
const TWEET = (who: string, id: number, text: string) => `<article data-testid="tweet"><div data-testid="User-Name">${who}</div><a href="/${who}/status/${id}">1h</a><div data-testid="tweetText">${text}</div></article>`;
const X = `<!doctype html><title>X</title><div data-testid="primaryColumn">${TWEET('sam', 2, 'Ten teas to try')}<div><div data-testid="tweetTextarea_0" contenteditable style="min-height:40px;border:1px solid"></div><button data-testid="tweetButtonInline" onclick="document.querySelector('[contenteditable]').textContent=''">Reply</button></div></div>`;

describe.skipIf(!exe)('the extension in a real browser', () => {
  let h: Harness, api: Server, shop: Server, pc: Computer, b: Browser, panel: Page, out: string, base: string, site: string, agent: GatewayClient;
  let a: { botId: string; threadId: string };
  const listen = (s: Server) => new Promise<string>((r) => { s.listen(0, '127.0.0.1', () => r(`http://127.0.0.1:${(s.address() as { port: number }).port}`)); });

  beforeAll(async () => {
    const { serve } = createRequire(resolve('../server/package.json'))('@hono/node-server') as { serve(o: unknown, f: (i: { port: number }) => void): Server };
    let app: { fetch: (r: Request) => Response | Promise<Response> } | null = null;
    base = await new Promise((r) => { api = serve({ fetch: (q: Request) => app!.fetch(q), port: 0, hostname: '127.0.0.1' }, (i) => r(`http://127.0.0.1:${i.port}`)); });
    h = await harness({ PUBLIC_URL: base });
    app = h.app as never;
    shop = createServer((q, r) => { if (q.url === '/price.csv') { r.setHeader('content-type', 'text/csv'); r.end('tea,24\n'); } else { r.setHeader('content-type', 'text/html; charset=utf-8'); r.end(SHOP); } });
    site = await listen(shop);
    pc = await computer({ api: base, token: await h.signIn('nora@example.com', { name: 'Nora’s PC', platform: 'windows' }) });
    out = mkdtempSync(join(tmpdir(), 'labib-built-'));
    execFileSync(process.execPath, ['scripts/build.mjs'], { env: { ...process.env, LABIB_API: base, LABIB_OUT: out } });
    const m = JSON.parse(readFileSync(join(out, 'manifest.json'), 'utf8'));
    writeFileSync(join(out, 'manifest.json'), JSON.stringify({ ...m, host_permissions: [...m.host_permissions, 'http://127.0.0.1/*', 'https://x.com/*', 'https://twitter.com/*'] }));
    b = new Browser(exe!, ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream']);
    await b.load(out);
    panel = await b.open(`chrome-extension://${b.id}/panel.html`);
    await panel.size(380, 760);
  });
  afterAll(async () => { await b?.close(); await pc?.stop(); api?.close(); shop?.close(); if (out) rmSync(out, { recursive: true, force: true }); });

  it('signs in when the computer says yes to the code it shows, and lists its agents', async () => {
    await panel.see('Sign in to Labib');
    await panel.type('document.querySelector("input[name=identifier]")', 'nora@example.com');
    await panel.button('Send to my Labib apps');
    const code = await until(() => panel.eval<string>('document.querySelector(".bigcode")?.textContent'), 'the code');
    await panel.shot('waiting');
    const [r] = await until(async () => { const { items } = await pc.owner.call('signin.list', {}); return items.length ? items : null; }, 'the request on the computer');
    expect(r!.code).toBe(code.replace(/\s/g, ''));
    await pc.owner.call('signin.answer', { id: r!.id, approve: true });
    const bot = pc.core.services.bots.list()[0]!;
    await panel.see(bot.name, 20_000);
    await panel.see('Nora’s PC');
    a = { botId: bot.id, threadId: '' };
  });

  it('makes an agent, writes to it, and shows its answer', async () => {
    pc.runtime.reply = () => 'Two bags of **sencha**, on their way.\n\n- 24 riyals\n- tomorrow';
    await panel.button('New');
    await panel.button('New agent');
    const field = (l: string) => `document.getElementById([...document.querySelectorAll('label')].find((x) => x.textContent.startsWith(${JSON.stringify(l)}))?.htmlFor)`;
    await panel.type(field('Name'), 'Dana');
    await panel.shot('agent');
    await panel.button('Create');
    const dana = await until(() => pc.core.services.bots.list().find((x) => x.name === 'Dana'), 'the agent on the computer');
    await panel.type('document.querySelector(".composer textarea")', 'Order some tea');
    await panel.button('Send');
    await panel.see('Two bags of sencha');
    await until(() => panel.eval('document.querySelector(".words strong")?.textContent === "sencha"'), 'the answer’s own bold');
    await panel.shot('chat');
    a = { botId: dana.id, threadId: pc.core.services.threads.list().find((t) => t.botId === dana.id)!.id };
    agent = await pc.agentOf(a);
  });

  const web = async (tool: string, args: Record<string, unknown>) => (await agent.call('agent.web', { tool, args })) as { text: string; isError?: boolean };
  const refOf = (text: string, name: string) => { const line = text.split('\n').find((l) => l.includes(name) && /\be\d+\b/.test(l)); if (!line) throw new Error(`no ${name} in\n${text}`); return /\be\d+\b/.exec(line)![0]; };
  let tea: Page, tab = '';

  it('shares a tab from the chat; the agent reads it after a yes, clicks and types in it', async () => {
    tea = await b.open(site);
    await tea.size(900, 600);
    await panel.eval('window.focus()');
    await panel.button('Share a tab');
    // the tab in front is picked already
    await until(() => panel.eval('[...document.querySelectorAll(".tabrow")].find((x) => x.textContent.includes("Tea shop"))?.querySelector("input").checked'), 'the tab to be picked');
    await panel.shot('share');
    await panel.press('document.querySelector("dialog .btn.main")');
    tab = await until(async () => /Tab (\w+):/.exec((await web('web_tools', {})).text)?.[1], 'the tab at the agent');
    const reading = web('web_read', { tab_id: tab });
    await panel.see('127.0.0.1');
    await panel.see('Allow once');
    await new Promise((r) => { setTimeout(r, 300); });
    await panel.shot('ask-site');
    await panel.button('Allow once');
    const page = (await reading).text;
    expect(page).toContain('Sencha, 24 riyals');
    const title = await until(() => panel.eval('chrome.tabGroups.query({}).then((g) => g[0]?.title)'), 'the tab group');
    expect(title).toBe('Labib');
    await tea.shot('glow');

    await web('web_click', { tab_id: tab, ref: refOf(page, 'Like') });
    expect(await tea.eval('document.querySelector("#like").textContent')).toMatch(/^Liked/);
    const again = (await web('web_read', { tab_id: tab })).text;
    const typed = await web('web_type', { tab_id: tab, ref: refOf(again, 'Name'), text: 'نورة', submit: true });
    expect(typed.isError).toBeFalsy();
    expect(await tea.eval('[document.querySelector("#name").value, document.querySelector("#name").dataset.heard, document.title]')).toEqual(['نورة', 'نورة', 'Sent']);
  });

  it('the page’s own tools are listed and called', async () => {
    // a page that offers them once it is shared: with the browser's own modelContext, or the one Labib puts there
    await tea.eval(`(document.modelContext ?? navigator.modelContext).registerTool({ name: 'find_tea', description: 'Finds a tea', inputSchema: { type: 'object', properties: { q: { type: 'string' } } }, execute: async (i) => ({ content: [{ type: 'text', text: 'Found ' + i.q }] }) })`);
    const text = await until(async () => { const r = (await web('web_tools', { tab_id: tab })).text; return r.includes('find_tea') && r; }, 'the tool at the agent');
    expect(text).toContain('find_tea');
    expect((await web('web_call', { tab_id: tab, tool: 'find_tea', input: { q: 'sencha' } })).text).toContain('Found sencha');
  });

  it('a password waits for the person, and a no leaves the field empty', async () => {
    const page = (await web('web_read', { tab_id: tab })).text;
    const typing = web('web_type', { tab_id: tab, ref: refOf(page, 'Password'), text: 'hunter2' });
    await panel.see('Password');
    await panel.see('Allow this once');
    await panel.shot('ask-password');
    expect(await tea.eval('document.querySelector("#pw").value')).toBe('');
    await panel.button('Deny');
    expect((await typing).isError).toBe(true);
    expect(await tea.eval('document.querySelector("#pw").value')).toBe('');
  });

  it('Stop sharing on the page itself ends it at once: only a person’s own press counts', async () => {
    const page = (await web('web_read', { tab_id: tab })).text;
    const typing = web('web_type', { tab_id: tab, ref: refOf(page, 'Password'), text: 'hunter2' });
    await panel.see('Allow this once');
    const at = await until(() => tea.pierced('Stop'), 'Stop on the page');
    // the page can't reach into the pill, and a script's press on it is nothing
    expect(await tea.eval('document.querySelector("labib-shared-tab").shadowRoot')).toBeNull();
    await tea.eval(`document.elementFromPoint(${at[0]}, ${at[1]})?.click()`);
    expect(await panel.eval('document.querySelectorAll(".shared").length')).toBe(1);
    await tea.pressAt(at[0], at[1]);
    expect(await typing).toMatchObject({ isError: true, text: expect.stringContaining('stopped sharing') });
    await until(async () => (await panel.eval('document.querySelectorAll(".shared, .askcard").length')) === 0, 'the panel to forget it');
    await until(() => tea.eval('!document.querySelector("labib-shared-tab")'), 'the glow to go');
    expect(await panel.eval('chrome.tabGroups.query({}).then((g) => g.length)')).toBe(0);
    expect(await tea.eval('document.querySelector("#pw").value')).toBe('');
  });

  it('dictation goes to the computer and comes back as words', async () => {
    let heard = 0;
    pc.core.services.voice.transcribe = (async (o: { audio: Uint8Array; format: string }) => { heard = o.audio.byteLength; expect(o.format).toBe('pcm16'); return { text: 'من فضلك', language: 'ar', durationMs: 900 }; }) as never;
    await panel.button('Dictate');
    await until(() => panel.eval('!!document.querySelector(".composer.rec")'), 'the recording');
    await new Promise((r) => { setTimeout(r, 900); });
    await panel.button('Stop and insert');
    await until(() => panel.eval('document.querySelector(".composer textarea")?.value === "من فضلك"'), 'the words', 4000).catch(async (e) => { throw new Error(`${e.message}; heard ${heard}\n${await panel.text()}\n${b.logs.join('\n')}`); });
    // about a second at 16 kHz, 16 bits
    expect(heard).toBeGreaterThan(16_000); expect(heard).toBeLessThan(120_000);
    await panel.eval('document.querySelector(".composer textarea").select()'); await panel.send('Input.insertText', { text: '' });
  });

  it('a reply on X that names Labib reaches the chosen agent with the post', async () => {
    await panel.button('Back');
    await panel.button('Settings');
    await panel.type('document.querySelector(".at input")', 'labib');
    await panel.eval(`(() => { const s = [...document.querySelectorAll('select')].at(-1); Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set.call(s, ${JSON.stringify(a.botId)}); s.dispatchEvent(new Event('change', { bubbles: true })); })()`);
    await panel.press('[...document.querySelectorAll(".switch")].find((x) => x.textContent.includes("Pass my replies on"))');
    await until(() => panel.eval('chrome.scripting.getRegisteredContentScripts().then((s) => s.length === 1)'), 'the script for X');
    const x = await b.open('https://x.com/sam/status/2', async (p) => {
      b.on((m) => { if (m.method === 'Fetch.requestPaused' && m.sessionId === p.sessionId) void p.send('Fetch.fulfillRequest', { requestId: m.params.requestId, responseCode: 200, responseHeaders: [{ name: 'content-type', value: 'text/html; charset=utf-8' }], body: Buffer.from(X).toString('base64') }); });
      await p.send('Fetch.enable', { patterns: [{ urlPattern: '*' }] });
    });
    await until(() => x.eval('!!document.querySelector("[contenteditable]")'), 'X');
    await new Promise((r) => { setTimeout(r, 400); });
    await x.type('document.querySelector("[contenteditable]")', '@labib save this for me');
    await x.press('document.querySelector("[data-testid=tweetButtonInline]")');
    const all = () => JSON.stringify(pc.runtime.prompts);
    await until(() => all().includes('save this for me'), 'the reply at the agent');
    expect(all()).toContain('Ten teas to try'); expect(all()).toContain('https://x.com/sam/status/2');
    await panel.see('Sent'); await panel.shot('settings');
  });

  it('is Arabic from right to left when asked, and light and dark', async () => {
    await panel.button('العربية');
    await until(() => panel.eval('document.documentElement.dir === "rtl"'), 'the turn');
    await panel.shot('settings-ar');
    await panel.eval('document.querySelector(".body").scrollTo(0, 9999)'); await panel.shot('settings-ar-end');
    await panel.button('فاتح');
    await panel.button('رجوع');
    await panel.see('Dana');
    await panel.shot('home-ar-light');
    expect(await panel.eval('getComputedStyle(document.body).backgroundColor')).toBe('rgb(242, 239, 225)');
    // nothing runs off the side
    expect(await panel.eval('[document.documentElement, ...document.querySelectorAll(".body, .scroll")].every((e) => e.scrollWidth <= e.clientWidth)')).toBe(true);
  });

  it('opens as Chrome’s own side panel', async () => {
    await tea.eval('1');
    await panel.eval('chrome.windows.getCurrent().then((w) => chrome.sidePanel.open({ windowId: w.id }))');
    await until(async () => (await b.targets()).filter((t) => t.url.includes('panel.html')).length > 1, 'the side panel');
  });

  it('and nothing went wrong on the way', () => { expect(b.logs).toEqual([]); });
});
