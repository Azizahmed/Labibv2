/** A real Chromium browser with the built extension in it, driven over its debugging pipe (no package for it). */
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

type Msg = { id?: number; method?: string; params?: any; result?: any; error?: { message: string }; sessionId?: string };
export const sleep = (ms: number) => new Promise<void>((r) => { setTimeout(r, ms); });
export async function until<T>(f: () => T | Promise<T>, what: string, ms = 10_000): Promise<NonNullable<T>> {
  const end = Date.now() + ms;
  for (;;) { const v = await f(); if (v) return v as NonNullable<T>; if (Date.now() > end) throw new Error(`waited for ${what}`); await sleep(60); }
}

export class Page {
  constructor(private b: Browser, readonly targetId: string, readonly sessionId: string) {}
  send(method: string, params: unknown = {}): Promise<any> { return this.b.send(method, params, this.sessionId); }
  async eval<T = any>(e: string): Promise<T> {
    const r = await this.send('Runtime.evaluate', { expression: e, awaitPromise: true, returnByValue: true, userGesture: true });
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text);
    return r.result.value as T;
  }
  text(): Promise<string> { return this.eval('document.body.innerText'); }
  see(words: string, ms?: number): Promise<unknown> { return until(async () => (await this.text()).includes(words), `“${words}” on the page`, ms).catch(async (e) => { throw new Error(`${e.message}; it says:\n${await this.text()}\n${this.b.logs.join('\n')}`); }); }
  /** a real press at the middle of what `find` (an expression) gives */
  async press(find: string): Promise<void> {
    // a sheet still sliding in is waited for, as a person does
    const where = (): Promise<[number, number] | null> => this.eval(`(() => { const e = ${find}; if (!e || e.disabled || document.getAnimations().some((a) => a.playState === 'running' && a.effect.target.contains(e))) return null; e.scrollIntoView({ block: 'nearest' }); const r = e.getBoundingClientRect(); return r.width ? [r.x + r.width / 2, r.y + r.height / 2] : null; })()`);
    let last = '';
    const at = await until(async () => { const p = await where(); const same = p && String(p) === last; last = String(p); return same ? p : null; }, `something to press: ${find}`, 6000).catch(async (e) => { throw new Error(`${e.message}\nthe page says:\n${await this.text()}\n${this.b.logs.join('\n')}`); });
    await this.pressAt(at[0], at[1]);
  }
  async pressAt(x: number, y: number): Promise<void> { for (const type of ['mousePressed', 'mouseReleased']) await this.send('Input.dispatchMouseEvent', { type, x, y, button: 'left', clickCount: 1 }); }
  /** a button by its name or its words */
  button(name: string): Promise<void> { const n = JSON.stringify(name); return this.press(`[...document.querySelectorAll('button')].find((b) => b.getAttribute('aria-label') === ${n} || b.innerText.trim() === ${n} || b.innerText.trim().startsWith(${n}))`); }
  async type(find: string, text: string): Promise<void> { await this.press(find); await this.send('Input.insertText', { text }); }
  /** where a button inside a closed shadow root is, as only the browser itself can say */
  async pierced(words: string): Promise<[number, number] | null> {
    const { root } = await this.send('DOM.getDocument', { depth: -1, pierce: true });
    const walk = (n: any): any => { if (n.nodeName === 'BUTTON' && JSON.stringify(n).includes(words)) return n; for (const c of [...(n.children ?? []), ...(n.shadowRoots ?? [])]) { const f = walk(c); if (f) return f; } return null; };
    const b = walk(root);
    if (!b) return null;
    const q = (await this.send('DOM.getBoxModel', { backendNodeId: b.backendNodeId })).model.content as number[];
    return [(q[0]! + q[4]!) / 2, (q[1]! + q[5]!) / 2];
  }
  async shot(name: string): Promise<void> { if (!process.env.LABIB_SHOTS) return; const { data } = await this.send('Page.captureScreenshot', { format: 'png' }); writeFileSync(join(process.env.LABIB_SHOTS, `${name}.png`), Buffer.from(data, 'base64')); }
  size(width: number, height: number): Promise<unknown> { return this.send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1.5, mobile: false }); }
}

export class Browser {
  id = '';
  logs: string[] = [];
  private n = 0;
  private buf = '';
  private waiting = new Map<number, { ok(v: any): void; no(e: Error): void }>();
  private subs = new Set<(m: Msg) => void>();
  private dir = mkdtempSync(join(tmpdir(), 'labib-browser-'));
  private p;
  constructor(exe: string, args: string[] = []) {
    this.p = spawn(exe, ['--headless=new', '--no-first-run', '--no-default-browser-check', `--user-data-dir=${this.dir}`, '--remote-debugging-pipe', '--enable-unsafe-extension-debugging', '--window-size=1200,900', '--lang=en-US', ...args, 'about:blank'], { stdio: ['ignore', 'ignore', 'ignore', 'pipe', 'pipe'] });
    (this.p.stdio[4] as NodeJS.ReadableStream).on('data', (d) => {
      this.buf += d;
      for (let i; (i = this.buf.indexOf('\0')) >= 0;) { const m = JSON.parse(this.buf.slice(0, i)) as Msg; this.buf = this.buf.slice(i + 1); if (m.id) { const w = this.waiting.get(m.id); this.waiting.delete(m.id); if (m.error) w?.no(new Error(m.error.message)); else w?.ok(m.result); } else for (const s of this.subs) s(m); }
    });
    this.on((m) => {
      if (m.method === 'Runtime.exceptionThrown') this.logs.push(m.params.exceptionDetails.exception?.description ?? m.params.exceptionDetails.text);
      if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') this.logs.push(m.params.args.map((a: any) => a.value ?? a.description).join(' '));
      if (m.method === 'Log.entryAdded' && m.params.entry.level === 'error') this.logs.push(`${m.params.entry.text} ${m.params.entry.url ?? ''}`);
    });
  }
  on(f: (m: Msg) => void): void { this.subs.add(f); }
  send(method: string, params: unknown = {}, sessionId?: string): Promise<any> {
    return new Promise((ok, no) => {
      const id = ++this.n;
      const t = setTimeout(() => { this.waiting.delete(id); no(new Error(`no answer to ${method}`)); }, 15_000);
      this.waiting.set(id, { ok: (v) => { clearTimeout(t); ok(v); }, no: (e) => { clearTimeout(t); no(new Error(`${method}: ${e.message}`)); } });
      (this.p.stdio[3] as NodeJS.WritableStream).write(`${JSON.stringify({ id, method, params, ...(sessionId ? { sessionId } : {}) })}\0`);
    });
  }
  async load(path: string): Promise<string> { this.id = (await this.send('Extensions.loadUnpacked', { path })).id; return this.id; }
  async targets(): Promise<{ targetId: string; type: string; url: string }[]> { return (await this.send('Target.getTargets')).targetInfos; }
  async attach(targetId: string): Promise<Page> { const { sessionId } = await this.send('Target.attachToTarget', { targetId, flatten: true }); const p = new Page(this, targetId, sessionId); await p.send('Runtime.enable'); await p.send('Log.enable').catch(() => undefined); return p; }
  async open(url: string, before?: (p: Page) => Promise<unknown>): Promise<Page> { const { targetId } = await this.send('Target.createTarget', { url: before ? 'about:blank' : url }); const p = await this.attach(targetId); await p.send('Page.enable'); if (before) { await before(p); await p.send('Page.navigate', { url }); } return p; }
  async close(): Promise<void> { await this.send('Browser.close').catch(() => undefined); await new Promise<void>((r) => { if (this.p.exitCode !== null) r(); else { this.p.once('exit', () => r()); setTimeout(() => { this.p.kill(); r(); }, 4000); } }); try { rmSync(this.dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); } catch { /* the system clears its temp folder */ } }
}
