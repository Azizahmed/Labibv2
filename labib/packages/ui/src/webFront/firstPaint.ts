/**
 * What /app's page shows before its script has loaded: the card of WebFront.tsx with nothing written yet (the page can't
 * know the person's language without a script) and Labib's face over it, in light (the
 * app's default; a dark chosen here before shows as soon as the script marks <html>). Put into
 * web.html as the web version is built (apps/desktop/vite.web.config.ts); React replaces it. Runs in Node only.
 */
import { readFileSync } from 'node:fs';
import { markArt } from '../../../brand/src/mark';
import { webVars } from '../../../brand/src/webLook';

const css = (path: string): string => readFileSync(path, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/\s+/g, ' ').trim();

/** `brand`, `ui`: the two packages' folders */
export function firstPaint(brand: string, ui: string): string {
  return `<style>${css(`${brand}/src/mark.css`)}${css(`${ui}/src/webFront/front.css`)}html,body,#root{height:100%;margin:0}`
    + `.wf-first{${webVars('light')}}.dark .wf-first{${webVars('dark')}}</style>`
    + `<div class="wf wf-first" role="status" aria-label="Labib · لبيب"><div class="front-stage"><div class="wf-top">${markArt('labib')}</div><div class="wf-card"></div></div></div>`;
}
