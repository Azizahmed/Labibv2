/**
 * The steps of a page action (`web_click`, `web_type`, `web_scroll`), between the page's isolated world
 * (./outline.ts, `run`) and the real input the browser sends (`click`, `insertText`, `key`). Electron's browser
 * (./electron.ts) and the tests' fake give the same `PageDriver`, so both go through these steps.
 *
 * A click is a real mouse click at the element's centre, after it is scrolled into view. When something covers the
 * element there, or the click did not reach it, the element's own `click()` is used instead. Typing focuses the field,
 * selects what is in it and inserts the text (`insertText`), so it replaces the value as a person's typing would; a
 * field the typing did not reach gets the value as a script would set it. Enter that does not reach the field sends
 * its form.
 */
import type { OpAnswer, PageOp, SecretKind } from './outline';

export interface PageDriver {
  /** one step of `pageTools` in the page's isolated world */
  run(op: PageOp): Promise<unknown>;
  /** a real left click at (x, y): CSS px of the page's viewport */
  /** `still`: whether the point still lands on the element, asked once the pointer is there; `false` back: it didn't, and nothing was pressed */
  click(x: number, y: number, o?: { times?: number; still?: () => Promise<boolean> }): Promise<void | false>;
  /** the pointer rests at (x, y); a browser without it has no `hover` */
  hover?(x: number, y: number): Promise<void>;
  /** any key or shortcut (./keys.ts); `false`: this browser has no real keyboard to press it on now */
  press?(key: string): Promise<void | false>;
  /** text typed key by key where the cursor is (an editor that draws its own text hears keys, not an input method) */
  typeKeys?(text: string): Promise<void>;
  /** text typed into the focused field, as an input method commits it */
  insertText(text: string): Promise<void>;
  key(key: 'Enter' | 'Backspace'): Promise<void>;
  /** a short wait for the page to take the input in */
  pause(ms: number): Promise<void>;
  /** after an action: until what it set off (a page loading) is done, a while at most */
  settle(): Promise<void>;
}

export type PageAction =
  /** `at`: that point of it instead of its centre; `how`: twice, or only the pointer over it */
  | { kind: 'click'; ref: string; token: string; at?: { x: number; y: number }; how?: 'double' | 'hover' }
  /** a key or a shortcut, while the keyboard is in `ref` */
  | { kind: 'key'; ref: string; token: string; key: string; times?: number }
  /** `here`: at the cursor, beside what is there, instead of in its place */
  | { kind: 'type'; ref: string; token: string; text: string; submit?: boolean; here?: boolean; /** the person has just allowed this secret field (labib/extension) */ secret?: boolean }
  | { kind: 'scroll'; direction: 'up' | 'down'; ref?: string; token?: string };

export interface ActOutcome {
  ok: boolean;
  error?: 'stale' | 'secret' | 'not-typable' | 'disabled' | 'no-option' | 'no-keyboard';
  secret?: SecretKind;
  /** what a list has to pick from, when the text named none of it */
  options?: string[];
  /** `button "Send"`, as the page names the element */
  label?: string;
  /** `input`: real input reached it; `fallback`: the element's own click, or the value set as a script would */
  how?: 'input' | 'fallback';
  /** typing: Enter sent the form (`form`), or reached the field (`input`) */
  submitted?: 'input' | 'form' | 'event';
  /** scrolling: the page or a box in it moved */
  moved?: boolean;
  /** typing: what the field holds afterwards (never a secret field's: those are refused) */
  value?: string;
}

const fail = (a: OpAnswer): ActOutcome => ({ ok: false, ...(a.error ? { error: a.error } : {}), ...(a.secret ? { secret: a.secret } : {}), ...(a.label ? { label: a.label } : {}), ...(a.options ? { options: a.options } : {}) }) as ActOutcome;

export async function runAction(d: PageDriver, a: PageAction): Promise<ActOutcome> {
  const step = async (op: PageOp) => ((await d.run(op)) ?? { ok: false, error: 'stale' }) as OpAnswer;

  if (a.kind === 'key') {
    if (!d.press) return { ok: false, error: 'no-keyboard' };
    const here = async () => { const f = await step({ op: 'find' }); return f.ok && f.ref === a.ref && f.token === a.token ? f : null; };
    const f = await here();
    if (!f) return { ok: false, error: 'stale' };
    for (let i = 0; i < Math.max(1, Math.min(a.times ?? 1, 50)); i++) {
      // every press after the first goes to the same element, else it stops there
      if (i && !(await here())) break;
      if ((await d.press(a.key)) === false) return { ok: false, error: 'no-keyboard' };
    }
    await d.pause(120);
    await d.settle();
    return { ok: true, how: 'input', ...(f.label ? { label: f.label } : {}) };
  }

  if (a.kind === 'click') {
    let p = a.at ? await step({ op: 'look', ref: a.ref, token: a.token }) : await step({ op: 'point', ref: a.ref, token: a.token });
    if (!p.ok) return fail(p);
    if (a.at) p = { ok: true, ...(p.label ? { label: p.label } : {}), ...a.at, covered: !(await step({ op: 'hit', ref: a.ref, token: a.token, ...a.at })).ok };
    if (a.how === 'hover') {
      if (!d.hover || p.x === undefined || p.y === undefined) return { ok: false, error: 'no-keyboard' };
      await d.hover(p.x, p.y);
      await d.pause(400);
      return { ok: true, how: 'input', ...(p.label ? { label: p.label } : {}) };
    }
    let how: ActOutcome['how'] = 'input';
    if (p.covered || p.x === undefined || p.y === undefined) {
      const f = await step({ op: 'clickFallback', ref: a.ref, token: a.token });
      if (!f.ok) return fail(f);
      how = 'fallback';
    } else {
      const { x, y } = p;
      const pressed = await d.click(x, y, { ...(a.how === 'double' ? { times: 2 } : {}), still: async () => (await step({ op: 'hit', ref: a.ref, token: a.token, x, y })).ok });
      await d.pause(120);
      // (at a point of one's own choosing nothing watches the element: the click went where it was aimed)
      const seen = pressed === false ? { delivered: false } : a.at ? { delivered: true } : await step({ op: 'delivered', token: a.token });
      if (!seen.delivered) {
        const f = await step({ op: 'clickFallback', ref: a.ref, token: a.token });
        if (f.ok) how = 'fallback';
      }
    }
    await d.settle();
    return { ok: true, how, ...(p.label ? { label: p.label } : {}) };
  }

  if (a.kind === 'type' && a.here) {
    const f = await step({ op: 'find' });
    if (!f.ok || f.ref !== a.ref || f.token !== a.token) return { ok: false, error: 'stale' };
    if (f.secret && !a.secret) return { ok: false, error: 'secret', secret: f.secret, ...(f.label ? { label: f.label } : {}) };
    if (f.field || !d.typeKeys) await d.insertText(a.text); else await d.typeKeys(a.text);
    if (a.submit) await d.key('Enter');
    await d.pause(150);
    await d.settle();
    return { ok: true, how: 'input', ...(f.label ? { label: f.label } : {}), ...(a.submit ? { submitted: 'input' as const } : {}) };
  }

  if (a.kind === 'type') {
    const list = await step({ op: 'choose', ref: a.ref, token: a.token, text: a.text });
    if (list.ok || list.error === 'no-option') {
      if (!list.ok) return fail(list);
      await d.settle();
      return { ok: true, how: 'input', ...(list.label ? { label: list.label } : {}), ...(list.value !== undefined ? { value: list.value } : {}) };
    }
    const f = await step({ op: 'focus', ref: a.ref, token: a.token, ...(a.secret ? { secret: true } : {}) });
    if (!f.ok) return fail(f);
    if (a.text) await d.insertText(a.text);
    else await d.key('Backspace');
    await d.pause(60);
    const t = await step({ op: 'typed', ref: a.ref, token: a.token, text: a.text });
    if (!t.ok) return fail(t);
    const out: ActOutcome = { ok: true, how: t.how === 'set' ? 'fallback' : 'input', ...(f.label ? { label: f.label } : {}), ...(t.value !== undefined ? { value: t.value } : {}) };
    if (a.submit) {
      await d.key('Enter');
      await d.pause(150);
      const s = await step({ op: 'submitFallback', ref: a.ref, token: a.token });
      if (s.ok && (s.how === 'input' || s.how === 'form' || s.how === 'event')) out.submitted = s.how;
    }
    await d.settle();
    return out;
  }

  const s = await step({ op: 'scroll', direction: a.direction, ...(a.ref ? { ref: a.ref, token: a.token ?? '' } : {}) });
  if (!s.ok) return fail(s);
  await d.pause(150);
  return { ok: true, moved: !!s.moved, ...(s.label ? { label: s.label } : {}) };
}
