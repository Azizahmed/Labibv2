/** Writes the mock-ups. From the repository root: node node_modules/tsx/dist/cli.mjs docs/design/website-2027/source/build.mts */
import { readFileSync, writeFileSync } from 'node:fs';
import { download, home, homeFace, pricing, type Page } from './site.mts';
import { mark, type Lang } from './parts.mts';
const at = (p: string) => new URL(`../${p}`, import.meta.url);
const facesCss = readFileSync(new URL('../../../../labib/packages/avatar/src/avatar.css', import.meta.url), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
writeFileSync(at('assets/faces.css'), `/* labib/packages/avatar/src/avatar.css, as it is (see its NOTICE), without the comments */${facesCss}`);
const icon = `data:image/svg+xml,${encodeURIComponent(mark().replace('<svg ', '<svg xmlns="http://www.w3.org/2000/svg" ').replace('class="tile"', 'fill="#6b8f74"').replaceAll('class="eye"', 'fill="#f4ebdc"').replace(/<g class="shut">.*<\/g>/, ''))}`;
const THEME = `(function(){var q=new URLSearchParams(location.search).get('theme'),s;try{s=localStorage.getItem('mock:theme')}catch(e){}document.documentElement.dataset.theme=q||s||(matchMedia('(prefers-color-scheme:dark)').matches?'dark':'light')})()`;
export function shell(L: Lang, p: Page): string {
  const css = p.inline ? `<style>${readFileSync(new URL('./served.css', import.meta.url), 'utf8')}</style>` : '<link rel="stylesheet" href="../assets/site.css"><link rel="stylesheet" href="../assets/faces.css">';
  return `<!doctype html>\n<html lang="${L}" dir="${L === 'ar' ? 'rtl' : 'ltr'}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${p.title}</title><meta name="robots" content="noindex"><link rel="icon" href="${icon}"><script>${THEME}</script><link rel="stylesheet" href="../assets/fonts.css">${css}<link rel="stylesheet" href="../assets/mock.css"></head><body>${p.body}${p.states ? `<script>window.MOCK={states:${JSON.stringify(p.states)}}</script>` : ''}${p.script ? `<script>${p.script}</script>` : ''}<script src="../assets/mock.js"></script></body></html>\n`;
}
const pages: ((L: Lang) => Page)[] = [home, homeFace, pricing, download];
try { const served = await import('./served.mts') as { pages: ((L: Lang) => Page)[] }; pages.push(...served.pages); } catch (e) { if (!String(e).includes('served')) throw e; }
import('./index.mts');
for (const L of ['ar', 'en'] as const) for (const make of pages) { const p = make(L); writeFileSync(at(`${L}/${p.file}.html`), shell(L, p)); console.log(L, p.file, Math.round(shell(L, p).length / 1024), 'KB'); }
