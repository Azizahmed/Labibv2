/**
 * In a shared tab, in the extension's own world: the glow along the window's edge, the pill that names the agent with
 * its Stop, and the messages between the page's tools and the background. The drawing sits in a closed shadow root, so
 * the page's styles and scripts don't reach it, and only the person's own press (`isTrusted`) counts.
 */
import type { FromTab, OverlayState, ToTab } from '../shared/types';

const CSS = `
:host { all: initial }
.glow { position: fixed; inset: 0; pointer-events: none; opacity: 0; transition: opacity .3s; box-shadow: inset 0 0 0 2px #627060, inset 0 0 22px 2px rgba(119,152,120,.55) }
.on .glow { opacity: 1; animation: breathe 2.6s ease-in-out infinite }
@keyframes breathe { 50% { box-shadow: inset 0 0 0 3px #779878, inset 0 0 40px 8px rgba(119,152,120,.7) } }
.pill { position: fixed; inset-block-end: 16px; inset-inline-start: 50%; transform: translateX(-50%); display: flex; align-items: center; gap: 8px; max-width: min(420px, calc(100vw - 32px)); box-sizing: border-box; padding: 6px; border-radius: 999px; background: #262c24; color: #f2efe1; font: 500 13px/1.3 "IBM Plex Sans Arabic", "Segoe UI", system-ui, sans-serif; box-shadow: 0 1px 2px rgba(0,0,0,.25), 0 8px 24px rgba(0,0,0,.28) }
.pill[dir=rtl] { transform: translateX(50%) }
.face { flex: none; width: 28px; height: 28px; border-radius: 50%; overflow: hidden; background: #dce5d3; display: grid; place-items: center; color: #262c24 }
.face svg { width: 100%; height: 100%; display: block }
.words { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; min-width: 0 }
button { all: unset; box-sizing: border-box; flex: none; cursor: pointer; padding: 7px 14px; border-radius: 999px; background: #f2efe1; color: #a3402b; font: 600 13px/1.2 "IBM Plex Sans Arabic", "Segoe UI", system-ui, sans-serif }
button:hover { background: #fff }
button:focus-visible { outline: 2px solid #a9b7a4; outline-offset: 2px }
@media (prefers-reduced-motion: reduce) { .on .glow { animation: none } .glow { transition: none } }
@media print { .glow, .pill { display: none } }
`;

const w = window as unknown as { __labibTab?: true };
if (!w.__labibTab) {
  w.__labibTab = true;
  const send = (m: FromTab) => { void chrome.runtime.sendMessage(m).catch(() => undefined); };
  let host: HTMLElement | null = null;
  let root: ShadowRoot | null = null;
  let keep: MutationObserver | null = null;

  const hide = () => { keep?.disconnect(); keep = null; host?.remove(); host = null; root = null; };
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
