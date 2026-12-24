/**
 * Writes docs/design/emails: every email with example data in one page that opens from the disk. Run after changing one:
 *   pnpm --filter @labib/server email-preview
 * Nothing is sent, and no setting or secret is read (test/emailExamples.ts).
 */
import { copyFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { LABIB_TOKENS } from '@labib/brand';
import { examples } from '../test/emailExamples';

const root = new URL('../../../', import.meta.url);
const out = new URL('docs/design/emails/', root);
mkdirSync(out, { recursive: true });
copyFileSync(new URL('labib/packages/brand/assets/logo/email-mark.png', root), new URL('email-mark.png', out));

const LANG = { ar: 'Arabic', en: 'English', both: 'both languages' } as const;
const list = (await examples()).map((e) => ({
  id: e.id, name: e.name, lang: LANG[e.langs], alert: !!e.alert, to: e.mail.to, subject: e.mail.subject, text: e.mail.text,
  html: e.mail.html, kb: Math.round(Buffer.byteLength(e.mail.html) / 102.4) / 10,
}));
const L = LABIB_TOKENS.light;
const page = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Labib’s emails</title>
<style>
*{box-sizing:border-box}body{margin:0;display:grid;grid-template-columns:310px 1fr;height:100vh;font:15px/1.5 "Segoe UI",Tahoma,system-ui,sans-serif;background:${L.surfaceSunken};color:${L.ink}}
nav{overflow:auto;padding:20px 12px;background:${L.surfaceRaised};border-right:1px solid ${L.line}}h1{margin:0 8px 4px;font-size:19px}nav p{margin:0 8px 14px;color:${L.inkMuted};font-size:13.5px}
nav button{display:block;width:100%;padding:7px 8px;border:0;border-radius:8px;background:none;color:inherit;font:inherit;text-align:left;cursor:pointer}nav button small{display:block;color:${L.inkMuted}}nav button:hover{background:${L.surface}}nav button[aria-current=true]{background:${L.sageSoft}}
main{display:grid;grid-template-rows:auto auto 1fr;min-width:0;min-height:0}.bar{display:flex;flex-wrap:wrap;gap:8px 22px;padding:12px 20px;border-bottom:1px solid ${L.line}}.bar label{cursor:pointer;margin-right:8px}
header{padding:12px 20px;background:${L.surfaceRaised};border-bottom:1px solid ${L.line}}header b{display:block;font-size:17px;unicode-bidi:plaintext;text-align:left}header small{color:${L.inkMuted}}
.stage{overflow:auto;display:flex;justify-content:center;padding:18px;min-height:0}iframe{border:1px solid ${L.line};border-radius:10px;background:#fff;height:100%;flex:none;max-width:100%}pre{width:640px;max-width:100%;height:max-content;margin:0;padding:22px;border-radius:10px;background:#fff;color:#111;white-space:pre-wrap;overflow-wrap:anywhere;font:14px/1.6 Consolas,"Segoe UI",monospace;unicode-bidi:plaintext}
@media(max-width:760px){body{grid-template-columns:1fr;grid-template-rows:34vh 1fr}nav{border-right:0;border-bottom:1px solid ${L.line}}}
</style></head><body>
<nav><h1>Labib’s emails</h1><p>Example data. Made by the server’s own code; nothing here was sent.</p><div id="list"></div></nav>
<main><form class="bar" id="how">
<span><label><input type="radio" name="w" value="680" checked> Computer</label><label><input type="radio" name="w" value="390"> Phone</label><label><input type="radio" name="w" value="320"> Small phone</label></span>
<span><label><input type="radio" name="c" value="light" checked> Light</label><label><input type="radio" name="c" value="dark"> Dark</label><label title="Roughly what Gmail on iPhone does: it turns every colour over by itself"><input type="radio" name="c" value="flip"> Colours turned over</label></span>
<span><label><input type="checkbox" name="b"> Pictures blocked</label><label><input type="checkbox" name="t"> Plain text</label></span></form>
<header><b id="subject"></b><small id="facts"></small></header><div class="stage" id="stage"></div></main>
<script>
const MAILS=${JSON.stringify(list).replace(/</g, '\\u003c')};
const $=(i)=>document.getElementById(i);let at=MAILS.find((m)=>'#'+m.id===location.hash)||MAILS[0];
function show(){const f=new FormData($('how')),m=at;for(const b of $('list').children)b.setAttribute('aria-current',b.dataset.id===m.id);
$('subject').textContent=m.subject;$('facts').textContent='To '+m.to+' · '+m.lang+' · '+m.kb+' KB';$('stage').replaceChildren();
if(f.get('t')){const p=document.createElement('pre');p.textContent=m.text;$('stage').append(p);return}
let h=m.html.replace(/https:\\/\\/labib\\.bot\\/brand\\/email-mark\\.png/g,f.get('b')?'blocked:':'email-mark.png');
if(f.get('c')==='dark')h=h.replaceAll('@media (prefers-color-scheme:dark)','@media all');else h=h.replaceAll('@media (prefers-color-scheme:dark)','@media not all');
if(f.get('c')==='flip')h=h.replace('</head>','<style>html{background:#fff;filter:invert(1) hue-rotate(180deg)}img{filter:invert(1) hue-rotate(180deg)}</style></head>');
const i=document.createElement('iframe');i.title=m.subject;i.setAttribute('sandbox','allow-same-origin');i.style.width=f.get('w')+'px';i.srcdoc=h;$('stage').append(i)}
for(const m of MAILS){const b=document.createElement('button');b.type='button';b.dataset.id=m.id;b.textContent=m.name;const s=document.createElement('small');s.textContent=m.lang;b.append(s);b.onclick=()=>{at=m;history.replaceState(null,'','#'+m.id);show()};$('list').append(b)}
$('how').onchange=show;show();
</script></body></html>
`;
writeFileSync(new URL('index.html', out), page);
console.log(`${list.length} emails, the largest ${Math.max(...list.map((e) => e.kb))} KB: ${fileURLToPath(new URL('index.html', out))}`);
