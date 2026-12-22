/**
 * A small DOM for the page tools' tests (the workspace has neither jsdom nor happy-dom): enough of a document, its
 * elements, layout, hit testing, focus and events for `pageTools` (../src/outline.ts) to run on fixture HTML as it runs
 * in a page. It is not a browser: the HTML is well-formed fixtures, the layout is one element per 16 px row unless
 * `data-rect="x,y,w,h"` places it, and a page's script is whatever the test attaches to the window.
 *
 *  - `style="display:none|visibility:hidden|pointer-events:none|overflow-y:auto"` and `hidden` are read;
 *  - `<iframe srcdoc="…">` is a same-origin frame (as in a browser), `<iframe src="https://other…">` a cross-origin one;
 *  - a real click (`clickAt`) goes to what `elementFromPoint` finds there, as a mouse's would.
 */

/* eslint-disable @typescript-eslint/no-explicit-any */
const VOID = new Set(['input', 'br', 'img', 'meta', 'link', 'hr', 'source', 'area', 'base', 'col', 'embed', 'wbr']);
const BLOCK = new Set(['div', 'p', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'li', 'ul', 'ol', 'form', 'section', 'article', 'header', 'footer', 'main', 'nav', 'table', 'tr', 'br', 'label', 'fieldset', 'body', 'html', 'details', 'summary', 'iframe']);
const NOT_SHOWN = new Set(['head', 'script', 'style', 'title', 'meta', 'link', 'template', 'noscript']);

const decode = (s: string) => s.replace(/&(amp|lt|gt|quot|#39|nbsp);/g, (_m, e: string) => ({ amp: '&', lt: '<', gt: '>', quot: '"', '#39': "'", nbsp: ' ' } as Record<string, string>)[e]!);

export class MEvent {
  target: any = null;
  currentTarget: any = null;
  defaultPrevented = false;
  stopped = false;
  path: any[] = [];
  key?: string;
  bubbles: boolean;
  cancelable: boolean;
  isTrusted = false;
  constructor(public type: string, init: any = {}) {
    this.bubbles = !!init.bubbles;
    this.cancelable = !!init.cancelable;
    if (init.key) this.key = init.key;
  }
  preventDefault() { if (this.cancelable) this.defaultPrevented = true; }
  stopPropagation() { this.stopped = true; }
  stopImmediatePropagation() { this.stopped = true; }
  composedPath() { return [...this.path]; }
}

type Listener = { type: string; fn: (e: MEvent) => void; capture: boolean };

class MTarget {
  listeners: Listener[] = [];
  addEventListener(type: string, fn: any, o?: any) { this.listeners.push({ type, fn, capture: o === true || !!(o && o.capture) }); }
  removeEventListener(type: string, fn: any, o?: any) {
    const capture = o === true || !!(o && o.capture);
    this.listeners = this.listeners.filter((l) => !(l.type === type && l.fn === fn && l.capture === capture));
  }
  fire(e: MEvent, capture: boolean) {
    for (const l of [...this.listeners]) if (l.type === e.type && l.capture === capture) { e.currentTarget = this; l.fn.call(this, e); }
  }
}

export class MText {
  nodeType = 3;
  parentNode: MElement | null = null;
  constructor(public data: string) {}
  get textContent() { return this.data; }
}

export class MElement extends MTarget {
  nodeType = 1;
  tagName: string;
  attrs = new Map<string, string>();
  childNodes: (MElement | MText)[] = [];
  parentNode: MElement | MDocument | null = null;
  ownerDocument!: MDocument;
  order = 0;
  shadowRoot: any = null;
  contentDocument: MDocument | null = null;
  scrollTop = 0;
  private _value: string | undefined;
  private _checked: boolean | undefined;
  selected = false;
  constructor(tag: string) { super(); this.tagName = tag.toUpperCase(); }

  get tag() { return this.tagName.toLowerCase(); }
  getAttribute(n: string) { return this.attrs.has(n) ? this.attrs.get(n)! : null; }
  hasAttribute(n: string) { return this.attrs.has(n); }
  setAttribute(n: string, v: string) { this.attrs.set(n, String(v)); }
  removeAttribute(n: string) { this.attrs.delete(n); }
  get id() { return this.getAttribute('id') ?? ''; }
  get children(): MElement[] { return this.childNodes.filter((c): c is MElement => c instanceof MElement); }
  get parentElement(): MElement | null { return this.parentNode instanceof MElement ? this.parentNode : null; }
  get isConnected(): boolean {
    let n: any = this;
    while (n instanceof MElement) n = n.parentNode;
    return n instanceof MDocument;
  }
  contains(o: any): boolean {
    for (let n = o; n; n = n.parentNode) if (n === this) return true;
    return false;
  }
  getRootNode() { return this.ownerDocument; }
  /** `tag` or `tag[attribute]` */
  closest(sel: string): MElement | null {
    const [, tag, a] = /^(\w+)(?:\[(\w+)\])?$/.exec(sel)!;
    for (let n: any = this; n instanceof MElement; n = n.parentNode) if (n.tag === tag && (!a || n.hasAttribute(a))) return n;
    return null;
  }
  /** tags only: `input, textarea` */
  querySelectorAll(sel: string): MElement[] { const tags = sel.split(',').map((x) => x.trim()); return (this.descendants() as MElement[]).filter((e) => tags.includes(e.tag)); }
  get textContent(): string { return this.childNodes.map((c) => c.textContent).join(''); }
  set textContent(v: string) { const t = new MText(String(v)); t.parentNode = this; this.childNodes = [t]; }
  get innerText(): string { return this.ownerDocument.defaultView.textOf(this).replace(/\n{3,}/g, '\n\n').trim(); }
  get hidden() { return this.hasAttribute('hidden'); }
  get disabled() { return this.hasAttribute('disabled'); }
  get readOnly() { return this.hasAttribute('readonly'); }
  get multiple() { return this.hasAttribute('multiple'); }
  get type() { return (this.getAttribute('type') ?? 'text').toLowerCase(); }
  get href() { const h = this.getAttribute('href') ?? ''; try { return new URL(h, this.ownerDocument.location.href).href; } catch { return h; } }
  get isContentEditable(): boolean {
    for (let n: any = this; n instanceof MElement; n = n.parentNode) {
      if (n.hasAttribute('contenteditable')) return n.getAttribute('contenteditable') !== 'false';
    }
    return false;
  }
  get value(): string {
    if (this.tag === 'select') { const o = this.options[this.selectedIndex]; return o ? o.getAttribute('value') ?? o.textContent : ''; }
    if (this._value !== undefined) return this._value;
    if (this.tag === 'textarea') return this.textContent;
    return this.getAttribute('value') ?? '';
  }
  set value(v: string) { this._value = String(v); }
  get checked(): boolean { return this._checked ?? this.hasAttribute('checked'); }
  set checked(v: boolean) { this._checked = !!v; }
  get options(): any[] { return this.descendants().filter((e) => e.tag === 'option').map((o) => Object.assign(o, { text: o.textContent })); }
  get selectedIndex(): number { const i = this.options.findIndex((o) => o.hasAttribute('selected')); return i < 0 ? 0 : i; }
  get labels(): MElement[] {
    const d = this.ownerDocument;
    const out = d.all().filter((l) => l.tag === 'label' && this.id && l.getAttribute('for') === this.id);
    const wrap = this.closest('label');
    if (wrap && !out.includes(wrap)) out.push(wrap);
    return out;
  }
  get control(): MElement | null {
    if (this.tag !== 'label') return null;
    const f = this.getAttribute('for');
    if (f) return this.ownerDocument.getElementById(f);
    return this.descendants().find((e) => ['input', 'select', 'textarea'].includes(e.tag)) ?? null;
  }
  get form(): MElement | null { return this.closest('form'); }
  requestSubmit() { this.ownerDocument.defaultView.submit(this); }
  descendants(): MElement[] { return this.children.flatMap((c) => [c, ...c.descendants()]); }
  get clientLeft() { return 0; }
  get clientTop() { return 0; }
  get scrollHeight() { return Number(this.getAttribute('data-scroll-height') ?? 0); }
  get clientHeight() { return this.getBoundingClientRect().height; }

  getBoundingClientRect() {
    const w = this.ownerDocument.defaultView;
    if (!w.rendered(this)) return { left: 0, top: 0, width: 0, height: 0, right: 0, bottom: 0, x: 0, y: 0 };
    const dr = this.getAttribute('data-rect');
    const [x, y, width, height] = dr ? dr.split(',').map(Number) as [number, number, number, number] : [10, 10 + this.order * 16, 300, 14];
    const top = y - (this.ownerDocument.scrollingElement.scrollTop || 0);
    return { left: x, top, width, height, right: x + width, bottom: top + height, x, y: top };
  }
  scrollIntoView() { this.ownerDocument.defaultView.intoView += 1; }
  focus() {
    const d = this.ownerDocument;
    if (d.activeElement === this) return;
    d.activeElement = this;
    this.dispatchEvent(new MEvent('focus'));
  }
  blur() { if (this.ownerDocument.activeElement === this) this.ownerDocument.activeElement = this.ownerDocument.body; }
  select() { this.ownerDocument.defaultView.selectedAll = this; }
  /** HTMLElement.click(): a script's click (not trusted) */
  click() { this.ownerDocument.defaultView.activate(this, false); }
  dispatchEvent(e: MEvent): boolean {
    const path: any[] = [];
    for (let n: any = this; n; n = n.parentNode) path.push(n);
    const win = this.ownerDocument.defaultView;
    path.push(win);
    e.target = this;
    e.path = path;
    for (const n of [...path].reverse()) { if (e.stopped) break; n.fire(e, true); }
    for (const n of path) { if (e.stopped) break; if (n === this || e.bubbles) n.fire(e, false); }
    return !e.defaultPrevented;
  }
}

export class MDocument extends MTarget {
  nodeType = 9;
  documentElement!: MElement;
  activeElement: MElement | null = null;
  defaultView!: MWindow;
  location: { href: string; origin: string };
  scrollingElement = { scrollTop: 0, scrollHeight: 0, clientHeight: 0 };
  constructor(url: string) { super(); this.location = { href: url, origin: new URL(url).origin }; }
  get baseURI() { return this.location.href; }
  get children() { return [this.documentElement]; }
  get body(): MElement { return this.documentElement.children.find((c) => c.tag === 'body')!; }
  get title() { return this.all().find((e) => e.tag === 'title')?.textContent.trim() ?? ''; }
  all(): MElement[] { return [this.documentElement, ...this.documentElement.descendants()]; }
  querySelectorAll(sel: string): MElement[] { return this.documentElement.querySelectorAll(sel); }
  getElementById(id: string) { return this.all().find((e) => e.id === id) ?? null; }
  elementFromPoint(x: number, y: number): MElement | null {
    let hit: MElement | null = null;
    for (const e of this.all()) {
      if (!this.defaultView.rendered(e) || /pointer-events:\s*none/.test(e.getAttribute('style') ?? '')) continue;
      if (e.tag === 'html' || e.tag === 'body') continue;
      const r = e.getBoundingClientRect();
      if (x >= r.left && x < r.right && y >= r.top && y < r.bottom) hit = e;
    }
    return hit ?? this.body;
  }
  createRange() { return { selectNodeContents: (n: any) => { this.defaultView.selectedAll = n; } }; }
}

export class MWindow extends MTarget {
  document: MDocument;
  innerWidth = 1200;
  innerHeight = 800;
  frameElement: MElement | null = null;
  Event = MEvent;
  MouseEvent = MEvent;
  KeyboardEvent = MEvent;
  URL = URL;
  /** what the tests look at */
  intoView = 0;
  selectedAll: any = null;
  submitted: MElement[] = [];
  trustedClicks = 0;
  constructor(public url: string) { super(); this.document = new MDocument(url); this.document.defaultView = this; }
  get location() { return this.document.location; }
  /** a srcdoc frame's origin is its parent's, as in a browser */
  get origin(): string { return this.frameElement ? this.frameElement.ownerDocument.defaultView.origin : this.document.location.origin; }

  getComputedStyle(el: MElement) {
    const st = el.getAttribute('style') ?? '';
    const get = (p: string) => new RegExp(`${p}:\\s*([a-z-]+)`).exec(st)?.[1];
    return {
      display: NOT_SHOWN.has(el.tag) || el.hasAttribute('hidden') ? 'none' : get('display') ?? (BLOCK.has(el.tag) ? 'block' : 'inline'),
      visibility: get('visibility') ?? 'visible',
      overflowY: get('overflow-y') ?? 'visible',
      paddingLeft: '0px', paddingTop: '0px',
    };
  }
  rendered(el: MElement): boolean {
    for (let n: any = el; n instanceof MElement; n = n.parentNode) if (this.getComputedStyle(n).display === 'none') return false;
    return true;
  }
  textOf(el: MElement | MText): string {
    if (el instanceof MText) return el.data;
    if (!this.rendered(el) || this.getComputedStyle(el).visibility === 'hidden' && !el.children.length) return '';
    if (el.tag === 'iframe') return '';
    const inner = el.childNodes.map((c) => this.textOf(c)).join('');
    return BLOCK.has(el.tag) ? `\n${inner}\n` : inner;
  }
  scrollBy(a: any, b?: number) {
    const dy = typeof a === 'object' ? Number(a.top ?? 0) : Number(b ?? 0);
    const se = this.document.scrollingElement;
    se.scrollTop = Math.max(0, Math.min(se.scrollTop + dy, Math.max(0, se.scrollHeight - this.innerHeight)));
  }
  getSelection() { return { removeAllRanges: () => undefined, addRange: () => undefined }; }

  /** a click's default action, after its events: a checkbox toggles, a submit button sends its form */
  activate(el: MElement, trusted: boolean) {
    const e = new MEvent('click', { bubbles: true, cancelable: true });
    e.isTrusted = trusted;
    if (trusted) this.trustedClicks += 1;
    if (!el.dispatchEvent(e)) return;
    const target = el.tag === 'label' ? el.control ?? el : el;
    if (target.tag === 'input' && (target.type === 'checkbox' || target.type === 'radio')) target.checked = target.type === 'radio' ? true : !target.checked;
    if (target !== el) target.dispatchEvent(new MEvent('click', { bubbles: true }));
    const isSubmit = (target.tag === 'button' && (target.getAttribute('type') ?? 'submit') === 'submit') || (target.tag === 'input' && target.type === 'submit');
    if (isSubmit && target.form) this.submit(target.form);
  }
  submit(form: MElement) {
    if (form.dispatchEvent(new MEvent('submit', { bubbles: true, cancelable: true }))) this.submitted.push(form);
  }

  // the real input a browser sends (the tests' PageDriver): a mouse at (x, y), text at the focus, a key
  clickAt(x: number, y: number) {
    const hit = this.document.elementFromPoint(x, y);
    if (hit) this.activate(hit, true);
  }
  insertText(text: string) {
    const el = this.document.activeElement;
    if (!el || el === this.document.body) return;
    if (el.tag === 'input' || el.tag === 'textarea') el.value = this.selectedAll === el ? text : el.value + text;
    else if (el.isContentEditable) el.textContent = text;
    el.dispatchEvent(new MEvent('input', { bubbles: true }));
  }
  key(key: string) {
    const el = this.document.activeElement ?? this.document.body;
    const e = new MEvent('keydown', { bubbles: true, cancelable: true, key });
    e.isTrusted = true;
    if (!el.dispatchEvent(e)) return;
    if (key === 'Backspace' && (el.tag === 'input' || el.tag === 'textarea') && this.selectedAll === el) el.value = '';
    if (key === 'Enter' && el.tag === 'input' && el.form) this.submit(el.form);
  }
}

/** a document from fixture HTML, at `url` */
export function parseHtml(html: string, url = 'https://form.example/'): MWindow {
  const win = new MWindow(url);
  const doc = win.document;
  const root = new MElement('html');
  root.ownerDocument = doc;
  root.parentNode = doc;
  doc.documentElement = root;
  let order = 0;
  const stack: MElement[] = [root];
  const re = /<!--[\s\S]*?-->|<!doctype[^>]*>|<\/([a-zA-Z0-9-]+)\s*>|<([a-zA-Z0-9-]+)((?:\s+[^\s"'>/=]+(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+))?)*)\s*(\/?)>|([^<]+)/gi;
  const ATTR = /([^\s"'>/=]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+)))?/g;
  let m: RegExpExecArray | null;
  const top = () => stack[stack.length - 1]!;
  while ((m = re.exec(html))) {
    if (m[1]) {
      const tag = m[1].toLowerCase();
      const i = stack.map((e) => e.tag).lastIndexOf(tag);
      if (i > 0) stack.length = i;
    } else if (m[2]) {
      const tag = m[2].toLowerCase();
      if (tag === 'html') continue;
      const el = new MElement(tag);
      el.ownerDocument = doc;
      el.order = order++;
      for (const a of (m[3] ?? '').matchAll(ATTR)) el.attrs.set(a[1]!.toLowerCase(), decode(a[2] ?? a[3] ?? a[4] ?? ''));
      el.parentNode = top();
      top().childNodes.push(el);
      if (!VOID.has(tag) && !m[4]) stack.push(el);
    } else if (m[5]) {
      const t = new MText(decode(m[5]));
      t.parentNode = top();
      top().childNodes.push(t);
    }
  }
  if (!root.children.some((c) => c.tag === 'body')) {
    const body = new MElement('body');
    body.ownerDocument = doc;
    body.parentNode = root;
    body.childNodes = root.childNodes.filter((c) => !(c instanceof MElement && c.tag === 'head'));
    for (const c of body.childNodes) c.parentNode = body;
    root.childNodes = [...root.childNodes.filter((c) => c instanceof MElement && c.tag === 'head'), body];
  }
  // frames: srcdoc is this site's, src another's (unless it is this site)
  for (const f of doc.all().filter((e) => e.tag === 'iframe')) {
    const src = f.getAttribute('src');
    if (f.hasAttribute('srcdoc') || (src && new URL(src, url).origin === doc.location.origin)) {
      const inner = parseHtml(f.getAttribute('srcdoc') ?? '', src ? new URL(src, url).href : url);
      inner.frameElement = f;
      f.contentDocument = inner.document;
    }
  }
  const bottom = Math.max(0, ...doc.all().map((e) => { const r = e.getBoundingClientRect(); return r.bottom; }));
  doc.scrollingElement.scrollHeight = Math.max(win.innerHeight, bottom);
  doc.activeElement = doc.body;
  return win;
}
/* eslint-enable @typescript-eslint/no-explicit-any */
