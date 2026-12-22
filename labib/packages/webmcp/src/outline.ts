/**
 * The page tools' side inside a web page (`web_read`, `web_click`, `web_type`, `web_scroll`): one step at a time,
 * `pageTools(op)` reads the page into a numbered outline or prepares an action on one element of it.
 *
 * It runs in an isolated world of the page's main frame (Electron's `executeJavaScriptInIsolatedWorld`, world
 * `PAGE_TOOLS_WORLD`): it shares the page's DOM but none of its JavaScript. The refs it hands out live in that world's
 * own globals, never on the DOM, so the page's scripts can neither see them nor fake them. A ref is stable for an
 * element while the document lives; only the refs of the latest read count, and a new document (a new world) starts
 * a new `token`, so a ref read on the page before is refused instead of landing on another element.
 *
 * The real input (a click at the element's centre, typing) is the main process's (./act.ts runs the steps). This side
 * finds where to click, whether something covers the element, whether the input reached it, and falls back to a
 * script's click or value only when it did not.
 *
 * What leaves the page: the outline (role, accessible name, a field's value, its state) and the readable text. A
 * password, card or one-time-code field's value never does, only whether it is filled; typing into one is refused here
 * as well as in the host. Same-origin frames are read and acted on; a cross-origin frame shows as its site.
 *
 * The function is serialized (its text runs in the page's world), so it must not use anything outside itself.
 */

/** the isolated world the page tools run in (0 is the page's own; Electron's preload world is 999) */
export const PAGE_TOOLS_WORLD = 1130;

/** a field whose value stays with the person */
export type SecretKind = 'password' | 'card' | 'code';

export interface OutlineItem {
  /** absent on a `frame` line */
  ref?: string;
  /** `button`, `link`, `textbox`, `password`, `checkbox`… or `frame` (a cross-origin frame) */
  role: string;
  name: string;
  /** a field's value (never a secret field's) */
  value?: string;
  /** `empty`, `filled`, `checked`, `disabled`, `expanded`… */
  states?: string[];
  /** out of view now */
  where?: 'above' | 'below';
  href?: string;
  secret?: SecretKind;
  /** a cross-origin frame's site */
  site?: string;
}

export interface PageRead {
  token: string;
  title: string;
  items: OutlineItem[];
  /** usable elements past `maxItems` */
  more: number;
  /** the readable text, cut at `maxChars` */
  text: string;
  /** how long the whole text was */
  textChars: number;
  scrollTop: number;
  scrollHeight: number;
  viewHeight: number;
}

export type PageOp =
  | { op: 'read'; maxChars: number; maxItems: number }
  /** click, step 1: into view, and where its centre is in the top page (CSS px), and whether something covers it */
  | { op: 'point'; ref: string; token: string }
  /** click, the fallback: the element's own click() */
  | { op: 'clickFallback'; ref: string; token: string }
  /** whether the real input reached the element since `point` or `focus` */
  | { op: 'delivered'; token: string }
  /** type, step 1: refuse a secret field, focus the field and select what is in it */
  /** (`secret`: the person has just allowed typing into this one, in their own browser: labib/extension) */
  | { op: 'focus'; ref: string; token: string; secret?: boolean }
  /** what an action on the element would touch, for a gate that asks the person first (labib/extension) */
  | { op: 'look'; ref: string; token: string }
  /** type, step 2: the field holds `text`, else it is put in as a script would */
  | { op: 'typed'; ref: string; token: string; text: string }
  /** type, submit's fallback when Enter did not reach the field: the form is sent */
  | { op: 'submitFallback'; ref: string; token: string }
  | { op: 'scroll'; direction: 'up' | 'down'; ref?: string; token?: string }
  /** type, on a list to choose from (`<select>`): the option that says `text` is picked */
  | { op: 'choose'; ref: string; token: string; text: string }
  /** the element at a point of the view, or (no point) the one the keyboard is in: it gets a ref of the latest read */
  | { op: 'find'; x?: number; y?: number }
  /** whether the point still lands on the element */
  | { op: 'hit'; ref: string; token: string; x: number; y: number }
  /** a card or code that was typed shows as dots while a picture of the page is taken */
  | { op: 'veil'; on: boolean };

/** what a step answers (not a read) */
export interface OpAnswer {
  ok: boolean;
  error?: 'stale' | 'secret' | 'not-typable' | 'disabled' | 'no-option' | 'frame';
  secret?: SecretKind;
  /** `find`: the element's ref, and the read it belongs to; `frame`: the other site's frame that is there instead */
  ref?: string;
  token?: string;
  site?: string;
  /** `find`: a plain field (`input`, `textarea`), which takes text whole */
  field?: boolean;
  /** `choose`: what there is to pick */
  options?: string[];
  /** `button "Send"` */
  label?: string;
  x?: number;
  y?: number;
  covered?: boolean;
  focused?: boolean;
  /** the input reached the element; `navigated`: the page is another document now */
  delivered?: boolean;
  navigated?: boolean;
  /** how the step was done in the end: `input` (real input), `set` (as a script), `form`/`event` (submit) */
  how?: 'input' | 'set' | 'form' | 'event' | 'none';
  value?: string;
  matches?: boolean;
  moved?: boolean;
  scrollTop?: number;
  scrollHeight?: number;
  viewHeight?: number;
  look?: ElementLook;
}

/** the facts of an element a gate goes by: read from the page now, not from what an agent said of it */
export interface ElementLook {
  tag: string;
  role: string;
  name: string;
  /** a field whose value stays with the person */
  secret?: SecretKind;
  /** where a link goes */
  href?: string;
  /** a link that saves its target (`download`) */
  download?: boolean;
  /** a file picker */
  file?: boolean;
  /** pressing it (or Enter in it) sends a form */
  submits?: boolean;
  /** the button Enter in it presses, by its name */
  sends?: string;
  /** the secret fields in its form, or, with no form around it, on the page */
  near?: SecretKind[];
}

/* eslint-disable @typescript-eslint/no-explicit-any */
export function pageTools(op: PageOp, g: any = globalThis): any {
  const KEY = '__labibPageTools';
  let st = g[KEY];
  if (!st) {
    st = { token: `${Math.random().toString(36).slice(2, 10)}${Date.now().toString(36)}`, next: 1, ids: new WeakMap(), els: new Map(), latest: new Set(), seen: false, unwatch: null };
    try { Object.defineProperty(g, KEY, { value: st, enumerable: false }); } catch { g[KEY] = st; }
  }
  const doc = g.document;
  const BIDI = /[‪-‮⁦-⁩]/g;
  const CTRL = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g;
  const squash = (s: any, max: number): string => {
    const t = String(s ?? '').replace(BIDI, '').replace(CTRL, '').replace(/\s+/g, ' ').trim();
    return t.length > max ? `${t.slice(0, max - 1)}…` : t;
  };
  const tagOf = (el: any): string => String((el && el.tagName) || '').toLowerCase();
  const attr = (el: any, n: string): string => { try { return String(el.getAttribute(n) ?? ''); } catch { return ''; } };
  const styleOf = (el: any): any => { try { return el.ownerDocument.defaultView.getComputedStyle(el); } catch { return null; } };
  const inputType = (el: any): string => (attr(el, 'type') || 'text').toLowerCase();
  const NOT_TEXT = new Set(['checkbox', 'radio', 'button', 'submit', 'reset', 'image', 'file', 'hidden', 'range', 'color']);
  const ROLES = new Set(['button', 'link', 'checkbox', 'radio', 'tab', 'menuitem', 'menuitemcheckbox', 'menuitemradio', 'option', 'switch', 'textbox', 'searchbox', 'combobox', 'slider', 'spinbutton', 'treeitem', 'listbox']);
  const SKIP = new Set(['script', 'style', 'noscript', 'template', 'head', 'meta', 'link', 'title']);

  const editableRoot = (el: any): boolean => {
    const ce = attr(el, 'contenteditable').toLowerCase();
    return el.hasAttribute && el.hasAttribute('contenteditable') && ce !== 'false';
  };

  const roleOf = (el: any, tag: string): string | null => {
    const aria = attr(el, 'role').trim().split(/\s+/)[0]!.toLowerCase();
    if (tag === 'input') {
      const t = inputType(el);
      if (t === 'hidden') return null;
      if (t === 'password') return 'password';
      if (t === 'checkbox' || t === 'radio') return aria === 'switch' ? 'switch' : t;
      if (t === 'button' || t === 'submit' || t === 'reset' || t === 'image') return 'button';
      if (t === 'file') return 'file';
      if (t === 'range') return 'slider';
      if (t === 'search') return 'searchbox';
      return ROLES.has(aria) && aria !== 'textbox' ? aria : 'textbox';
    }
    if (tag === 'textarea') return 'textbox';
    if (tag === 'select') return el.multiple ? 'listbox' : 'combobox';
    if (tag === 'button') return ROLES.has(aria) ? aria : 'button';
    if (tag === 'a' && el.hasAttribute('href')) return ROLES.has(aria) ? aria : 'link';
    if (tag === 'summary') return 'button';
    if (ROLES.has(aria)) return aria;
    if (editableRoot(el)) return 'textbox';
    return null;
  };

  // a field whose value stays with the person: by its type or autocomplete first, then by what it is called
  const words = (s: string): string => ` ${s.replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase().replace(/[^a-z0-9؀-ۿ]+/g, ' ')} `;
  const secretOf = (el: any, tag: string): any => {
    if (tag === 'input' && inputType(el) === 'password') return 'password';
    if (tag !== 'input' && tag !== 'textarea' && !editableRoot(el)) return undefined;
    const ac = attr(el, 'autocomplete').toLowerCase().split(/\s+/);
    if (ac.includes('current-password') || ac.includes('new-password')) return 'password';
    if (ac.some((x: string) => x.startsWith('cc-'))) return 'card';
    if (ac.includes('one-time-code')) return 'code';
    const hint = words([attr(el, 'name'), attr(el, 'id'), attr(el, 'aria-label'), attr(el, 'placeholder')].join(' '));
    if (/ (otp|totp|2fa|mfa|passcode|one time (code|password|pin)|verification code|security code|auth code) /.test(hint) || /رمز (التحقق|التفعيل)/.test(hint)) return 'code';
    if (/ (cvv|cvc|csc|cvv2|card number|cardnumber|cc number|ccnum|cc num) /.test(hint) || /رقم البطاقة/.test(hint)) return 'card';
    return undefined;
  };

  const textIn = (el: any, max = 200): string => squash(typeof el.innerText === 'string' ? el.innerText : el.textContent, max);
  const findImgAlt = (el: any, depth: number): string => {
    for (const c of Array.from(el.children || []) as any[]) {
      if (tagOf(c) === 'img' && attr(c, 'alt').trim()) return attr(c, 'alt');
      if (depth < 4) { const a = findImgAlt(c, depth + 1); if (a) return a; }
    }
    return '';
  };
  const nameOf = (el: any, tag: string, role: string): string => {
    const aria = attr(el, 'aria-label');
    if (aria.trim()) return squash(aria, 100);
    const by = attr(el, 'aria-labelledby').trim();
    if (by) {
      const d = el.ownerDocument;
      const t = by.split(/\s+/).map((id: string) => d.getElementById(id)).filter(Boolean).map((x: any) => textIn(x)).join(' ');
      if (t.trim()) return squash(t, 100);
    }
    if (tag === 'input' || tag === 'textarea' || tag === 'select') {
      const t = inputType(el);
      if (tag === 'input' && (t === 'submit' || t === 'button' || t === 'reset')) return squash(el.value || (t === 'submit' ? 'Submit' : t === 'reset' ? 'Reset' : ''), 100);
      if (tag === 'input' && t === 'image') return squash(attr(el, 'alt') || attr(el, 'title') || 'Submit', 100);
      const labels = el.labels ? Array.from(el.labels) : [];
      const lt = labels.map((x: any) => textIn(x)).join(' ').trim();
      if (lt) return squash(lt, 100);
      const ph = attr(el, 'placeholder') || attr(el, 'title') || attr(el, 'name');
      return squash(ph, 100);
    }
    if (role === 'textbox' && editableRoot(el)) return squash(attr(el, 'title') || attr(el, 'data-placeholder') || attr(el, 'placeholder'), 100);
    const own = textIn(el, 100);
    if (own) return own;
    const alt = findImgAlt(el, 0);
    if (alt) return squash(alt, 100);
    return squash(attr(el, 'title'), 100);
  };

  const fieldValue = (el: any, tag: string): string => (tag === 'input' || tag === 'textarea' ? String(el.value ?? '') : String((typeof el.innerText === 'string' ? el.innerText : el.textContent) ?? ''));
  const disabledOf = (el: any): boolean => el.disabled === true || attr(el, 'aria-disabled') === 'true';

  const labelOf = (el: any): string => {
    const tag = tagOf(el);
    const role = roleOf(el, tag) || tag;
    const name = nameOf(el, tag, role);
    return name ? `${role} "${name}"` : role;
  };

  const siteOfSrc = (el: any): string => {
    const src = attr(el, 'src');
    try {
      const u = new g.URL(src || 'about:blank', el.ownerDocument.baseURI || (g.location && g.location.href));
      return u.protocol === 'http:' || u.protocol === 'https:' ? u.origin : u.protocol.replace(/:$/, '');
    } catch { return 'unknown'; }
  };

  const cleanText = (s: string): string => s.replace(BIDI, '').replace(CTRL, '').replace(/[ \t ]+/g, ' ').replace(/ *\n */g, '\n').replace(/\n{3,}/g, '\n\n').trim();
  const bodyText = (d: any): string => {
    const b = d && d.body;
    if (!b) return '';
    return cleanText(String((typeof b.innerText === 'string' ? b.innerText : b.textContent) ?? ''));
  };

  const find = (ref: string, token: string): any => {
    if (token !== st.token || !st.latest.has(ref)) return null;
    const el = st.els.get(ref);
    return el && el.isConnected ? el : null;
  };

  const into = (el: any) => {
    try { el.scrollIntoView({ block: 'center', inline: 'center', behavior: 'instant' }); } catch { try { el.scrollIntoView(); } catch { /* no layout */ } }
  };

  // whether a real click at (x, y) of the element's own document lands on it (a label for a field counts)
  const hits = (el: any, x: number, y: number): boolean => {
    let root = el.getRootNode ? el.getRootNode() : el.ownerDocument;
    if (!root || typeof root.elementFromPoint !== 'function') root = el.ownerDocument;
    let h = root.elementFromPoint(x, y);
    while (h && h.shadowRoot) {
      const inner = h.shadowRoot.elementFromPoint(x, y);
      if (!inner || inner === h) break;
      h = inner;
    }
    if (!h) return false;
    if (h === el || (el.contains && el.contains(h))) return true;
    return tagOf(h) === 'label' && h.control === el;
  };

  // what is at a point of the top page's view, through shadow roots and same-origin frames; Labib's own pill is no part of the page
  const deepAt = (x: number, y: number): any => {
    let root = doc;
    let px = x;
    let py = y;
    let el: any = null;
    for (let i = 0; i < 16; i++) {
      const all = typeof root.elementsFromPoint === 'function' ? root.elementsFromPoint(px, py) : [root.elementFromPoint(px, py)];
      const h = Array.from(all).find((e: any) => e && tagOf(e) !== 'labib-shared-tab') as any;
      if (!h) return el;
      if (h.shadowRoot && h !== el) { el = h; root = h.shadowRoot; continue; }
      if (h === el) return el;
      el = h;
      if (tagOf(h) !== 'iframe' && tagOf(h) !== 'frame') return el;
      let d: any = null;
      try { d = h.contentDocument; } catch { d = null; }
      if (!d || !d.body) return el;
      const r = h.getBoundingClientRect();
      const cs = styleOf(h);
      px -= r.left + (h.clientLeft || 0) + (parseFloat(cs && cs.paddingLeft) || 0);
      py -= r.top + (h.clientTop || 0) + (parseFloat(cs && cs.paddingTop) || 0);
      root = d;
    }
    return el;
  };
  // the element the keyboard is in
  const deepActive = (): any => {
    let el = doc.activeElement;
    for (let i = 0; i < 16 && el; i++) {
      if (el.shadowRoot && el.shadowRoot.activeElement) { el = el.shadowRoot.activeElement; continue; }
      if (tagOf(el) !== 'iframe' && tagOf(el) !== 'frame') break;
      let d: any = null;
      try { d = el.contentDocument; } catch { d = null; }
      if (!d || !d.activeElement) break;
      el = d.activeElement;
    }
    return el || doc.body;
  };

  const watch = (el: any, type: string, key?: string) => {
    if (st.unwatch) { try { st.unwatch(); } catch { /* gone */ } }
    st.seen = false;
    const win = el.ownerDocument.defaultView;
    const fn = (e: any) => {
      if (key && e.key !== key) return;
      try {
        const path = typeof e.composedPath === 'function' ? e.composedPath() : [];
        if (path.includes(el) || e.target === el || (el.contains && el.contains(e.target))) st.seen = true;
      } catch { /* a page's odd event */ }
    };
    win.addEventListener(type, fn, true);
    st.unwatch = () => { win.removeEventListener(type, fn, true); st.unwatch = null; };
  };

  const scrollInfo = () => {
    const se = doc.scrollingElement || doc.documentElement || {};
    return { scrollTop: Math.round(se.scrollTop || 0), scrollHeight: Math.round(se.scrollHeight || 0), viewHeight: Math.round(g.innerHeight || 0) };
  };

  switch (op.op) {
    case 'read': {
      const items: OutlineItem[] = [];
      const latest = new Set<string>();
      const els = new Map<string, any>();
      const texts: string[] = [];
      let more = 0;
      let budget = 40_000;
      const viewH = g.innerHeight || 0;
      const add = (el: any, tag: string, role: string, offY: number) => {
        if (items.length >= op.maxItems) { more += 1; return; }
        let ref = st.ids.get(el);
        if (!ref) { ref = `e${st.next++}`; st.ids.set(el, ref); }
        latest.add(ref);
        els.set(ref, el);
        const it: OutlineItem = { ref, role, name: nameOf(el, tag, role) };
        const states: string[] = [];
        const secret = secretOf(el, tag);
        if (secret) it.secret = secret;
        const field = (tag === 'input' && !NOT_TEXT.has(inputType(el))) || tag === 'textarea' || (role === 'textbox' && editableRoot(el));
        if (field) {
          const v = fieldValue(el, tag);
          if (secret) states.push(v ? 'filled' : 'empty');
          else if (v) it.value = squash(v, 120);
          else states.push('empty');
        } else if (tag === 'select') {
          const o = el.options && el.selectedIndex >= 0 ? el.options[el.selectedIndex] : null;
          if (o) it.value = squash(o.text ?? o.textContent, 80);
        }
        if (tag === 'input' && (inputType(el) === 'checkbox' || inputType(el) === 'radio')) states.push(el.checked ? 'checked' : 'unchecked');
        else if (attr(el, 'aria-checked')) states.push(attr(el, 'aria-checked') === 'true' ? 'checked' : 'unchecked');
        if (attr(el, 'aria-expanded')) states.push(attr(el, 'aria-expanded') === 'true' ? 'expanded' : 'collapsed');
        if (attr(el, 'aria-selected') === 'true' || attr(el, 'aria-current') === 'page') states.push('selected');
        if (disabledOf(el)) states.push('disabled');
        else if (el.readOnly === true) states.push('read-only');
        if (states.length) it.states = states;
        if (role === 'link') {
          const href = String(el.href || attr(el, 'href'));
          if (/^https?:/i.test(href)) it.href = squash(href, 160);
        }
        try {
          const r = el.getBoundingClientRect();
          const top = offY + r.top;
          if (top + r.height <= 0) it.where = 'above';
          else if (top >= viewH) it.where = 'below';
        } catch { /* no layout */ }
        items.push(it);
      };
      const shown = (el: any, cs: any): boolean => {
        if (cs && (cs.visibility === 'hidden' || cs.visibility === 'collapse')) return false;
        try { const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0; } catch { return true; }
      };
      const visit = (root: any, offY: number, depth: number) => {
        for (const el of Array.from(root.children || []) as any[]) {
          if (--budget < 0) return;
          const tag = tagOf(el);
          if (SKIP.has(tag)) continue;
          if (attr(el, 'aria-hidden') === 'true' || el.hidden === true) continue;
          const cs = styleOf(el);
          if (cs && cs.display === 'none') continue;
          if (tag === 'iframe' || tag === 'frame') {
            if (!shown(el, cs)) continue;
            let d: any = null;
            try { d = el.contentDocument; } catch { d = null; }
            if (d && d.body && depth < 4) {
              let fy = offY;
              try { fy += el.getBoundingClientRect().top + (el.clientTop || 0); } catch { /* no layout */ }
              // a same-origin frame's site is its document's own (a srcdoc or about:blank frame has its parent's)
              let site = '';
              try { site = String((d.defaultView && d.defaultView.origin) || (d.location && d.location.origin) || ''); } catch { site = ''; }
              if (!/^https?:/.test(site)) site = siteOfSrc(el);
              const t = bodyText(d);
              if (t) texts.push(`[frame ${site}]\n${t}`);
              visit(d.body, fy, depth + 1);
            } else if (items.length < op.maxItems) {
              items.push({ role: 'frame', name: '', site: siteOfSrc(el) });
            } else more += 1;
            continue;
          }
          const role = roleOf(el, tag);
          if (role && shown(el, cs)) add(el, tag, role, offY);
          if (el.shadowRoot) visit(el.shadowRoot, offY, depth);
          visit(el, offY, depth);
        }
      };
      if (doc.body) visit(doc.body, 0, 0);
      st.latest = latest;
      st.els = els;
      const all = [bodyText(doc), ...texts].filter(Boolean).join('\n\n');
      return {
        token: st.token, title: squash(doc.title, 300), items, more,
        text: all.length > op.maxChars ? all.slice(0, op.maxChars) : all, textChars: all.length, ...scrollInfo(),
      } satisfies PageRead;
    }

    case 'point': {
      const el = find(op.ref, op.token);
      if (!el) return { ok: false, error: 'stale' } satisfies OpAnswer;
      const label = labelOf(el);
      if (disabledOf(el)) return { ok: false, error: 'disabled', label } satisfies OpAnswer;
      into(el);
      let r: any;
      try { r = el.getBoundingClientRect(); } catch { r = null; }
      watch(el, 'click');
      if (!r || !(r.width > 0 && r.height > 0)) return { ok: true, label, covered: true } satisfies OpAnswer;
      const x = r.left + r.width / 2;
      const y = r.top + r.height / 2;
      let covered = !hits(el, x, y);
      // the point in the top page: through each same-origin frame the element is in
      let X = x;
      let Y = y;
      let w = el.ownerDocument.defaultView;
      while (w && w.frameElement) {
        const fe = w.frameElement;
        const fr = fe.getBoundingClientRect();
        const fcs = styleOf(fe);
        X += fr.left + (fe.clientLeft || 0) + (parseFloat(fcs && fcs.paddingLeft) || 0);
        Y += fr.top + (fe.clientTop || 0) + (parseFloat(fcs && fcs.paddingTop) || 0);
        w = fe.ownerDocument.defaultView;
        if (!covered && !hits(fe, X, Y)) covered = true;
      }
      return { ok: true, label, x: X, y: Y, covered } satisfies OpAnswer;
    }

    case 'clickFallback': {
      const el = find(op.ref, op.token);
      if (!el) return { ok: false, error: 'stale' } satisfies OpAnswer;
      if (st.unwatch) st.unwatch();
      if (typeof el.click === 'function') el.click();
      else el.dispatchEvent(new g.MouseEvent('click', { bubbles: true, cancelable: true, composed: true }));
      return { ok: true, how: 'set', label: labelOf(el) } satisfies OpAnswer;
    }

    case 'delivered': {
      if (op.token !== st.token) return { ok: true, delivered: true, navigated: true } satisfies OpAnswer;
      const seen = !!st.seen;
      if (st.unwatch) st.unwatch();
      return { ok: true, delivered: seen } satisfies OpAnswer;
    }

    case 'look': {
      const el = find(op.ref, op.token);
      if (!el) return { ok: false, error: 'stale' } satisfies OpAnswer;
      const tag = tagOf(el);
      const role = roleOf(el, tag) || tag;
      const type = tag === 'input' ? inputType(el) : tag === 'button' ? (attr(el, 'type') || 'submit').toLowerCase() : '';
      // an element inside a link or a label acts as it does
      const link = tag === 'a' ? el : typeof el.closest === 'function' ? el.closest('a[href]') : null;
      const form = el.form || (typeof el.closest === 'function' ? el.closest('form') : null);
      const near = new Set<string>();
      const scope = form || doc;
      const fields = typeof scope.querySelectorAll === 'function' ? Array.from(scope.querySelectorAll('input, textarea')) as any[] : [];
      for (const f of fields) {
        const k = secretOf(f, tagOf(f));
        if (!k) continue;
        // on the page at large only what the person can see counts; a form's own always do
        let seen = true;
        if (!form) try { const r = f.getBoundingClientRect(); seen = r.width > 0 && r.height > 0; } catch { seen = true; }
        if (seen) near.add(k);
      }
      const secret = secretOf(el, tag);
      // Enter in a field presses its form's first submit button
      const first = form ? (Array.from(form.querySelectorAll('button, input')) as any[]).find((b: any) => (tagOf(b) === 'button' ? (attr(b, 'type') || 'submit').toLowerCase() : inputType(b)) === 'submit') : null;
      const href = link ? String(link.href || attr(link, 'href')) : '';
      const textField = (tag === 'input' && !NOT_TEXT.has(inputType(el))) || tag === 'textarea';
      const look: ElementLook = {
        tag, role, name: nameOf(el, tag, role),
        ...(secret ? { secret } : {}),
        ...(href ? { href: squash(href, 2000) } : {}),
        ...(link && link.hasAttribute('download') ? { download: true } : {}),
        ...(type === 'file' ? { file: true } : {}),
        ...((form && (type === 'submit' || type === 'image' || (textField && tag === 'input'))) ? { submits: true } : {}),
        ...(first && textField ? { sends: nameOf(first, tagOf(first), 'button') } : {}),
        ...(near.size ? { near: Array.from(near) as any } : {}),
      };
      return { ok: true, label: labelOf(el), look } satisfies OpAnswer;
    }

    case 'find': {
      let el = op.x === undefined || op.y === undefined ? deepActive() : deepAt(op.x, op.y);
      if (!el) return { ok: false, error: 'stale' } satisfies OpAnswer;
      if (tagOf(el) === 'iframe' || tagOf(el) === 'frame') return { ok: false, error: 'frame', site: siteOfSrc(el) } satisfies OpAnswer;
      // a click on a button's icon or words is a click on the button
      if (op.x !== undefined) {
        for (let p = el, i = 0; p && i < 8; i++) {
          if (roleOf(p, tagOf(p))) { el = p; break; }
          p = p.parentElement || (p.getRootNode && p.getRootNode().host) || null;
        }
      }
      let ref = st.ids.get(el);
      if (!ref) { ref = `e${st.next++}`; st.ids.set(el, ref); }
      st.latest.add(ref);
      st.els.set(ref, el);
      const secret = secretOf(el, tagOf(el));
      return { ok: true, ref, token: st.token, label: labelOf(el), field: tagOf(el) === 'input' || tagOf(el) === 'textarea', ...(secret ? { secret } : {}) } satisfies OpAnswer;
    }

    case 'hit': {
      const el = find(op.ref, op.token);
      if (!el) return { ok: false, error: 'stale' } satisfies OpAnswer;
      const h = deepAt(op.x, op.y);
      const on = !!h && (h === el || (el.contains && el.contains(h)) || (h.getRootNode && h.getRootNode().host === el) || (tagOf(h) === 'label' && h.control === el));
      return { ok: on } satisfies OpAnswer;
    }

    case 'veil': {
      const PROP = '-webkit-text-security';
      if (!op.on) {
        for (const [el, was, how] of st.veiled || []) { try { if (was) el.style.setProperty(PROP, was, how); else el.style.removeProperty(PROP); } catch { /* gone */ } }
        st.veiled = [];
        return { ok: true } satisfies OpAnswer;
      }
      st.veiled = [];
      const veil = (d: any, depth: number) => {
        for (const f of Array.from(d.querySelectorAll('input, textarea')) as any[]) {
          const k = secretOf(f, tagOf(f));
          if (!k || k === 'password' && inputType(f) === 'password' || !f.style) continue;
          st.veiled.push([f, f.style.getPropertyValue(PROP), f.style.getPropertyPriority(PROP)]);
          f.style.setProperty(PROP, 'disc', 'important');
        }
        if (depth < 4) for (const fr of Array.from(d.querySelectorAll('iframe')) as any[]) { let c: any = null; try { c = fr.contentDocument; } catch { c = null; } if (c) veil(c, depth + 1); }
      };
      veil(doc, 0);
      return { ok: true } satisfies OpAnswer;
    }

    case 'choose': {
      const el = find(op.ref, op.token);
      if (!el) return { ok: false, error: 'stale' } satisfies OpAnswer;
      const label = labelOf(el);
      if (tagOf(el) !== 'select') return { ok: false, error: 'not-typable', label } satisfies OpAnswer;
      if (disabledOf(el)) return { ok: false, error: 'disabled', label } satisfies OpAnswer;
      const all = Array.from(el.options) as any[];
      const said = (o: any): string => squash(o.text ?? o.textContent, 80);
      const want = squash(op.text, 80).toLowerCase();
      const pick = all.find((o) => said(o).toLowerCase() === want) || all.find((o) => String(o.value).toLowerCase() === want) || (want ? all.filter((o) => said(o).toLowerCase().includes(want)) : []).find((_o, _i, some) => some.length === 1);
      if (!pick || pick.disabled) return { ok: false, error: 'no-option', label, options: all.slice(0, 40).map(said) } satisfies OpAnswer;
      into(el);
      if (el.multiple) pick.selected = true; else el.value = pick.value;
      el.dispatchEvent(new g.Event('input', { bubbles: true, composed: true }));
      el.dispatchEvent(new g.Event('change', { bubbles: true }));
      return { ok: true, how: 'input', label, value: said(pick) } satisfies OpAnswer;
    }

    case 'focus': {
      const el = find(op.ref, op.token);
      if (!el) return { ok: false, error: 'stale' } satisfies OpAnswer;
      const tag = tagOf(el);
      const label = labelOf(el);
      const secret = secretOf(el, tag);
      if (secret && !op.secret) return { ok: false, error: 'secret', secret, label } satisfies OpAnswer;
      const typable = (tag === 'input' && !NOT_TEXT.has(inputType(el))) || tag === 'textarea' || el.isContentEditable === true || editableRoot(el);
      if (!typable) return { ok: false, error: 'not-typable', label } satisfies OpAnswer;
      if (disabledOf(el) || el.readOnly === true) return { ok: false, error: 'disabled', label } satisfies OpAnswer;
      into(el);
      try { el.focus({ preventScroll: true }); } catch { /* not focusable */ }
      // what is in it is selected, so the typing replaces it
      if (tag === 'input' || tag === 'textarea') {
        try { el.select(); } catch { /* a type without selection */ }
      } else {
        try {
          const d = el.ownerDocument;
          const sel = d.defaultView.getSelection();
          const range = d.createRange();
          range.selectNodeContents(el);
          sel.removeAllRanges();
          sel.addRange(range);
        } catch { /* no selection here */ }
      }
      let active = el.ownerDocument.activeElement;
      while (active && active.shadowRoot && active.shadowRoot.activeElement) active = active.shadowRoot.activeElement;
      watch(el, 'keydown', 'Enter');
      return { ok: true, label, focused: active === el || (el.contains && el.contains(active)) } satisfies OpAnswer;
    }

    case 'typed': {
      const el = find(op.ref, op.token);
      if (!el) return { ok: false, error: 'stale' } satisfies OpAnswer;
      const tag = tagOf(el);
      const hidden = !!secretOf(el, tag);
      const isField = tag === 'input' || tag === 'textarea';
      const norm = (s: string) => (isField ? s.replace(/\r\n/g, '\n') : s.replace(/\r\n/g, '\n').trim());
      if (norm(fieldValue(el, tag)) === norm(op.text)) return { ok: true, how: 'input', ...(hidden ? {} : { value: squash(fieldValue(el, tag), 200) }), matches: true } satisfies OpAnswer;
      // the typing did not reach it: the text goes in as a page's script would put it, and the page hears of it
      if (isField) {
        try { el.focus({ preventScroll: true }); } catch { /* not focusable */ }
        el.value = op.text;
      } else {
        el.textContent = op.text;
      }
      el.dispatchEvent(new g.Event('input', { bubbles: true, composed: true }));
      el.dispatchEvent(new g.Event('change', { bubbles: true }));
      const now = fieldValue(el, tag);
      return { ok: true, how: 'set', ...(hidden ? {} : { value: squash(now, 200) }), matches: norm(now) === norm(op.text) } satisfies OpAnswer;
    }

    case 'submitFallback': {
      if (op.token !== st.token) return { ok: true, how: 'input', navigated: true } satisfies OpAnswer;
      const seen = !!st.seen;
      if (st.unwatch) st.unwatch();
      if (seen) return { ok: true, how: 'input' } satisfies OpAnswer;
      const el = find(op.ref, op.token);
      if (!el) return { ok: false, error: 'stale' } satisfies OpAnswer;
      const form = el.form;
      if (form) {
        if (typeof form.requestSubmit === 'function') form.requestSubmit(); else form.submit();
        return { ok: true, how: 'form' } satisfies OpAnswer;
      }
      for (const type of ['keydown', 'keypress', 'keyup']) {
        el.dispatchEvent(new g.KeyboardEvent(type, { key: 'Enter', code: 'Enter', keyCode: 13, which: 13, bubbles: true, cancelable: true, composed: true }));
      }
      return { ok: true, how: 'event' } satisfies OpAnswer;
    }

    case 'scroll': {
      if (op.ref) {
        const el = find(op.ref, op.token ?? '');
        if (!el) return { ok: false, error: 'stale' } satisfies OpAnswer;
        into(el);
        return { ok: true, moved: true, label: labelOf(el), ...scrollInfo() } satisfies OpAnswer;
      }
      const se = doc.scrollingElement || doc.documentElement;
      const before = se ? se.scrollTop : 0;
      const dy = Math.round((g.innerHeight || 600) * 0.85) * (op.direction === 'up' ? -1 : 1);
      try { g.scrollBy({ top: dy, behavior: 'instant' }); } catch { g.scrollBy(0, dy); }
      let moved = !!se && se.scrollTop !== before;
      if (!moved) {
        // a page that scrolls inside a box of its own: the box under the middle of the view
        let h = doc.elementFromPoint((g.innerWidth || 0) / 2, (g.innerHeight || 0) / 2);
        while (h && h !== doc.body && h !== doc.documentElement) {
          const cs = styleOf(h);
          if (cs && /(auto|scroll|overlay)/.test(String(cs.overflowY)) && h.scrollHeight > h.clientHeight) {
            const b = h.scrollTop;
            h.scrollTop = b + dy;
            if (h.scrollTop !== b) { moved = true; break; }
          }
          h = h.parentElement;
        }
      }
      return { ok: true, moved, ...scrollInfo() } satisfies OpAnswer;
    }
  }
  return { ok: false };
}
/* eslint-enable @typescript-eslint/no-explicit-any */

/** the code that runs one step in the page's isolated world */
// `__name`: a bundle that keeps functions' names (esbuild `keepNames`, the headless core's pack) wraps each function in
// `pageTools` in its own helper of that name, which no page has; the text brings one that does nothing
export const pageToolsCode = (op: PageOp): string => `(()=>{const __name=(f)=>f;return (${pageTools.toString()})(${JSON.stringify(op)})})()`;
