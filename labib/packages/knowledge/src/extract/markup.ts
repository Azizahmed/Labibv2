/** HTML and RTF text into Markdown on the desktop app (the cloud computer reads both with `labib-doc read`). */
import { pipeTable, tokens } from './xml';
import type { Read } from './office';

const BLOCK = new Set(['p', 'div', 'section', 'article', 'header', 'footer', 'main', 'aside', 'nav', 'blockquote', 'pre', 'ul', 'ol', 'dl', 'dt', 'dd', 'figure', 'figcaption', 'address', 'form', 'fieldset', 'hr']);
const SKIP = new Set(['script', 'style', 'head', 'noscript', 'template', 'svg', 'math', 'iframe', 'object', 'select', 'button']);

export function readHtml(html: string): Read {
  const out: string[] = [];
  let images = 0;
  let line = '';
  let level = 0;
  let skip = 0;
  let tbl = 0;
  let rows: string[][] = [];
  let row: string[] = [];
  let cellText = '';
  let pre = 0;
  const flush = () => {
    const text = pre ? line.replace(/\s+$/, '') : line.replace(/\s+/g, ' ').trim();
    if (tbl) { cellText += `${cellText && text ? ' / ' : ''}${text}`; }
    else if (text) out.push(level ? `${'#'.repeat(level)} ${text}` : text, '');
    line = ''; level = 0;
  };
  for (const tk of tokens(html, true)) {
    if (tk.t === 'text') { if (!skip) line += tk.text; continue; }
    const open = tk.t === 'open';
    const n = tk.name;
    if (SKIP.has(n)) { if (!tk.self || !open) skip = Math.max(0, skip + (open ? 1 : -1)); continue; }
    if (skip) continue;
    if (/^h[1-6]$/.test(n)) { flush(); if (open) level = Number(n[1]); continue; }
    if (n === 'br') { if (tbl) line += ' / '; else flush(); continue; }
    if (n === 'li') { flush(); if (open) line = '- '; continue; }
    if (n === 'img') { images++; const alt = /\balt\s*=\s*"([^"]*)"/i.exec(open ? tk.attrs : '')?.[1]; line += alt ? ` (image, not read: ${alt}) ` : ' (image, not read) '; continue; }
    if (n === 'pre') { flush(); pre += open ? 1 : -1; continue; }
    if (n === 'table') { flush(); if (open) { if (tbl++ === 0) rows = []; } else if (--tbl === 0) out.push(...pipeTable(rows), ''); continue; }
    if (n === 'tr' && tbl === 1) { flush(); if (open) row = []; else rows.push(row); continue; }
    if ((n === 'td' || n === 'th') && tbl === 1) { if (open) { line = ''; cellText = ''; } else { flush(); row.push(cellText); cellText = ''; } continue; }
    if (BLOCK.has(n)) flush();
  }
  flush();
  return { text: out.join('\n').replace(/\n{3,}/g, '\n\n').trim(), images };
}

/** RTF's destinations that hold no text a reader sees */
const RTF_SKIP = new Set(['fonttbl', 'colortbl', 'stylesheet', 'info', 'pict', 'header', 'footer', 'headerl', 'headerr', 'headerf', 'footerl', 'footerr', 'footerf', 'object', 'themedata', 'colorschememapping', 'latentstyles', 'datastore', 'xmlnstbl', 'listtable', 'listoverridetable', 'rsidtbl', 'generator', 'pgdsctbl', 'fldinst', 'filetbl', 'revtbl', 'mmathpr', 'listtext', 'pntext', 'shppict', 'nonshppict', 'blipuid', 'bkmkstart', 'bkmkend', 'field']);

export function readRtf(rtf: string): Read {
  let cp = 'windows-1252';
  const m = /\\ansicpg(\d+)/.exec(rtf.slice(0, 2000));
  if (m) cp = `windows-${m[1]}`;
  let decoder: TextDecoder;
  try { decoder = new TextDecoder(cp); } catch { decoder = new TextDecoder('windows-1252'); }
  const out: string[] = [];
  let bytes: number[] = [];
  let text = '';
  const stack: { skip: boolean; uc: number }[] = [];
  let state = { skip: false, uc: 1 };
  let pendingSkip = 0;
  let images = 0;
  let row: string[] = [];
  let rows: string[][] = [];
  let inRow = false;
  const takeBytes = () => { if (bytes.length) { text += decoder.decode(new Uint8Array(bytes)); bytes = []; } };
  const para = () => {
    takeBytes();
    const t = text.replace(/[ \t]+/g, ' ').trim();
    text = '';
    if (inRow) { row.push(t); return; }
    if (rows.length) { out.push(...pipeTable(rows), ''); rows = []; }
    if (t) out.push(t, '');
  };
  for (let i = 0; i < rtf.length; i++) {
    const ch = rtf[i]!;
    if (ch === '{') { stack.push(state); state = { ...state }; continue; }
    if (ch === '}') { takeBytes(); state = stack.pop() ?? { skip: false, uc: 1 }; continue; }
    if (ch === '\\') {
      const next = rtf[i + 1] ?? '';
      if (next === '\\' || next === '{' || next === '}') { if (!state.skip) { takeBytes(); text += next; } i++; continue; }
      if (next === '*') { state.skip = true; i++; continue; }
      if (next === '\'') {
        const hex = rtf.slice(i + 2, i + 4);
        i += 3;
        if (pendingSkip > 0) { pendingSkip--; continue; }
        if (!state.skip) bytes.push(parseInt(hex, 16));
        continue;
      }
      if (next === '~') { if (!state.skip) text += '\u00A0'; i++; continue; }
      if (next === '-' || next === '_') { i++; continue; }
      const cw = /^\\([a-zA-Z]+)(-?\d+)? ?/.exec(rtf.slice(i, i + 40));
      if (!cw) continue;
      i += cw[0].length - 1;
      const word = cw[1]!;
      const arg = cw[2] !== undefined ? Number(cw[2]) : undefined;
      if (RTF_SKIP.has(word.toLowerCase())) { state.skip = true; if (word === 'pict') images++; continue; }
      if (state.skip) continue;
      switch (word) {
        case 'par': case 'sect': case 'page': para(); break;
        case 'line': takeBytes(); text += ' '; break;
        case 'tab': takeBytes(); text += '\t'; break;
        case 'cell': takeBytes(); inRow = true; para(); break;
        case 'row': if (inRow) { rows.push(row); row = []; inRow = false; } break;
        case 'uc': state.uc = arg ?? 1; break;
        case 'u': {
          takeBytes();
          const code = arg !== undefined && arg < 0 ? arg + 65536 : arg ?? 0;
          text += String.fromCharCode(code);
          pendingSkip = state.uc;
          break;
        }
        case 'emdash': takeBytes(); text += '—'; break;
        case 'endash': takeBytes(); text += '–'; break;
        case 'lquote': takeBytes(); text += '‘'; break;
        case 'rquote': takeBytes(); text += '’'; break;
        case 'ldblquote': takeBytes(); text += '“'; break;
        case 'rdblquote': takeBytes(); text += '”'; break;
        case 'bullet': takeBytes(); text += '•'; break;
      }
      continue;
    }
    if (ch === '\r' || ch === '\n') continue;
    if (state.skip) continue;
    if (pendingSkip > 0) { pendingSkip--; continue; }
    takeBytes();
    text += ch;
  }
  para();
  if (rows.length) out.push(...pipeTable(rows));
  return { text: out.join('\n').replace(/\n{3,}/g, '\n\n').trim(), images };
}
