/**
 * Light or dark. Light is what everyone gets, whatever their device is set to (the owner, 2026-12-28); dark is the
 * reader's own choice with the header's button (components/ThemeButton.tsx), kept in this browser. The document's
 * `data-theme` says dark, and the browser's own bar follows with a `theme-color` ahead of the page's light one.
 */
import { PAGE_COLOR } from './palette';

export const LOOK_KEY = 'labib:look';

declare global {
  interface Window { labibLook?: (dark: boolean) => void }
}

/** runs in the head before the first paint, so a chosen dark never flashes light; the button uses the same function */
export const LOOK_SCRIPT = `(function(){var d=document,r=d.documentElement,b;`
  + `window.labibLook=function(dark){if(dark)r.dataset.theme='dark';else delete r.dataset.theme;`
  + `if(!b){b=d.createElement('meta');b.name='theme-color';d.head.prepend(b)}b.content=dark?'${PAGE_COLOR.dark}':'${PAGE_COLOR.light}'};`
  + `try{if(localStorage.getItem('${LOOK_KEY}')==='dark')window.labibLook(true)}catch(e){}})()`;

/** the other look, from the one that shows now */
export function turnLook(): void {
  const dark = document.documentElement.dataset.theme !== 'dark';
  window.labibLook?.(dark);
  try { localStorage.setItem(LOOK_KEY, dark ? 'dark' : 'light'); } catch { /* private window: it lasts until the page closes */ }
}
