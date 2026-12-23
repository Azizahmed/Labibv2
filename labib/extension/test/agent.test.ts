/**
 * A real agent, a real browser and a real page: the person asks about the page in front of them, and the answer has to
 * come from it. Runs when `LABIB_BROWSER` is a Chromium browser and `LABIB_AGENT` an agent installed and signed in on this
 * machine (its provider id: `claude-code`, `codex`…); it uses that sign-in for one short question. `LABIB_PAGE` is the page.
 */
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import type { Server } from 'node:http';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { harness, type Harness } from '../../server/test/helpers';
import { Browser, until, type Page } from './chromium';
import { computer, type Computer } from './stack';

const exe = process.env.LABIB_BROWSER, provider = process.env.LABIB_AGENT;
const PAGE = process.env.LABIB_PAGE ?? 'https://www.aljazeera.com/';

describe.skipIf(!exe || !provider)('a real agent and the page in front', () => {
  let h: Harness, api: Server, pc: Computer, b: Browser, panel: Page, out: string;
  beforeAll(async () => {
    const { serve } = createRequire(resolve('../server/package.json'))('@hono/node-server') as { serve(o: unknown, f: (i: { port: number }) => void): Server };
    let app: { fetch: (r: Request) => Response | Promise<Response> } | null = null;
    const base = await new Promise<string>((r) => { api = serve({ fetch: (q: Request) => app!.fetch(q), port: 0, hostname: '127.0.0.1' }, (i) => r(`http://127.0.0.1:${i.port}`)); });
    h = await harness({ PUBLIC_URL: base });
    app = h.app as never;
    const bridgePath = resolve('../../packages/mcp-bridge/dist/bridge.mjs');
    execFileSync(process.execPath, ['build.mjs'], { cwd: resolve('../../packages/mcp-bridge'), stdio: 'ignore' });
    pc = await computer({ api: base, token: await h.signIn('nora@example.com', { name: 'Nora’s PC', platform: 'windows' }), bridgePath });
    out = mkdtempSync(join(tmpdir(), 'labib-built-'));
    execFileSync(process.execPath, ['scripts/build.mjs'], { env: { ...process.env, LABIB_API: base, LABIB_OUT: out } });
    const m = JSON.parse(readFileSync(join(out, 'manifest.json'), 'utf8'));
    writeFileSync(join(out, 'manifest.json'), JSON.stringify({ ...m, host_permissions: [...m.host_permissions, `${new URL(PAGE).origin}/*`] }));
    b = new Browser(exe!);
    await b.load(out);
    panel = await b.open(`chrome-extension://${b.id}/panel.html`);
    await panel.size(380, 760);
    await panel.send('Emulation.setFocusEmulationEnabled', { enabled: true });
    await panel.send('Page.startScreencast', { format: 'jpeg', quality: 1, maxWidth: 10, maxHeight: 10 });
    b.on((x) => { if (x.method === 'Page.screencastFrame' && x.sessionId === panel.sessionId) void panel.send('Page.screencastFrameAck', { sessionId: x.params.sessionId }).catch(() => undefined); });
  }, 60_000);
  afterAll(async () => { await b?.close(); await pc?.stop(); api?.close(); if (out) rmSync(out, { recursive: true, force: true }); });

  it('reads it, once allowed, and answers from it', async () => {
    await panel.type('document.querySelector("input[name=identifier]")', 'nora@example.com');
    await panel.button('Send to my Labib apps');
    const [r] = await until(async () => { const { items } = await pc.owner.call('signin.list', {}); return items.length ? items : null; }, 'the request on the computer');
    await pc.owner.call('signin.answer', { id: r!.id, approve: true });
    await panel.see('Nora’s PC', 20_000);
    await pc.core.services.providers.refresh();
    const known = await until(() => pc.core.services.providers.list().find((p) => p.id === provider && p.installed), `${provider} on this machine`, 20_000);
    await pc.owner.call('bots.create', { name: 'Reader', providerId: known.id } as never);
    await panel.see('Reader');
    await panel.press('[...document.querySelectorAll(".rowbtn")].find((x) => x.innerText.includes("Reader"))');
    const page = await b.open(PAGE);
    await until(() => page.eval('document.readyState !== "loading" && document.body.innerText.length > 500'), 'the page', 30_000);
    await panel.type('document.querySelector(".composer textarea")', 'إيش هو الخبر الرئيسي لهذه الصفحة؟ اكتب عنوانه كما هو في الصفحة.');
    await panel.button('Send');
    await until(async () => { const text = await panel.text(); return text.includes('Allow once') || (/error|sign in/i.test(text) && !text.includes('Thinking') && text); }, 'the question about the site', 90_000);
    await panel.shot('agent-asks');
    await panel.button('Allow once');
    const bot = pc.core.services.bots.list().find((x) => x.name === 'Reader')!;
    const thread = pc.core.services.threads.list().find((x) => x.botId === bot.id)!;
    await until(() => !['running', 'waiting'].includes(pc.core.services.threads.get(thread.id)!.status), 'the answer', 150_000);
    await panel.send('Page.bringToFront');
    await new Promise((x) => { setTimeout(x, 1500); });
    await panel.shot('agent-answers');
    const { messages } = await pc.owner.call('threads.history', { id: thread.id, limit: 10 });
    const last = messages.filter((x) => x.role === 'agent').at(-1)!;
    const said = last.parts.map((p) => (p.type === 'text' ? p.text : '')).join('\n');
    const tools = last.parts.flatMap((p) => (p.type === 'tool_call' ? [p.title] : []));
    console.log(JSON.stringify({ said, tools }, null, 1));
    // its words hold a headline of this very page
    const headlines = await page.eval<string[]>('[...document.querySelectorAll("h1, h2, h3")].map((e) => e.innerText.replace(/\\s+/g, " ").trim()).filter((t) => t.length > 20)');
    const flat = said.replace(/\s+/g, ' ');
    expect(headlines.some((t) => flat.includes(t)), `${said}\n---\n${headlines.slice(0, 8).join('\n')}`).toBe(true);
  }, 300_000);
});
