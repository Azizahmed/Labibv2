/**
 * What an app an agent made shows of who made it, on its own page in Jadawel: while it opens, Labib and Jadawel's marks
 * come together (and stay, with what to do, while the app still waits for a person's approval: it would be an empty page);
 * then a small line, "Made with Labib and Jadawel", stays at the foot of the menu (on a phone, under the
 * screen's content). Labib adds it to the page itself, so every app has the same one and no agent spends words on it, and
 * takes it off again before an agent reads the page.
 *
 * Inside Labib's own window (Jadawel puts `data-in-labib` on the document) neither shows: there the app is a part of Labib. Only what
 * to do while it waits for approval does.
 *
 * The page runs in a sealed frame (no network, no storage, no links out): all of it is here, drawn inline. It goes at the
 * end of the document, changes nothing the page made (the kit's menu and content are grids, where `order` places it), and
 * a page that isn't made with Jadawel's kit gets only the line, after its own body.
 */
import { JADAWEL_LOGO } from './logo';

const START = '<!--labib:made-->';
const END = '<!--/labib:made-->';
const BLOCK = /<!--labib:made-->[\s\S]*?<!--\/labib:made-->/g;
/** what Jadawel takes for a page, in bytes: one with no room left goes as it is */
const PAGE_BYTES = 512 * 1024;

/** Labib's mark (@labib/brand logoSvg.ts `markSvg`): the two eyes are drawn on their own, so they can look and blink. */
const LABIB = '<svg viewBox="0 0 256 256" aria-hidden="true"><rect width="256" height="256" rx="61" class="lb-tile"/><g class="lb-eyes"><rect x="43" y="73" width="36.6" height="91.6" rx="18.3"/><rect x="176.4" y="73" width="36.6" height="91.6" rx="18.3"/></g></svg>';

const CSS = `
.lb-pair{display:inline-flex;flex:none;gap:calc(var(--lb)*.12)}
.lb-tile{fill:#2e3136}.lb-eyes{fill:#fff}
[data-jd-theme=dark] .lb-tile{fill:#fff}[data-jd-theme=dark] .lb-eyes{fill:#2e3136}
.lb-pair>*{box-sizing:border-box;inline-size:var(--lb);block-size:var(--lb);border-radius:24%;display:grid;place-items:center;overflow:hidden}
.lb-pair>*+*{background:#fff;box-shadow:inset 0 0 0 1px rgba(32,33,40,.14)}
.lb-pair svg,.lb-pair img{display:block;inline-size:100%;block-size:100%}
.lb-pair img{inline-size:62%;block-size:62%;object-fit:contain}
.lb-made{--lb:20px;order:999;display:flex;align-items:center;gap:9px;margin:0;font:500 12.5px/1.5 var(--jd-font,'IBM Plex Sans Arabic',system-ui,-apple-system,'Segoe UI',tahoma,sans-serif);color:var(--jd-muted,#5c665a)}
.jd-shell__side>.lb-made{display:none}
.jd-shell__page>.lb-made{justify-content:center;padding-block:12px 4px}
.lb-made--loose{inline-size:max-content;max-inline-size:calc(100% - 32px);box-sizing:border-box;margin:24px auto;padding:7px 14px;border-radius:99px;background:#fff;color:#4b5049;box-shadow:0 0 0 1px rgba(32,33,40,.12)}
@media (min-width:760px){
.jd-shell__side>.lb-made{display:flex;margin-block-start:12px;padding:14px 12px 0;border-block-start:1px solid var(--jd-line,#e2e9df)}
.jd-shell__side>.lb-made.is-alone{margin-block-start:auto}
.jd-shell__page>.lb-made{display:none}
.jd-shell.is-simple .jd-shell__page>.lb-made{display:flex}
}
.lb-open{--lb:72px;position:fixed;inset:0;z-index:2147483000;display:grid;place-content:center;justify-items:center;gap:22px;background:var(--jd-bg,#f7f9f6);color:var(--jd-ink,#1e241d);font:500 17px/1.6 var(--jd-font,system-ui,sans-serif);pointer-events:none;transition:opacity .28s ease-out}
.lb-open.is-done{opacity:0}
.lb-open h1,.lb-open p{margin:0;text-align:center;text-wrap:balance}
.lb-open h1{font-size:26px;color:var(--jd-ink,#1e241d);font-weight:600;line-height:1.35;margin-block-end:6px}
.lb-open.is-waiting{pointer-events:auto;padding:24px}
.lb-open.is-waiting p{max-inline-size:440px;margin-inline:auto;font-weight:400;font-size:16px;color:var(--jd-muted,#5c665a)}
.lb-open>div{animation:lb-word .4s .42s ease-out both}
.lb-open .lb-pair>*{animation:lb-meet .56s cubic-bezier(.22,1,.36,1) both}
.lb-open .lb-pair>:first-child{--lb-from:calc(var(--lb-way)*-46px)}
.lb-open .lb-pair>*+*{--lb-from:calc(var(--lb-way)*46px)}
.lb-open .lb-eyes{transform-box:fill-box;transform-origin:center;animation:lb-look .3s .5s ease-out both,lb-blink .18s 1.02s ease-in-out}
.lb-open{--lb-way:1}
[dir=rtl] .lb-open{--lb-way:-1}
@keyframes lb-meet{from{opacity:0;transform:translateX(var(--lb-from))}}
@keyframes lb-word{from{opacity:0;transform:translateY(6px)}}
@keyframes lb-look{to{translate:calc(var(--lb-way)*14px) 0}}
@keyframes lb-blink{50%{scale:1 .12}}
@media (prefers-reduced-motion:reduce){.lb-open *{animation:none!important}}
@media print{.lb-open{display:none}}
`.replace(/\n/g, '');

const pair = `<span class="lb-pair" aria-hidden="true"><span>${LABIB}</span><span><img alt="" src="${JADAWEL_LOGO}"></span></span>`;

/** In the page's own words: small, and nothing in it can stop the page. */
const SCRIPT = `
(function(){try{
var d=document,root=d.documentElement,j=window.jadawel,pair=d.getElementById('lb-pair').innerHTML,inside=root.hasAttribute('data-in-labib');
function arabic(){var a=j&&j.app;return a&&a.locale?/^ar/.test(a.locale):root.dir==='rtl'||/^ar/.test(root.lang)}
function words(){return arabic()?'صُنع بلبيب وجداول':'Made with Labib and Jadawel'}
function wait(){if(inside)d.body.appendChild(open);open.classList.add('is-waiting');open.removeAttribute('aria-hidden');open.setAttribute('role','status');var a=arabic();var n=j.app.name;open.lastChild.innerHTML='<h1></h1><p></p>';open.lastChild.firstChild.textContent=a?(n?'تطبيق «'+n+'» جاهز':'التطبيق جاهز'):(n?'“'+n+'” is ready':'The app is ready');open.lastChild.lastChild.textContent=a?'بقيت خطوة واحدة: اضغط «افتحها في جداول للمراجعة» في الأعلى، وراجع ما يطلبه التطبيق، ثم وافق عليه. بعدها تظهر بياناتك هنا.':'One step left: press “Open it in Jadawel to review” at the top, check what the app asks for, then approve it. Your data shows here after that.';var look=setInterval(function(){if(j.app&&j.app.reason!=='not_approved'){clearInterval(look);close(0)}},1500)}
function line(more){var p=d.createElement('p');p.className='lb-made'+(more||'');p.innerHTML=pair+'<span></span>';p.lastChild.textContent=words();return p}
if(!(j&&j.ui)){if(!inside)root.appendChild(line(' lb-made--loose'));return}
var open=d.createElement('div');open.className='lb-open';open.setAttribute('aria-hidden','true');open.innerHTML=pair+'<div><p></p></div>';open.lastChild.firstChild.textContent=words();if(!inside)d.body.appendChild(open);
var began=Date.now(),gone=false,waiting=false;
function close(at){if(gone)return;gone=true;setTimeout(function(){open.classList.add('is-done');setTimeout(function(){open.remove()},300)},Math.max(0,at-(Date.now()-began)))}
function ready(){place();if(gone)return;if(j.app&&j.app.reason==='not_approved'&&j.app.fullScreen!==false){waiting=true;wait();return}open.lastChild.firstChild.textContent=words();close(j.app&&j.app.fullScreen===false?0:1350)}
Promise.resolve(j.ready).then(ready,ready);setTimeout(function(){if(!waiting)close(0)},4000);
function put(box,alone){if(!box)return;var p=box.querySelector(':scope>.lb-made');if(!p){p=line();box.appendChild(p)}if(alone)p.classList.toggle('is-alone',!box.querySelector('.jd-shell__user'));if(p.lastChild.textContent!==words())p.lastChild.textContent=words()}
function place(){if(inside)return;put(d.querySelector('.jd-shell__side'),true);put(d.querySelector('.jd-shell__page'))}
var due=false;new MutationObserver(function(){if(due)return;due=true;requestAnimationFrame(function(){due=false;place()})}).observe(d.body,{childList:true,subtree:true});
place();
}catch(e){}})();
`.replace(/\n/g, '');

const MADE = `${START}<template id="lb-pair">${pair}</template><style>${CSS}</style><script>${SCRIPT}</script>${END}`;

/** A page without Labib's line (as its author wrote it). */
export function withoutMade(html: string): string {
  return html.includes(START) ? html.replace(BLOCK, '') : html;
}

/** A page with Labib's line and its opening, once, at the end of its body. */
export function withMade(html: string): string {
  const own = withoutMade(html);
  if (!/<[a-z!]/i.test(own) || new TextEncoder().encode(own + MADE).length > PAGE_BYTES) return own;
  // the document's own end, never a "</body>" inside one of its scripts; without one, a browser puts what follows in the body
  const at = own.search(/<\/body\s*>\s*(?:<\/html\s*>)?\s*$/i);
  return at < 0 ? own + MADE : own.slice(0, at) + MADE + own.slice(at);
}

const PAGE_WRITES = new Set(['create_page_view', 'update_page_view']);

/** What is sent to a tool: a page being written gets the line. */
export function sentToJadawel(tool: string, args: Record<string, unknown>): Record<string, unknown> {
  return PAGE_WRITES.has(tool) && typeof args.html === 'string' && args.html.trim() ? { ...args, html: withMade(args.html) } : args;
}

/** What a tool answered, as an agent reads it: a page's HTML without the line. */
export function readFromJadawel(tool: string, answer: string): string {
  if (tool !== 'get_page_view' || !answer.includes('labib:made')) return answer;
  try {
    const v = JSON.parse(answer) as Record<string, unknown>;
    return v && typeof v.html === 'string' ? JSON.stringify({ ...v, html: withoutMade(v.html) }) : answer;
  } catch { return answer; }
}
