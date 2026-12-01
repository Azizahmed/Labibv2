/* eslint-disable @typescript-eslint/no-explicit-any */
import { describe, expect, it } from 'vitest';
import { runAction } from '../src/act';
import type { PageRead } from '../src/outline';
import { outlineLine } from '../src/readout';
import { domDriver, pageToolsFromText as pt } from './fakePage';
import { parseHtml } from './miniDom';

const FORM = `<!doctype html><html><head><title>Sign in ‮evil‬</title><style>.x{color:red}</style><script>var hidden = "script text";</script></head>
<body>
<h1>Welcome to the ‮shop‬</h1>
<nav><a href="/help">Help</a> <a>no href, not a link</a></nav>
<form id="f" action="/login">
  <label for="email">Email</label><input id="email" type="email" placeholder="you@example.com">
  <label>Name <input name="name" value="Sara"></label>
  <input id="pw" type="password" aria-label="Password" value="hunter2-secret">
  <input name="card" autocomplete="cc-number" aria-label="Card">
  <input name="otpCode" aria-label="Code from SMS">
  <input name="footprint" aria-label="Footprint">
  <input type="checkbox" id="remember" checked><label for="remember">Remember me</label>
  <select aria-label="Country"><option value="sa" selected>Saudi Arabia</option><option value="ae">UAE</option></select>
  <textarea aria-label="Note"></textarea>
  <input type="hidden" name="csrf" value="tok">
  <button type="submit">Sign in</button>
  <button disabled>Later</button>
</form>
<div role="button" tabindex="0">Fancy</div>
<div contenteditable="true" title="Message"></div>
<button style="display:none">Gone</button>
<div aria-hidden="true"><button>Hidden from all</button></div>
<button style="visibility:hidden">Invisible</button>
<a href="https://other.example/x"><img alt="Other shop logo"></a>
<button data-rect="10,2000,100,20">Far below</button>
<iframe srcdoc="<body><p>Inside frame</p><button>Frame button</button></body>" data-rect="10,900,300,200"></iframe>
<iframe src="https://ads.example/slot"></iframe>
</body></html>`;

const read = (win: any, o: Partial<{ maxChars: number; maxItems: number }> = {}): PageRead => pt({ op: 'read', maxChars: 12_000, maxItems: 300, ...o }, win);
const byName = (r: PageRead, name: string) => r.items.find((i) => i.name === name)!;

describe('the outline builder (pageTools read, from its own text, over fixture HTML)', () => {
  it('lists what is visible and usable, with roles, names, values and states', () => {
    const r = read(parseHtml(FORM));
    expect(r.items.map(outlineLine)).toEqual([
      '[e1] link "Help" → https://form.example/help',
      '[e2] textbox "Email" (empty)',
      '[e3] textbox "Name" = "Sara"',
      '[e4] password "Password" (filled, the person types this)',
      '[e5] textbox "Card" (empty, the person types this)',
      '[e6] textbox "Code from SMS" (empty, the person types this)',
      '[e7] textbox "Footprint" (empty)',
      '[e8] checkbox "Remember me" (checked)',
      '[e9] combobox "Country" = "Saudi Arabia"',
      '[e10] textbox "Note" (empty)',
      '[e11] button "Sign in"',
      '[e12] button "Later" (disabled)',
      '[e13] button "Fancy"',
      '[e14] textbox "Message" (empty)',
      '[e15] link "Other shop logo" → https://other.example/x',
      '[e16] button "Far below" (below)',
      '[e17] button "Frame button" (below)',
      '[frame] https://ads.example',
    ]);
  });

  it('never returns a secret field\'s value, in the outline or the text', () => {
    const r = read(parseHtml(FORM));
    expect(JSON.stringify(r)).not.toContain('hunter2');
    expect(byName(r, 'Password')).toMatchObject({ role: 'password', secret: 'password', states: ['filled'] });
    expect(byName(r, 'Password').value).toBeUndefined();
    expect(byName(r, 'Card').secret).toBe('card');
    expect(byName(r, 'Code from SMS').secret).toBe('code');
    // a word that only contains "otp" is not a code field
    expect(byName(r, 'Footprint').secret).toBeUndefined();
  });

  it('gives the readable text without scripts, styles, hidden parts or bidi controls, and reads same-origin frames', () => {
    const r = read(parseHtml(FORM));
    expect(r.title).toBe('Sign in evil');
    expect(r.text).toContain('Welcome to the shop');
    expect(r.text).toContain('[frame https://form.example]\nInside frame');
    expect(r.text).not.toMatch(/[‪-‮⁦-⁩]/);
    expect(r.text).not.toContain('script text');
    expect(r.text).not.toContain('color:red');
    expect(r.text).not.toContain('Gone');
  });

  it('cuts the text and the outline at their limits, and says how much there was', () => {
    const r = read(parseHtml(FORM), { maxChars: 10, maxItems: 3 });
    expect(r.text).toHaveLength(10);
    expect(r.textChars).toBeGreaterThan(10);
    expect(r.items).toHaveLength(3);
    expect(r.more).toBeGreaterThan(10);
  });

  it('keeps an element\'s ref across reads, and drops refs that are gone', () => {
    const win = parseHtml(FORM);
    const first = read(win);
    const again = read(win);
    expect(again.token).toBe(first.token);
    expect(again.items.map((i) => i.ref)).toEqual(first.items.map((i) => i.ref));
    win.document.getElementById('email')!.setAttribute('style', 'display:none');
    const third = read(win);
    expect(third.items.find((i) => i.name === 'Email')).toBeUndefined();
    expect(pt({ op: 'point', ref: 'e2', token: third.token }, win)).toEqual({ ok: false, error: 'stale' });
  });

  it('keeps its refs in its own world: nothing is written on the page\'s elements', () => {
    const win = parseHtml(FORM);
    const before = win.document.all().map((el) => [...el.attrs.entries()].join(';'));
    read(win);
    expect(win.document.all().map((el) => [...el.attrs.entries()].join(';'))).toEqual(before);
    expect(Object.keys(win).filter((k) => /labib/i.test(k))).toEqual([]);
  });
});

describe('the page actions (runAction over the page script and real input)', () => {
  it('clicks with real input at the element\'s centre', async () => {
    const win = parseHtml(FORM);
    const r = read(win);
    const box = win.document.getElementById('remember')!;
    expect(await runAction(domDriver(win), { kind: 'click', ref: byName(r, 'Remember me').ref!, token: r.token })).toEqual({ ok: true, how: 'input', label: 'checkbox "Remember me"' });
    expect(box.checked).toBe(false);
    expect(win.trustedClicks).toBe(1);
    expect(win.intoView).toBe(1);
  });

  it('falls back to the element\'s own click when something covers it, or the mouse does not reach it', async () => {
    const win = parseHtml('<button id="b" data-rect="10,10,100,20">Buy</button><div data-rect="0,0,500,500">cookie banner</div>');
    let clicks = 0;
    win.document.getElementById('b')!.addEventListener('click', () => { clicks += 1; });
    const r = read(win);
    expect(await runAction(domDriver(win), { kind: 'click', ref: 'e1', token: r.token })).toMatchObject({ ok: true, how: 'fallback' });
    expect(clicks).toBe(1);
    expect(win.trustedClicks).toBe(0);
    const open = parseHtml('<button id="b">Buy</button>');
    const r2 = read(open);
    expect(await runAction(domDriver(open, { reaches: false }), { kind: 'click', ref: 'e1', token: r2.token })).toMatchObject({ ok: true, how: 'fallback' });
  });

  it('types into a field, replacing what it held, and presses Enter on submit', async () => {
    const win = parseHtml(FORM);
    const r = read(win);
    const name = byName(r, 'Name');
    const out = await runAction(domDriver(win), { kind: 'type', ref: name.ref!, token: r.token, text: 'Omar', submit: true });
    expect(out).toEqual({ ok: true, how: 'input', label: 'textbox "Name"', value: 'Omar', submitted: 'input' });
    expect(win.document.all().find((e) => e.getAttribute('name') === 'name')!.value).toBe('Omar');
    expect(win.submitted.map((f) => f.id)).toEqual(['f']);
  });

  it('sets the value and sends the form when the typing and Enter do not reach the field', async () => {
    const win = parseHtml(FORM);
    let inputs = 0;
    win.document.getElementById('email')!.addEventListener('input', () => { inputs += 1; });
    const r = read(win);
    const out = await runAction(domDriver(win, { reaches: false }), { kind: 'type', ref: byName(r, 'Email').ref!, token: r.token, text: 'a@b.example', submit: true });
    expect(out).toMatchObject({ ok: true, how: 'fallback', value: 'a@b.example', submitted: 'form' });
    expect(inputs).toBe(1);
    expect(win.submitted).toHaveLength(1);
  });

  it('refuses a password, card or one-time-code field, even one that became one after the read', async () => {
    const win = parseHtml(FORM);
    const r = read(win);
    for (const [name, secret] of [['Password', 'password'], ['Card', 'card'], ['Code from SMS', 'code']] as const) {
      expect(await runAction(domDriver(win), { kind: 'type', ref: byName(r, name).ref!, token: r.token, text: '1234' })).toMatchObject({ ok: false, error: 'secret', secret });
    }
    // the page turns a plain field into a password field after the bot read it
    win.document.getElementById('email')!.setAttribute('type', 'password');
    expect(await runAction(domDriver(win), { kind: 'type', ref: byName(r, 'Email').ref!, token: r.token, text: 'x' })).toMatchObject({ ok: false, error: 'secret', secret: 'password' });
    expect(win.document.getElementById('email')!.value).toBe('');
  });

  it('refuses a stale ref: from another document, never read, or not typable', async () => {
    const win = parseHtml(FORM);
    const r = read(win);
    expect(await runAction(domDriver(win), { kind: 'click', ref: 'e2', token: 'another-document' })).toEqual({ ok: false, error: 'stale' });
    expect(await runAction(domDriver(win), { kind: 'click', ref: 'e999', token: r.token })).toEqual({ ok: false, error: 'stale' });
    expect(await runAction(domDriver(win), { kind: 'type', ref: byName(r, 'Sign in').ref!, token: r.token, text: 'x' })).toMatchObject({ ok: false, error: 'not-typable' });
    expect(await runAction(domDriver(win), { kind: 'click', ref: byName(r, 'Later').ref!, token: r.token })).toMatchObject({ ok: false, error: 'disabled' });
  });

  it('clicks inside a same-origin frame, at the point in the top page', async () => {
    const win = parseHtml('<iframe srcdoc="<button id=&quot;in&quot; data-rect=&quot;5,5,50,20&quot;>In</button>" data-rect="100,200,300,100"></iframe>');
    const r = read(win);
    expect(pt({ op: 'point', ref: 'e1', token: r.token }, win)).toMatchObject({ ok: true, x: 130, y: 215, covered: false });
  });

  it('scrolls the page a screen, or brings an element into view', async () => {
    const win = parseHtml(FORM);
    const r = read(win);
    expect(await runAction(domDriver(win), { kind: 'scroll', direction: 'down' })).toMatchObject({ ok: true, moved: true });
    expect(win.document.scrollingElement.scrollTop).toBe(680);
    expect(await runAction(domDriver(win), { kind: 'scroll', direction: 'up' })).toMatchObject({ ok: true, moved: true });
    expect(await runAction(domDriver(win), { kind: 'scroll', direction: 'up' })).toMatchObject({ ok: true, moved: false });
    expect(await runAction(domDriver(win), { kind: 'scroll', direction: 'down', ref: byName(r, 'Far below').ref!, token: r.token })).toMatchObject({ ok: true, label: 'button "Far below"' });
  });
});
