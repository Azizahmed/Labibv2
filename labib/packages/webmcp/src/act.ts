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
  click(x: number, y: number): Promise<void>;
  /** text typed into the focused field, as an input method commits it */
  insertText(text: string): Promise<void>;
  key(key: 'Enter' | 'Backspace'): Promise<void>;
  /** a short wait for the page to take the input in */
  pause(ms: number): Promise<void>;
  /** after an action: until what it set off (a page loading) is done, a while at most */
  settle(): Promise<void>;
}

export type PageAction =
  | { kind: 'click'; ref: string; token: string }
  | { kind: 'type'; ref: string; token: string; text: string; submit?: boolean; /** the person has just allowed this secret field (labib/extension) */ secret?: boolean }
  | { kind: 'scroll'; direction: 'up' | 'down'; ref?: string; token?: string };

export interface ActOutcome {
  ok: boolean;
  error?: 'stale' | 'secret' | 'not-typable' | 'disabled';
  secret?: SecretKind;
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

const fail = (a: OpAnswer): ActOutcome => ({ ok: false, ...(a.error ? { error: a.error } : {}), ...(a.secret ? { secret: a.secret } : {}), ...(a.label ? { label: a.label } : {}) });

export async function runAction(d: PageDriver, a: PageAction): Promise<ActOutcome> {
  const step = async (op: PageOp) => ((await d.run(op)) ?? { ok: false, error: 'stale' }) as OpAnswer;

  if (a.kind === 'click') {
    const p = await step({ op: 'point', ref: a.ref, token: a.token });
    if (!p.ok) return fail(p);
    let how: ActOutcome['how'] = 'input';
    if (p.covered || p.x === undefined || p.y === undefined) {
      const f = await step({ op: 'clickFallback', ref: a.ref, token: a.token });
      if (!f.ok) return fail(f);
      how = 'fallback';
    } else {
      await d.click(p.x, p.y);
      await d.pause(120);
      const seen = await step({ op: 'delivered', token: a.token });
      if (!seen.delivered) {
        const f = await step({ op: 'clickFallback', ref: a.ref, token: a.token });
        if (f.ok) how = 'fallback';
      }
    }
    await d.settle();
    return { ok: true, how, ...(p.label ? { label: p.label } : {}) };
  }

  if (a.kind === 'type') {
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
