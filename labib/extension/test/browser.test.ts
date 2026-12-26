/**
 * The built extension in a real browser, with a real account server and a real computer. Runs when `LABIB_BROWSER` is
 * the path of Chrome, Edge or Chromium (README.md); `LABIB_SHOTS` is a folder for pictures.
 * Labib's own cards are pressed like a person presses them.
 */
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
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
/** what scripted input doesn't reach: a canvas that takes only a trusted press, an editor that hears only real keys, a menu that opens under the pointer */
const BOARD = `<!doctype html><title>Board</title><style>body{margin:0;font:16px sans-serif}#c{display:block;background:#dce5d3}#more:hover+#menu,#menu:hover{display:block}#menu{display:none}</style>
<canvas id="c" width="600" height="300"></canvas>
<div id="ed" tabindex="0" style="height:60px;border:1px solid">Editor</div><button id="more">More</button><div id="menu"><button onclick="document.title='Archived'">Archive</button></div>
<label>Size <select id="size"><option value="s">Small</option><option value="l">Large</option></select></label>
<input name="cardnumber" id="card" value="4111 1111 1111 1111"><button id="ask" onclick="document.title=String(confirm('Leave the board?'))">Leave</button>
<script>
const c=document.querySelector('#c'),g=c.getContext('2d');g.fillStyle='#a3402b';g.fillRect(400,200,100,60);window.at=[];window.typed='';window.drawn=[];window.right=0;window.rolled=0;
c.addEventListener('mousemove',(e)=>{if(e.isTrusted&&e.buttons===1)drawn.push([Math.round(e.offsetX),Math.round(e.offsetY)])});
c.addEventListener('contextmenu',(e)=>{e.preventDefault();if(e.isTrusted)right++});c.addEventListener('wheel',(e)=>{e.preventDefault();if(e.isTrusted)rolled+=e.deltaY},{passive:false});
c.addEventListener('mousedown',(e)=>{if(e.isTrusted)at.push([Math.round(e.offsetX),Math.round(e.offsetY),e.detail])});
document.querySelector('#ed').addEventListener('keydown',(e)=>{if(!e.isTrusted)return;e.preventDefault();typed+=e.key==='Enter'?(e.shiftKey?'|':'¶'):e.ctrlKey?'<'+e.key+'>':e.key.length===1?e.key:'<'+e.key+'>'});
</script>`;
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
    shop = createServer((q, r) => { if (q.url === '/price.csv') { r.setHeader('content-type', 'text/csv'); r.end('tea,24\n'); } else { r.setHeader('content-type', 'text/html; charset=utf-8'); r.end(q.url === '/board' ? BOARD : SHOP); } });
    site = await listen(shop);
    pc = await computer({ api: base, token: await h.signIn('nora@example.com', { name: 'Nora’s PC', platform: 'windows' }) });
    out = mkdtempSync(join(tmpdir(), 'labib-built-'));
    execFileSync(process.execPath, ['scripts/build.mjs'], { env: { ...process.env, LABIB_API: base, LABIB_OUT: out } });
    b = new Browser(exe!, ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream']);
    await b.load(out);
    panel = await b.open(`chrome-extension://${b.id}/panel.html`);
    await panel.size(380, 760);
    // the real panel is beside the page; here it is a tab, which draws nothing while another is in front of it
    await panel.send('Emulation.setFocusEmulationEnabled', { enabled: true });
    await panel.send('Page.startScreencast', { format: 'jpeg', quality: 1, maxWidth: 10, maxHeight: 10 });
    b.on((m) => { if (m.method === 'Page.screencastFrame' && m.sessionId === panel.sessionId) void panel.send('Page.screencastFrameAck', { sessionId: m.params.sessionId }).catch(() => undefined); });
  });
  afterAll(async () => { await b?.close(); await pc?.stop(); api?.close(); shop?.close(); if (out) rmSync(out, { recursive: true, force: true }); });

  it('asks for the emailed code in six boxes, pasted or typed, in the language the person picks', async () => {
    await panel.see('Sign in to Labib');
    await panel.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: 'light' }] });
    await panel.shot('sign-in-en');
    await panel.button('العربية');
    await panel.see('تسجيل الدخول إلى لبيب');
    expect(await panel.eval('document.documentElement.dir')).toBe('rtl');
    await panel.shot('sign-in-ar');
    await panel.type('document.querySelector("input[name=identifier]")', 'code@example.com');
    await panel.button('إرسال رمز بالبريد');
    await panel.see('رمز الدخول');
    expect(h.mail.otps.at(-1)).toMatchObject({ to: 'code@example.com', locale: 'ar' });
    const boxes = () => panel.eval<string[]>('[...document.querySelectorAll(".slots i")].map((i) => i.textContent)');
    await panel.type('document.querySelector(".slots input")', '٤٨2');
    expect(await boxes()).toEqual(['4', '8', '2', '', '', '']);
    // the first digit is the first box from the left in Arabic too
    expect(await panel.eval('(() => { const b = [...document.querySelectorAll(".slots i")].map((i) => i.getBoundingClientRect().x); return b.every((x, i) => !i || x > b[i - 1]); })()')).toBe(true);
    await panel.shot('code-ar');
    // a wrong one clears the boxes for the next try
    await panel.send('Input.insertText', { text: ' 000 ' });
    await until(() => panel.eval('document.querySelector(".slots.bad") && document.querySelector(".slots input").value === ""'), 'the wrong code to be said');
    await panel.shot('code-wrong-ar');
    await panel.button('English');
    await panel.see('Enter the code');
    await panel.shot('code-wrong-en');
    await panel.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: 'dark' }] });
    await panel.shot('code-en-dark');
    await panel.button('Back');
    await panel.see('Sign in to Labib');
    await panel.shot('sign-in-en-dark');
    await panel.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: 'light' }] });
    await panel.eval('sessionStorage.clear(); location.reload()');
    await panel.see('Sign in to Labib');
  });

  it('goes looking for the agents by itself after signing in: nothing to choose, unless the person wants to', async () => {
    await panel.type('document.querySelector("input[name=identifier]")', 'direct@example.com');
    await panel.button('Email me a code instead');
    await panel.see('Enter the code');
    await panel.type('document.querySelector(".slots input")', h.mail.lastCode('direct@example.com')!);
    await panel.see('Opening your agents');
    await panel.see('Approve it on your computer');
    expect(await panel.text()).not.toContain('Choose your computer');
    await panel.shot('opening-en');
    await panel.button('Settings'); await panel.button('العربية'); await panel.button('رجوع');
    await panel.see('يجري فتح الوكلاء');
    await panel.shot('opening-ar');
    await panel.button('اختيار جهاز آخر');
    await until(async () => !(await panel.text()).includes('يجري فتح الوكلاء'), 'the list');
    await panel.shot('choose-ar');
    await panel.button('الإعدادات'); await panel.button('English');
    await panel.shot('settings-top');
    await panel.button('Sign out');
    await panel.see('Sign in to Labib');
    await panel.eval('sessionStorage.clear(); setTimeout(() => location.reload(), 50)');
    await new Promise((r) => { setTimeout(r, 800); });
  });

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

  it('shares a tab from the chat; the agent reads it with nothing asked, clicks and types in it', async () => {
    tea = await b.open(site);
    await tea.size(900, 600);
    await panel.eval('window.focus()');
    await panel.button('Share a tab');
    // the tab in front is picked already
    await until(() => panel.eval('[...document.querySelectorAll(".tabrow")].find((x) => x.textContent.includes("Tea shop"))?.querySelector("input").checked'), 'the tab to be picked');
    await panel.shot('share');
    await panel.press('document.querySelector("dialog .btn.main")');
    tab = await until(async () => /Tab (\w+):/.exec((await web('web_tools', {})).text)?.[1], 'the tab at the agent');
    const page = (await web('web_read', { tab_id: tab })).text;
    expect(await panel.eval('document.querySelectorAll(".askcard").length')).toBe(0);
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

  let board: Page, ref = '';
  const holding: (() => void)[] = [];
  it('the page in front goes with a message: the agent sees it, and works in it with a real mouse and keyboard', async () => {
    board = await b.open(`${site}/board`);
    pc.runtime.reply = () => new Promise((r) => { holding.push(() => r('Done with the board.')); });
    await until(() => panel.eval('document.querySelector(".pagechip")?.innerText.trim() === "Board"'), 'the page beside the message');
    await panel.type('document.querySelector(".composer textarea")', 'What is on this page?');
    await panel.shot('page-chip');
    await panel.button('Send');
    const prompt = await until(() => { const p = JSON.stringify(pc.runtime.prompts.at(-1)); return p.includes('What is on this page?') ? p : null; }, 'the message at the agent');
    ref = /looking at the tab (c\d+)/.exec(prompt)![1]!;
    // the person asked about it: the agent goes ahead
    let page = (await web('web_read', { tab_id: ref })).text;
    expect(page).toContain('Editor');
    expect(await panel.eval('document.querySelectorAll(".askcard").length')).toBe(0);

    expect((await web('web_type', { tab_id: ref, ref: refOf(page, 'Size'), text: 'large' })).text).toContain('Typed into');
    expect(await board.eval('document.querySelector("#size").value')).toBe('l');
    const no = await web('web_type', { tab_id: ref, ref: refOf((await web('web_read', { tab_id: ref })).text, 'Size'), text: 'huge' });
    expect(no).toMatchObject({ isError: true }); expect(no.text).toContain('Small');

    const shot = (await web('web_screenshot', { tab_id: ref })) as { text: string; image?: { data: string; mimeType: string } };
    expect(shot.image?.mimeType).toBe('image/jpeg');
    if (process.env.LABIB_SHOTS) writeFileSync(join(process.env.LABIB_SHOTS, 'agent-sees.jpg'), Buffer.from(shot.image!.data, 'base64'));
    const [, w] = /(\d+) × (\d+) pixels/.exec(shot.text)!.map(Number) as [number, number, number];
    const k = w / (await board.eval<number>('innerWidth'));
    const click = await web('web_click', { tab_id: ref, x: 450 * k, y: 230 * k, how: 'double' });
    expect(click.isError).toBeFalsy();
    expect(await board.eval('at')).toEqual([[450, 230, 1], [450, 230, 2]]);

    // the mouse a person holds: it drags, presses its other button and turns its wheel
    const drag = await web('web_mouse', { tab_id: ref, do: 'drag', x: 100 * k, y: 100 * k, to_x: 300 * k, to_y: 200 * k });
    expect(drag.isError).toBeFalsy();
    const drawn = await board.eval<number[][]>('drawn');
    expect(drawn.length).toBeGreaterThan(3); expect(drawn.at(-1)).toEqual([300, 200]);
    await board.shot('pointer');
    expect((await web('web_mouse', { tab_id: ref, do: 'right_click', x: 200 * k, y: 100 * k })).isError).toBeFalsy();
    expect(await board.eval('right')).toBe(1);
    expect((await web('web_mouse', { tab_id: ref, do: 'scroll', x: 200 * k, y: 100 * k, dy: 240 })).isError).toBeFalsy();
    expect(await until(() => board.eval<number>('rolled'), 'the wheel')).toBeGreaterThan(0);

    // at another zoom the same point is still the same point
    await panel.eval(`chrome.tabs.query({ url: '${site}/board' }).then(([t]) => chrome.tabs.setZoom(t.id, 1.5))`);
    await new Promise((r) => { setTimeout(r, 400); });
    page = (await web('web_read', { tab_id: ref })).text;
    await web('web_click', { tab_id: ref, ref: refOf(page, 'More'), how: 'hover' });
    page = (await web('web_read', { tab_id: ref })).text;
    await panel.eval(`chrome.tabs.query({ url: '${site}/board' }).then(([t]) => chrome.tabs.setZoom(t.id, 1))`);
    expect(page).toContain('Archive');
    await web('web_click', { tab_id: ref, ref: refOf(page, 'Archive') });
    expect(await board.eval('document.title')).toBe('Archived');

    // an editor that draws its own text: the cursor put there, then typing where it is
    const at = await board.eval<[number, number]>('(() => { const r = document.querySelector("#ed").getBoundingClientRect(); return [r.x + 40, r.y + 20]; })()');
    const again = (await web('web_screenshot', { tab_id: ref })).text;
    const k2 = Number(/(\d+) × /.exec(again)![1]) / (await board.eval<number>('innerWidth'));
    await web('web_click', { tab_id: ref, x: at[0] * k2, y: at[1] * k2 });
    await web('web_type', { tab_id: ref, text: 'Hi, نورة\nBye' });
    await web('web_key', { tab_id: ref, key: 'Enter' });
    await web('web_key', { tab_id: ref, key: 'Ctrl+B' });
    await web('web_key', { tab_id: ref, key: 'ArrowDown', times: 2 });
    expect(await board.eval('typed')).toBe('Hi, نورة|Bye¶<b><ArrowDown><ArrowDown>');
    expect((await web('web_key', { tab_id: ref, key: 'Ctrl+V' })).isError).toBe(true);
    // what the person typed of a card is dots in a picture, and as it was after it
    expect(await board.eval('document.querySelector("#card").style.cssText')).toBe('');
  }, 60_000);

  it('a dialog of the page’s is the person’s to answer, and the agent hears of it at once', async () => {
    const page = (await web('web_read', { tab_id: ref })).text;
    const r = await web('web_click', { tab_id: ref, ref: refOf(page, 'Leave') });
    expect(r).toMatchObject({ isError: true, text: expect.stringContaining('Leave the board?') });
    await board.send('Page.handleJavaScriptDialog', { accept: false });
    await until(async () => (await web('web_read', { tab_id: ref })).text.includes('Editor'), 'the page to answer again');
  });

  it('it opens a page beside theirs, goes back in it, and closes it; the turn’s end takes the mouse away', async () => {
    const open = web('web_open', { url: `${site}/` });
    const text = (await open).text;
    // allowed in this chat already: not asked again
    expect(text).toContain('Tea shop'); expect(text).toContain('new tab of the user\'s own Chrome');
    const mine = /Tab (c\d+):/.exec(text)![1]!;
    expect(mine).not.toBe(ref);
    // it isn't in front, and is seen and used all the same
    const front = () => panel.eval(`chrome.tabs.query({ active: true }).then((t) => t.map((x) => x.title))`);
    expect(await front()).not.toContain('Tea shop');
    expect(((await web('web_screenshot', { tab_id: mine })) as { image?: unknown }).image).toBeTruthy();
    const page = (await web('web_read', { tab_id: mine })).text;
    expect((await web('web_click', { tab_id: mine, ref: refOf(page, 'Like') })).text).toContain('Liked true');
    await web('web_open', { url: `${site}/board`, tab_id: mine });
    expect((await web('web_nav', { tab_id: mine, action: 'back' })).text).toContain('Tea shop');
    await web('web_nav', { tab_id: mine, action: 'show' });
    expect(await front()).toContain('Tea shop');
    await web('web_nav', { tab_id: ref, action: 'show' });
    expect((await web('web_close', { tab_id: mine })).text).toContain('is closed');
    await until(() => panel.eval(`chrome.tabs.query({ title: 'Tea shop' }).then((t) => t.length === 1)`), 'the tab to go');
    expect(await panel.eval('chrome.debugger.getTargets().then((t) => t.filter((x) => x.attached && x.url.endsWith("/board")).length)')).toBeGreaterThan(0);
    await panel.shot('page-working');
    for (const go of holding) go();
    // (a hidden tab draws no answer: the real panel is beside the page, never behind it)
    await panel.send('Page.bringToFront');
    await panel.see('Done with the board.');
    await panel.see('One page is shared');
    await panel.shot('page-resting');
    expect(await web('web_open', { url: `${site}/`, where: 'chrome' })).toMatchObject({ isError: true });
    await panel.button('Stop sharing');
    await until(async () => (await panel.eval('document.querySelectorAll(".sharedbar").length')) === 0, 'the panel to forget it');
    pc.runtime.reply = () => 'Done.';
  }, 60_000);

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
    // folded under its heading until that is pressed
    expect(await panel.eval('!!document.querySelector(".at input")')).toBe(false);
    await panel.shot('settings');
    await panel.button('Link your replies on X');
    await panel.type('document.querySelector(".at input")', 'labib');
    await panel.eval(`(() => { const s = [...document.querySelectorAll('select')].at(-1); Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set.call(s, ${JSON.stringify(a.botId)}); s.dispatchEvent(new Event('change', { bubbles: true })); })()`);
    await panel.press('[...document.querySelectorAll(".switch")].find((x) => x.textContent.includes("Send my replies to the agent"))');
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
    await panel.see('Sent'); await panel.shot('settings-x');
  });

  const lists = () => panel.eval<string[]>('[...document.querySelectorAll(".scrollbox")].map((e) => e.innerText)');
  const said = 'document.querySelector(".composer textarea")';
  it('what an agent does on the way is never shown: one plain line while it works, its words after', async () => {
    await panel.button('Back');
    await panel.see('Dana');
    await panel.press('[...document.querySelectorAll(".rowbtn")].find((x) => x.innerText.includes("Dana"))');
    await panel.type(said, 'a long job');
    await panel.button('Send');
    // all of it, though the next step began while it was still being written out
    await panel.see('I’ll pull the three reports and compare them.');
    await panel.see('Thinking');
    const session = pc.runtime.prompts.at(-1)!.sessionId;
    expect((await lists())[0]).not.toMatch(/Read reports|step/i);
    await panel.shot('chat-working');
    (pc.runtime as unknown as { ends: Map<string, () => void> }).ends.get(session)!();
    await until(async () => !(await panel.text()).includes('Thinking'), 'the turn to end');
    expect((await lists())[0]).not.toMatch(/Read reports|step/i);
  });

  it('a new chat is empty, however often one is started, and so is the way back to an old one', async () => {
    for (let i = 0; i < 3; i++) {
      await panel.button('New chat');
      await until(async () => { const l = await lists(); return l.length === 1 && !l[0]!.includes('three reports'); }, 'one empty chat');
      expect(await panel.eval('document.querySelectorAll(".composer").length')).toBe(1);
      // a chat nobody wrote in is the new chat itself: a word makes the next one another
      await panel.type(said, `Hello ${i}`); await panel.button('Send');
      await until(async () => (await lists())[0]!.includes(`Hello ${i}`) && !(await lists())[0]!.includes(`Hello ${i - 1}`), 'its own words alone');
    }
    await panel.shot('chat-new');
    await panel.button('Chats');
    await panel.press('[...document.querySelectorAll("dialog .menu button")].at(-1)');
    await until(async () => { const l = await lists(); return l.length === 1 && l[0]!.includes('Order some tea') && !l[0]!.includes('Hello'); }, 'the first chat alone');
    const g = await pc.owner.call('groups.create', { name: 'Tea room', botIds: [a.botId] });
    await pc.owner.call('groups.update', { id: g.id, patch: { pinned: true } });
    await panel.button('Back');
    await panel.see('Tea room');
    await panel.press('[...document.querySelectorAll(".tile")].find((x) => x.innerText.includes("Tea room"))');
    for (let i = 0; i < 2; i++) {
      await panel.type(said, `Room ${i}`); await panel.button('Send');
      await until(async () => (await lists())[0]!.includes(`Room ${i}`), 'the words in the room');
      await panel.button('New chat');
      await until(async () => { const l = await lists(); return l.length === 1 && !l[0]!.includes('Room'); }, 'one empty room');
    }
    await panel.button('Back');
  }, 60_000);

  it('the pinned ones are tiles in the middle; the rest are rows without dates, each name beside its avatar', async () => {
    await pc.owner.call("bots.create", { name: "سند", providerId: pc.core.services.bots.list()[0]!.providerId } as never);
    await panel.see('سند');
    const at = (sel: string) => panel.eval<{ x: number; r: number; w: number }[]>(`[...document.querySelectorAll(${JSON.stringify(sel)})].map((e) => { const b = e.getBoundingClientRect(); return { x: b.x, r: b.right, w: b.width }; })`);
    const tiles = await at('.tile');
    expect(tiles.length).toBeGreaterThan(0); expect(tiles.length).toBeLessThan(3);
    const middle = (tiles[0]!.x + tiles.at(-1)!.r) / 2, body = (await at('.body'))[0]!;
    expect(Math.abs(middle - (body.x + body.r) / 2)).toBeLessThan(8);
    expect(await panel.eval('document.querySelectorAll(".body time").length')).toBe(0);
    await panel.shot('home');
  });

  it('is Arabic from right to left when asked, and light and dark', async () => {
    await panel.button('Settings');
    await panel.button('العربية');
    await until(() => panel.eval('document.documentElement.dir === "rtl"'), 'the turn');
    await panel.shot('settings-ar');
    await panel.button('ربط ردودك على منصة X');
    await panel.eval('document.querySelector(".body").scrollTo(0, 9999)'); await panel.shot('settings-ar-end');
    await panel.eval('document.querySelector(".body").scrollTo(0, 0)');
    const all = '[...document.querySelectorAll(".switch")].find((x) => x.textContent.includes("لجميع المواقع"))';
    expect(await panel.eval(`${all}.querySelector('input').checked`)).toBe(true);
    await panel.press(all);
    await panel.see('لا توجد مواقع مضافة حاليا');
    await panel.shot('settings-ar-asks');
    await panel.press(all);
    await panel.button('فاتح');
    await panel.button('رجوع');
    await panel.see('Dana');
    await panel.shot('home-ar-light');
    // a name in either script starts at the avatar's side
    expect(await panel.eval(`[...document.querySelectorAll('.rowbtn')].every((r) => { const n = document.createRange(); n.selectNodeContents(r.querySelector('b')); return r.querySelector('.face').getBoundingClientRect().left - n.getBoundingClientRect().right < 20; })`)).toBe(true);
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
