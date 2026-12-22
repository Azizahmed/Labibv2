/**
 * One document of a shared tab, as the page steps of @labib/webmcp need it. Everything runs in the extension's isolated
 * world (the page's scripts can't see it) and is pinned to one document by its id: a page that navigates between the
 * person's yes and the step is another document, and the step then fails instead of landing there.
 *
 * Input is the browser's own mouse and keyboard (./debug.ts) where Chrome allows it on the tab; where it doesn't, the
 * page's own events and `execCommand`, which most pages take as well.
 */
import { pageTools, type OpAnswer, type PageDriver, type PageOp } from '@labib/webmcp/page-tools';
import { CodedError } from '../shared/failure';
import type { Debug } from './debug';

type World = 'ISOLATED';
const WORLD: World = 'ISOLATED';

/** a click at a point of the page: the pointer and mouse events a person's click makes, then the click itself */
export function clickAt(x: number, y: number): boolean {
  let doc: Document | ShadowRoot = document;
  let el: Element | null = null;
  let px = x, py = y;
  for (let depth = 0; depth < 12; depth++) {
    el = doc.elementFromPoint(px, py);
    if (!el) return false;
    if (el.shadowRoot && el.shadowRoot !== doc) {
      const inner = el.shadowRoot.elementFromPoint(px, py);
      if (inner && inner !== el) { doc = el.shadowRoot; continue; }
    }
    if (el.tagName === 'IFRAME' || el.tagName === 'FRAME') {
      let d: Document | null = null;
      try { d = (el as HTMLIFrameElement).contentDocument; } catch { d = null; }
      if (d) {
        const r = el.getBoundingClientRect();
        const cs = getComputedStyle(el);
        px -= r.left + el.clientLeft + (parseFloat(cs.paddingLeft) || 0);
        py -= r.top + el.clientTop + (parseFloat(cs.paddingTop) || 0);
        doc = d;
        continue;
      }
    }
    break;
  }
  if (!el) return false;
  const view = el.ownerDocument.defaultView ?? window;
  const base = { bubbles: true, cancelable: true, composed: true, view, clientX: px, clientY: py, button: 0 };
  const pointer = { ...base, pointerId: 1, pointerType: 'mouse', isPrimary: true };
  el.dispatchEvent(new PointerEvent('pointerover', pointer));
  el.dispatchEvent(new MouseEvent('mouseover', base));
  el.dispatchEvent(new PointerEvent('pointerdown', { ...pointer, buttons: 1 }));
  const go = el.dispatchEvent(new MouseEvent('mousedown', { ...base, buttons: 1, detail: 1 }));
  if (go) (el.closest('a[href],button,input,select,textarea,[tabindex],[contenteditable]') as HTMLElement | null)?.focus?.({ preventScroll: true });
  el.dispatchEvent(new PointerEvent('pointerup', pointer));
  el.dispatchEvent(new MouseEvent('mouseup', { ...base, detail: 1 }));
  if (typeof (el as HTMLElement).click === 'function') (el as HTMLElement).click();
  else el.dispatchEvent(new MouseEvent('click', { ...base, detail: 1 }));
  return true;
}

/** text into the field in focus, as an input method commits it */
export function insertText(text: string): boolean {
  let doc: Document = document;
  let el: Element | null = doc.activeElement;
  for (let i = 0; i < 12 && el; i++) {
    if (el.shadowRoot?.activeElement) { el = el.shadowRoot.activeElement; continue; }
    if (el.tagName === 'IFRAME' || el.tagName === 'FRAME') {
      let d: Document | null = null;
      try { d = (el as HTMLIFrameElement).contentDocument; } catch { d = null; }
      if (d) { doc = d; el = d.activeElement; continue; }
    }
    break;
  }
  return text === '' ? doc.execCommand('delete') : doc.execCommand('insertText', false, text);
}

/** Enter in the field in focus: its events, and unless the page took them, what the browser would do with it */
export function pressEnter(): boolean {
  let doc: Document = document;
  let el: Element | null = doc.activeElement;
  for (let i = 0; i < 12 && el; i++) {
    if (el.shadowRoot?.activeElement) { el = el.shadowRoot.activeElement; continue; }
    if (el.tagName === 'IFRAME' || el.tagName === 'FRAME') {
      let d: Document | null = null;
      try { d = (el as HTMLIFrameElement).contentDocument; } catch { d = null; }
      if (d) { doc = d; el = d.activeElement; continue; }
    }
    break;
  }
  if (!el) return false;
  const o = { key: 'Enter', code: 'Enter', keyCode: 13, which: 13, bubbles: true, cancelable: true, composed: true };
  let go = el.dispatchEvent(new KeyboardEvent('keydown', o));
  if (go) go = el.dispatchEvent(new KeyboardEvent('keypress', o));
  if (go) {
    const form = (el as HTMLInputElement).form;
    if (el.tagName === 'TEXTAREA' || (el as HTMLElement).isContentEditable) doc.execCommand(el.tagName === 'TEXTAREA' ? 'insertLineBreak' : 'insertParagraph');
    else if (el.tagName === 'INPUT' && form) {
      const button = [...form.elements].find((b) => ((b.tagName === 'BUTTON' && (b as HTMLButtonElement).type === 'submit') || (b.tagName === 'INPUT' && /^(submit|image)$/.test((b as HTMLInputElement).type)))) as HTMLButtonElement | undefined;
      if (button) { if (!button.disabled) button.click(); } else form.requestSubmit();
    }
  }
  el.dispatchEvent(new KeyboardEvent('keyup', o));
  return true;
}

export interface TabPage { documentId: string; url: string }

/** The document the tab shows now, and where it is, read in the page itself. */
export async function pageOf(tabId: number): Promise<TabPage> {
  const [r] = await chrome.scripting.executeScript({ target: { tabId }, world: WORLD, func: () => location.href });
  if (!r?.documentId || typeof r.result !== 'string') throw new CodedError('no_page');
  return { documentId: r.documentId, url: r.result };
}

export interface DriverOptions { signal: AbortSignal; pause?: (ms: number) => Promise<void>; /** on for this tab already */ real?: Debug | undefined; /** the one that is, or may be: a dialog of the page's is told by it */ debug?: Debug | undefined }

export function tabDriver(tabId: number, page: TabPage, o: DriverOptions): PageDriver {
  const pause = o.pause ?? ((ms: number) => new Promise<void>((r) => { setTimeout(r, ms); }));
  // `undefined`: the document is gone (the page went elsewhere, or the tab closed)
  const inPage = async <A extends unknown[], R>(func: (...a: A) => R, args: A): Promise<Awaited<R> | undefined> => {
    o.signal.throwIfAborted();
    const run = chrome.scripting.executeScript({ target: { tabId, documentIds: [page.documentId] }, world: WORLD, func: func as (...a: unknown[]) => R, args }).then(([r]) => r?.result as Awaited<R>, () => undefined);
    return o.debug ? o.debug.guard(tabId, run) : run;
  };
  const real = o.real;
  // the browser's input goes to whatever the tab shows: only while that is still this document
  const here = async (): Promise<boolean> => (await inPage(() => true, [])) === true;
  return {
    async run(op: PageOp): Promise<unknown> {
      const r = (await inPage(pageTools as (op: PageOp) => unknown, [op])) as OpAnswer | undefined;
      if (r !== undefined && r !== null) return r;
      // after a click or Enter that is what success looks like; before one the ref is no longer good
      if (op.op === 'delivered') return { ok: true, delivered: true, navigated: true };
      if (op.op === 'submitFallback') return { ok: true, how: 'input', navigated: true };
      return { ok: false, error: 'stale' };
    },
    async click(x, y, c) {
      if (!real) { if (c?.still && !(await c.still())) return false; await inPage(clickAt, [x, y]); if (c?.times === 2) await inPage(clickAt, [x, y]); return undefined; }
      return real.click(tabId, x, y, { ...(c?.times ? { times: c.times } : {}), still: async () => (await here()) && (!c?.still || (await c.still())) });
    },
    async insertText(text) { if (!real) await inPage(insertText, [text]); else if (await here()) await real.insertText(tabId, text); },
    async key(key) { if (real) { if (await here()) await real.press(tabId, key); } else if (key === 'Enter') await inPage(pressEnter, []); else await inPage(insertText, ['']); },
    ...(real ? {
      async hover(x: number, y: number) { if (await here()) await real.hover(tabId, x, y); },
      async press(key: string) { if (await here()) await real.press(tabId, key); },
      async typeKeys(text: string) { if (await here()) await real.typeKeys(tabId, text); },
    } : {}),
    async pause(ms) { o.signal.throwIfAborted(); await pause(ms); },
    settle: () => settled(tabId, o.signal, pause),
  };
}

/** Until what an action set off has loaded: a page that starts to load soon is waited for, a while at most. */
export async function settled(tabId: number, signal: AbortSignal, pause: (ms: number) => Promise<void> = (ms) => new Promise((r) => { setTimeout(r, ms); }), maxMs = 12_000): Promise<void> {
  await pause(250);
  for (let waited = 0; waited < maxMs; waited += 250) {
    signal.throwIfAborted();
    const t = await chrome.tabs.get(tabId).catch(() => null);
    if (!t || t.status !== 'loading') return;
    await pause(250);
  }
}
