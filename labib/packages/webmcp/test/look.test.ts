/** `look`: the facts of an element that Labib in Chrome's gate goes by before an action, read from the page itself. */
import { describe, expect, it } from 'vitest';
import { runAction } from '../src/act';
import type { ElementLook, OpAnswer, PageRead } from '../src/outline';
import { domDriver, pageToolsFromText } from './fakePage';
import { parseHtml } from './miniDom';

function page(html: string) {
  const dom = parseHtml(`<title>T</title><body>${html}</body>`, 'https://site.example/');
  const read = pageToolsFromText({ op: 'read', maxChars: 1000, maxItems: 100 }, dom) as PageRead;
  const ref = (name: string) => read.items.find((i) => i.name === name)!.ref!;
  const look = (name: string) => (pageToolsFromText({ op: 'look', ref: ref(name), token: read.token }, dom) as OpAnswer).look as ElementLook;
  return { dom, read, ref, look };
}

describe('what an action would touch', () => {
  it('a sign-in form’s button and its fields say a password is near', () => {
    const p = page('<form action="/login"><input name="user" aria-label="User"><input type="password" aria-label="Password"><button>Continue</button></form><a href="/about">About</a>');
    expect(p.look('Continue')).toMatchObject({ tag: 'button', submits: true, near: ['password'] });
    expect(p.look('User')).toMatchObject({ submits: true, near: ['password'] });
    expect(p.look('Password')).toMatchObject({ secret: 'password' });
  });
  it('a card field, a download link, and a file picker', () => {
    const p = page('<form><input autocomplete="cc-number" aria-label="Card"><button type="button">Help</button></form><a href="/r.pdf" download>Report</a><input type="file" aria-label="Photo">');
    expect(p.look('Card')).toMatchObject({ secret: 'card' });
    expect(p.look('Help').submits).toBeUndefined();
    expect(p.look('Report')).toMatchObject({ download: true, href: 'https://site.example/r.pdf' });
    expect(p.look('Photo')).toMatchObject({ file: true });
  });
  it('a secret field is typed into only when the action says the person allowed it, and never read back', async () => {
    const p = page('<input type="password" aria-label="Password">');
    const a = { kind: 'type' as const, ref: p.ref('Password'), token: p.read.token, text: 'pw-1' };
    expect(await runAction(domDriver(p.dom), a)).toMatchObject({ ok: false, error: 'secret', secret: 'password' });
    const done = await runAction(domDriver(p.dom), { ...a, secret: true });
    expect(done).toMatchObject({ ok: true });
    expect(done.value).toBeUndefined();
    expect(JSON.stringify(pageToolsFromText({ op: 'read', maxChars: 1000, maxItems: 100 }, p.dom))).not.toContain('pw-1');
  });
});

describe('the element at a point, or in focus', () => {
  const step = (dom: ReturnType<typeof parseHtml>, op: object) => pageToolsFromText(op as never, dom) as OpAnswer;
  it('gets a ref that an action takes, and one that no longer has the keyboard is refused', async () => {
    const p = page('<input aria-label="One"><input aria-label="Two">');
    const [one, two] = (p.dom.document as any).querySelectorAll('input');
    one.focus();
    const f = step(p.dom, { op: 'find' });
    expect(f).toMatchObject({ ok: true, label: 'textbox "One"', field: true, ref: p.ref('One'), token: p.read.token });
    const type = { kind: 'type' as const, ref: f.ref!, token: f.token!, text: 'hi', here: true };
    expect(await runAction(domDriver(p.dom), type)).toMatchObject({ ok: true }); expect(one.value).toBe('hi');
    two.focus();
    expect(await runAction(domDriver(p.dom), type)).toEqual({ ok: false, error: 'stale' }); expect(two.value).toBe('');
    expect(await runAction(domDriver(p.dom), { kind: 'key', ref: f.ref!, token: f.token!, key: 'a' })).toEqual({ ok: false, error: 'no-keyboard' });
  });
  it('a secret field in focus takes nothing the person did not allow', async () => {
    const p = page('<input type="password" aria-label="Password">'); (p.dom.document as any).querySelectorAll('input')[0].focus();
    const f = step(p.dom, { op: 'find' }); expect(f.secret).toBe('password');
    expect(await runAction(domDriver(p.dom), { kind: 'type', ref: f.ref!, token: f.token!, text: 'x', here: true })).toMatchObject({ ok: false, error: 'secret' });
  });
  it('says which button Enter presses', () => { expect(page('<form><input aria-label="Quantity"><button type="button">Help</button><button>Buy now</button></form>').look('Quantity')).toMatchObject({ submits: true, sends: 'Buy now' }); });
});
