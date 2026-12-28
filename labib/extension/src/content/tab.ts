/**
 * In a shared tab, in the extension's own world: the glow along the window's edge, the pill that names the agent with
 * its Stop, the agent's own mouse pointer, and the messages between the page's tools and the background. The drawing sits in a closed shadow root, so
 * the page's styles and scripts don't reach it, and only the person's own press (`isTrusted`) counts.
 */
import type { FromTab, OverlayState, ToTab } from '../shared/types';

/* the logo's charcoal, always with a light line beside it: the page under it may be of any colour */
const CSS = `
:host { all: initial }
.glow { position: fixed; inset: 0; pointer-events: none; opacity: 0; transition: opacity .3s; box-shadow: inset 0 0 0 2px #2e3136, inset 0 0 0 3px rgba(255,255,255,.75), inset 0 0 22px 4px rgba(133,138,146,.55) }
.on .glow { opacity: 1; animation: breathe 2.6s ease-in-out infinite }
@keyframes breathe { 50% { box-shadow: inset 0 0 0 3px #2e3136, inset 0 0 0 4px rgba(255,255,255,.75), inset 0 0 40px 10px rgba(133,138,146,.7) } }
.pill { position: fixed; inset-block-end: 16px; inset-inline-start: 50%; transform: translateX(-50%); display: flex; align-items: center; gap: 8px; max-width: min(420px, calc(100vw - 32px)); box-sizing: border-box; padding: 6px; border-radius: 999px; background: #2e3136; color: #fff; font: 500 13px/1.3 "IBM Plex Sans Arabic", "Segoe UI", system-ui, sans-serif; box-shadow: 0 0 0 1px rgba(255,255,255,.25), 0 1px 2px rgba(0,0,0,.25), 0 8px 24px rgba(0,0,0,.28) }
.pill[dir=rtl] { transform: translateX(50%) }
.face { flex: none; width: 28px; height: 28px; border-radius: 50%; overflow: hidden; background: #e9eaec; display: grid; place-items: center; color: #2e3136 }
.face svg { width: 100%; height: 100%; display: block }
.words { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; min-width: 0 }
button { all: unset; box-sizing: border-box; flex: none; cursor: pointer; padding: 7px 14px; border-radius: 999px; background: #f0f1f2; color: #a3402b; font: 600 13px/1.2 "IBM Plex Sans Arabic", "Segoe UI", system-ui, sans-serif }
button:hover { background: #fff }
button:focus-visible { outline: 2px solid #c9ccd1; outline-offset: 2px }
.mouse { position: fixed; left: 0; top: 0; width: 26px; height: 26px; pointer-events: none; opacity: 0; transition: transform .24s cubic-bezier(.3,.7,.3,1), opacity .2s; filter: drop-shadow(0 1px 3px rgba(0,0,0,.45)) }
.mouse svg { display: block; width: 100%; height: 100% }
.mouse i { position: absolute; left: -11px; top: -11px; width: 26px; height: 26px; border-radius: 50%; border: 2px solid #2e3136; box-shadow: 0 0 0 1px rgba(255,255,255,.75); box-sizing: border-box; opacity: 0 }
.mouse.down i { animation: press .45s ease-out }
@keyframes press { 0% { opacity: 1; transform: scale(.3) } 100% { opacity: 0; transform: scale(1.5) } }
@media (prefers-reduced-motion: reduce) { .mouse { transition: none } .on .glow { animation: none } .glow { transition: none } }
@media print { .glow, .pill, .mouse { display: none } }
`;

const w = window as unknown as { __labibTab?: true };
if (!w.__labibTab) {
  w.__labibTab = true;
  const send = (m: FromTab) => { void chrome.runtime.sendMessage(m).catch(() => undefined); };
  let host: HTMLElement | null = null;
  let root: ShadowRoot | null = null;
  let keep: MutationObserver | null = null;
  let mouse: HTMLElement | null = null;

  const hide = () => { keep?.disconnect(); keep = null; host?.remove(); host = null; root = null; mouse = null; };
  /** the tip is the drawing's top left corner */
  const point = (x: number, y: number, down: boolean) => {
    if (!root) return;
    if (!mouse) {
      mouse = document.createElement('div');
      mouse.className = 'mouse';
      const NS = 'http://www.w3.org/2000/svg';
      const svg = document.createElementNS(NS, 'svg'), arrow = document.createElementNS(NS, 'path');
      svg.setAttribute('viewBox', '0 0 26 26');
      for (const [k, v] of Object.entries({ d: 'M2 2 L9.2 21.5 L12.4 13.6 L20.4 10.6 Z', fill: '#2e3136', stroke: '#fff', 'stroke-width': '1.8', 'stroke-linejoin': 'round' })) arrow.setAttribute(k, v);
      svg.append(arrow);
      mouse.append(document.createElement('i'), svg);
      mouse.style.transform = `translate(${window.innerWidth / 2}px, ${window.innerHeight / 2}px)`;
      root.insertBefore(mouse, root.lastElementChild);
      void mouse.offsetWidth;
    }
    mouse.style.opacity = '1';
    mouse.style.transform = `translate(${x - 2}px, ${y - 2}px)`;
    if (down) { mouse.classList.remove('down'); void mouse.offsetWidth; mouse.classList.add('down'); }
  };
  const show = (s: OverlayState) => {
    if (!s.on) { hide(); return; }
    if (!host || !root) {
      host = document.createElement('labib-shared-tab');
      root = host.attachShadow({ mode: 'closed' });
      const style = document.createElement('style');
      style.textContent = CSS;
      root.append(style, document.createElement('div'));
      host.style.cssText = 'all:initial;position:fixed;inset:0;pointer-events:none;z-index:2147483647';
      document.documentElement.append(host);
      // a page that rebuilds its document takes the pill with it: Stop has to stay in reach
      keep = new MutationObserver(() => { if (host && !host.isConnected) document.documentElement?.append(host); });
      keep.observe(document, { childList: true, subtree: false });
      keep.observe(document.documentElement, { childList: true });
    }
    const box = document.createElement('div');
    box.className = s.working ? 'on' : '';
    if (!s.working && mouse) mouse.style.opacity = '0';
    const glow = document.createElement('div');
    glow.className = 'glow';
    const pill = document.createElement('div');
    pill.className = 'pill';
    pill.dir = s.rtl ? 'rtl' : 'ltr';
    pill.setAttribute('role', 'status');
    pill.style.pointerEvents = 'auto';
    const face = document.createElement('span');
    face.className = 'face';
    // the drawing is the extension's own (@labib/avatar); a page that forbids even that gets the name's first letter
    try { face.innerHTML = s.avatar; } catch { face.textContent = [...s.name][0] ?? ''; }
    if (!face.firstChild) face.textContent = [...s.name][0] ?? '';
    const words = document.createElement('span');
    words.className = 'words';
    words.textContent = s.label;
    words.title = s.label;
    const stop = document.createElement('button');
    stop.type = 'button';
    stop.textContent = s.stop;
    stop.addEventListener('click', (e) => { if (!e.isTrusted) return; hide(); send({ labib: 'stop' }); });
    pill.append(face, words, stop);
    box.append(glow, pill);
    root.lastElementChild!.replaceWith(box);
  };

  chrome.runtime.onMessage.addListener((m: ToTab, sender) => {
    if (sender.id !== chrome.runtime.id || sender.tab) return;
    if (m.labib === 'overlay') show(m.state);
    if (m.labib === 'pointer') point(m.x, m.y, m.down);
    if (m.labib === 'tool') document.dispatchEvent(new CustomEvent('labib:call', { detail: JSON.stringify([m.id, m.name, m.input]) }));
  });
  document.addEventListener('labib:page', (e) => {
    const text = String((e as CustomEvent).detail);
    if (text.length > 4_000_000) return;
    try {
      const [what, a, b, c] = JSON.parse(text) as [string, unknown, unknown, unknown];
      if (what === 'tools') send({ labib: 'tools', json: String(a) });
      if (what === 'done') send({ labib: 'tool-done', id: String(a), ok: b === true, text: String(c) });
      if (what === 'person') send({ labib: 'tool-person' });
    } catch { /* not ours */ }
  });
}
