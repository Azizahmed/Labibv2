/**
 * The page a browser lands on when Jadawel's sign-in comes back to this computer. Labib looks across at Jadawel, a line runs
 * over to it, Jadawel's blocks drop into place, and the two pull together; then the words. When the sign-in didn't finish
 * they stay apart, still, with what to do.
 *
 * One file with nothing to load (it is served by Labib on the person's own computer, which may be offline by then), no
 * script, and the words are there from the start for a screen reader. Someone who asked for less motion gets the last frame.
 */
import { JADAWEL_ACCOUNT } from './account';

const TEXT = {
  ar: {
    dir: 'rtl', title: 'تم ربط لبيب وجداول', body: 'اطلب من أي وكيل التطبيق الذي تريده. يمكنك إغلاق هذه الصفحة والعودة إلى لبيب.',
    ...JADAWEL_ACCOUNT.ar,
    notTitle: 'لم يكتمل ربط جداول', notBody: 'لم يكتمل تسجيل الدخول. حاول مرة أخرى من صفحة التطبيقات في لبيب.',
  },
  en: {
    dir: 'ltr', title: 'Labib and Jadawel are connected', body: 'Ask any agent for the app you want. You can close this tab and go back to Labib.',
    ...JADAWEL_ACCOUNT.en,
    notTitle: 'Jadawel isn’t connected', notBody: 'The sign-in did not finish. Try again from Apps in Labib.',
  },
} as const;

/** Jadawel's five blocks (logo.ts), the lowest first, as they land */
const BLOCKS = [[0, 63], [33, 63], [0, 32], [33, 32], [0, 0]]
  .map(([x, y], i) => `<rect x="${x! + 19}" y="${y! + 5}" width="29" height="28" rx="4.5" style="--i:${i}"/>`).join('');

const LABIB = '<svg viewBox="0 0 256 256"><g class="eyes"><rect x="43" y="73" width="36.6" height="91.6" rx="18.3"/><rect x="176.4" y="73" width="36.6" height="91.6" rx="18.3"/></g></svg>';
const JADAWEL = `<svg viewBox="-26 -26 152 152"><g class="blocks">${BLOCKS}</g></svg>`;
/** short strokes around the join, as the two click together */
const SPARKS = `<svg class="sparks" viewBox="-70 -70 140 140">${[-26, 0, 26, 154, 180, 206].map((a) => `<path pathLength="1" transform="rotate(${a})" d="M0-53V-67"/>`).join('')}</svg>`;

const CSS = `
:root{color-scheme:light dark;--page:#fcfcfc;--ink:#1b1d20;--muted:#5a5e65;--tile:#2e3136;--eye:#fff;--edge:rgba(32,33,40,.14);--line:rgba(32,33,40,.12);--off:#858a92;--blue:#0058fa}
@media (prefers-color-scheme:dark){:root{--page:#262624;--ink:#eceae2;--muted:#b0aea5;--tile:#fff;--eye:#2e3136;--edge:transparent;--line:rgba(236,234,226,.14);--off:#8a8880;--blue:#4a8bff}}
*{box-sizing:border-box}
body{margin:0;min-height:100vh;min-height:100dvh;display:grid;place-content:center;justify-items:center;gap:36px;padding:24px;background:var(--page);color:var(--ink);font:400 16px/1.7 'IBM Plex Sans Arabic','Segoe UI',system-ui,-apple-system,Tahoma,sans-serif;text-align:center;--way:1}
[dir=rtl] body{--way:-1}
h1{margin:0 0 6px;font-size:26px;line-height:1.4;font-weight:600;text-wrap:balance}
p{margin:0 auto;max-width:42ch;color:var(--muted);text-wrap:balance}
.account{max-width:460px;margin:26px auto 0;padding-top:22px;border-top:1px solid var(--line)}
.account b{display:block;margin-bottom:4px;font-weight:600}
.account p{max-width:none;font-size:15px}
.scene{position:relative;display:flex;gap:28px;--apart:calc(var(--way)*54px)}
.tile{position:relative;width:88px;height:88px;border-radius:21px;overflow:hidden}
.tile svg{display:block;width:100%;height:100%}
.labib{background:var(--tile)}.eyes{fill:var(--eye);transform-box:fill-box;transform-origin:center}
.jadawel{background:#fff;box-shadow:inset 0 0 0 1px var(--edge)}.blocks rect{fill:#0058fa;transform-box:fill-box}
.wire{position:absolute;top:50%;left:50%;width:136px;height:6px;margin:-3px 0 0 -68px;border-radius:3px;background:var(--blue);transform:scaleX(.2059)}
.sparks{position:absolute;top:50%;left:50%;width:140px;height:140px;margin:-70px 0 0 -70px;fill:none;stroke:var(--blue);stroke-width:4;stroke-linecap:round;opacity:0;pointer-events:none}
.sparks path{stroke-dasharray:1;stroke-dashoffset:1}
.not .scene{gap:92px}.not .wire{width:60px;margin-left:-30px;transform:none;background:repeating-linear-gradient(90deg,var(--off) 0 8px,transparent 8px 17px)}
@media (prefers-reduced-motion:no-preference){
.ok .labib{animation:labib 2.25s both}
.ok .jadawel{animation:jadawel 2.25s both}
.ok .wire{animation:wire 2.25s both}
.ok .eyes{animation:look 3.1s both}
.ok .blocks rect{animation:land .34s calc(1.02s + var(--i)*.1s) cubic-bezier(.22,1,.36,1) both}
.ok .sparks{animation:sparks .5s 2.2s linear both}
.ok .sparks path{animation:spark .5s 2.2s cubic-bezier(.22,1,.36,1) both}
.ok main{animation:words .45s 2.3s ease-out both}
}
@keyframes labib{0%{opacity:0;transform:translateX(calc(var(--apart)*-1)) scale(.9);animation-timing-function:cubic-bezier(.22,1,.36,1)}18%,76%{opacity:1;transform:translateX(calc(var(--apart)*-1));animation-timing-function:cubic-bezier(.6,0,.2,1)}100%{transform:none}}
@keyframes jadawel{0%{opacity:0;transform:translateX(var(--apart)) scale(.9);animation-timing-function:cubic-bezier(.22,1,.36,1)}18%,76%{opacity:1;transform:translateX(var(--apart));animation-timing-function:cubic-bezier(.6,0,.2,1)}100%{transform:none}}
@keyframes wire{0%,24%{transform:none;clip-path:var(--hidden);animation-timing-function:cubic-bezier(.4,0,.2,1)}44%,76%{transform:none;clip-path:inset(0);animation-timing-function:cubic-bezier(.6,0,.2,1)}100%{transform:scaleX(.2059);clip-path:inset(0)}}
body{--hidden:inset(0 100% 0 0)}[dir=rtl] body{--hidden:inset(0 0 0 100%)}
@keyframes look{0%,12%{transform:none;animation-timing-function:cubic-bezier(.22,1,.36,1)}22%,82%{transform:translateX(calc(var(--way)*20px))}86%{transform:translateX(calc(var(--way)*20px)) scaleY(.1)}90%{transform:translateX(calc(var(--way)*8px))}100%{transform:none}}
@keyframes land{from{opacity:0;transform:translateY(-34px)}}
@keyframes sparks{0%{opacity:0}10%,55%{opacity:1}100%{opacity:0}}
@keyframes spark{to{stroke-dashoffset:-.02}}
@keyframes words{from{opacity:0;transform:translateY(8px)}}
`.replace(/\n/g, '');

/**
 * `ok`: the sign-in worked. `lang`: the language Labib shows. `hasPassword`: what Jadawel said of the account; false is
 * one made for them just now, and undefined (an older Jadawel) says nothing about it.
 */
export function connectedPage(ok: boolean, lang: 'ar' | 'en', hasPassword?: boolean): string {
  const w = TEXT[lang];
  const title = ok ? w.title : w.notTitle;
  const account = !ok || hasPassword === undefined ? '' : hasPassword ? `<div class="account"><p>${w.had}</p></div>` : `<div class="account"><b>${w.made}</b><p>${w.madeHow}</p></div>`;
  return `<!doctype html><html lang="${lang}" dir="${w.dir}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${title}</title><style>${CSS}</style></head>`
    + `<body class="${ok ? 'ok' : 'not'}"><div class="scene" aria-hidden="true"><span class="wire"></span><span class="tile labib">${LABIB}</span><span class="tile jadawel">${JADAWEL}</span>${ok ? SPARKS : ''}</div>`
    + `<main><h1>${title}</h1><p>${ok ? w.body : w.notBody}</p>${account}</main></body></html>`;
}
