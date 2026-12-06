// @ts-check
/**
 * labib-doc: Markdown into a Word file or a PDF, in Arabic or English, on Labib's cloud computer.
 *
 *   labib-doc <input.md> --to docx|pdf [--lang ar|en] [-o out]
 *
 * Weavon makes the DOCX with Labib's reference document for the language (reference/labib-{ar,en}.docx). For a PDF,
 * LibreOffice (headless, a throwaway profile, a time limit) prints that DOCX. Weavon's own PDF engine and its PPTX are
 * not used: they lay Arabic out left to right (builds/2026-12-06-weavon-spike/REPORT.md).
 *
 * Plain JavaScript with Node's built-ins only: the cloud computer runs it as it is, as the agents' user, offline.
 */
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { accessSync, constants, copyFileSync, existsSync, mkdtempSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, extname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readZip, writeZip } from './zip.mjs';

export const USAGE = `Usage: labib-doc <input.md> --to docx|pdf [--lang ar|en] [-o <output>]

Makes a Word file (docx) or a PDF from Markdown, in Arabic (right to left) or English.
  --to docx|pdf   what to make (or give -o a name ending in .docx or .pdf)
  --lang ar|en    the document's language; without it, the front matter's lang:, else the text decides
  -o <output>     where to write it (default: the input's name with the new extension, beside it)
In an Arabic document, put an English block between "::: {dir=ltr lang=en}" and ":::".`;

/** a mistake the person or the agent can fix; the message is printed as it is, on one line */
export class DocError extends Error {
  /** @param {string} message @param {number} [code] */
  constructor(message, code = 1) {
    super(message);
    this.code = code;
  }
}

/**
 * @typedef {'docx' | 'pdf'} Target
 * @typedef {'ar' | 'en'} Lang
 * @typedef {{ input: string, to: Target, lang?: Lang, output?: string } | { help: true }} Args
 */

/**
 * @param {string[]} argv the arguments after the command's name
 * @returns {Args}
 */
export function parseArgs(argv) {
  /** @type {string | undefined} */ let input;
  /** @type {string | undefined} */ let to;
  /** @type {string | undefined} */ let lang;
  /** @type {string | undefined} */ let output;
  const value = (/** @type {string} */ flag, /** @type {number} */ i) => {
    const v = argv[i + 1];
    if (v === undefined || (v.startsWith('-') && v !== '-')) throw new DocError(`${flag} needs a value. ${hint()}`, 2);
    return v;
  };
  for (let i = 0; i < argv.length; i++) {
    const a = /** @type {string} */ (argv[i]);
    const eq = a.startsWith('--') ? a.indexOf('=') : -1;
    const flag = eq > 0 ? a.slice(0, eq) : a;
    const inline = eq > 0 ? a.slice(eq + 1) : undefined;
    const take = () => { if (inline !== undefined) return inline; const v = value(flag, i); i++; return v; };
    switch (flag) {
      case '-h': case '--help': return { help: true };
      case '--to': case '-t': to = take(); break;
      case '--lang': case '-l': lang = take(); break;
      case '-o': case '--output': output = take(); break;
      default:
        if (a.startsWith('-') && a !== '-') throw new DocError(`unknown option ${a}. ${hint()}`, 2);
        if (input !== undefined) throw new DocError(`give one input file, not "${input}" and "${a}". ${hint()}`, 2);
        input = a;
    }
  }
  if (input === undefined) throw new DocError(`give the Markdown file to convert. ${hint()}`, 2);
  if (input === '-') throw new DocError('reading from standard input is not supported; save the Markdown to a file first', 2);
  const outExt = output ? extname(output).toLowerCase().slice(1) : '';
  if (to === undefined) {
    if (outExt === 'docx' || outExt === 'pdf') to = outExt;
    else throw new DocError(`say what to make: --to docx (Word) or --to pdf. ${hint()}`, 2);
  }
  to = to.toLowerCase();
  if (to === 'pptx' || to === 'ppt' || to === 'powerpoint') {
    throw new DocError('PowerPoint is not supported yet; make a Word file (--to docx) or a PDF (--to pdf)', 2);
  }
  if (to === 'word' || to === 'doc') to = 'docx';
  if (to !== 'docx' && to !== 'pdf') throw new DocError(`cannot make "${to}"; use --to docx or --to pdf`, 2);
  if (output && outExt && outExt !== to) throw new DocError(`the output ${output} ends in .${outExt} but --to is ${to}`, 2);
  if (lang !== undefined) {
    lang = lang.toLowerCase();
    if (lang.startsWith('ar')) lang = 'ar';
    else if (lang.startsWith('en')) lang = 'en';
    else throw new DocError(`unknown language "${lang}"; use --lang ar or --lang en`, 2);
  }
  return { input, to: /** @type {Target} */ (to), ...(lang ? { lang: /** @type {Lang} */ (lang) } : {}), ...(output ? { output } : {}) };
}

const hint = () => 'Run labib-doc --help for how to use it.';

/**
 * The YAML front matter at the very start of a Markdown file, if any.
 * @param {string} text
 */
export function frontMatter(text) {
  const m = /^﻿?---[ \t]*\r?\n([\s\S]*?)\r?\n(?:---|\.\.\.)[ \t]*(?:\r?\n|$)/.exec(text);
  return m ? /** @type {string} */ (m[1]) : '';
}

/**
 * The document's language: the front matter's `lang:` when it says ar or en, else Arabic when Arabic letters make up at
 * least a quarter of the letters (an Arabic report full of product names is still Arabic; an English text quoting one
 * Arabic line is not).
 * @param {string} text
 * @returns {Lang}
 */
export function detectLang(text) {
  const declared = /^lang:\s*["']?([A-Za-z]{2})/m.exec(frontMatter(text))?.[1]?.toLowerCase();
  if (declared === 'ar' || declared === 'en') return declared;
  // code (fenced and inline) and link targets say nothing about the language
  const prose = text.replace(/```[\s\S]*?```|~~~[\s\S]*?~~~/g, ' ').replace(/`[^`\n]*`/g, ' ').replace(/\]\([^)]*\)/g, ']');
  const arabic = (prose.match(/[؀-ۿݐ-ݿࢠ-ࣿﭐ-﷿ﹰ-﻿]/g) ?? []).length;
  const latin = (prose.match(/[A-Za-z]/g) ?? []).length;
  return arabic > 0 && arabic * 3 >= latin ? 'ar' : 'en';
}

/** title-block styles: Weavon leaves their paragraphs unmarked even in a right-to-left document */
const TITLE_BLOCK = new Set(['Title', 'Subtitle', 'Author', 'Date', 'Abstract', 'AbstractTitle']);
/** pPr children that come after w:bidi in the schema: a new w:bidi goes before the first of them */
const AFTER_BIDI = ['adjustRightInd', 'snapToGrid', 'spacing', 'ind', 'contextualSpacing', 'mirrorIndents', 'suppressOverlap', 'jc',
  'textDirection', 'textAlignment', 'textboxTightWrap', 'outlineLvl', 'divId', 'cnfStyle', 'rPr', 'sectPr', 'pPrChange'];
const LTR = '<w:bidi w:val="0"/>';

/**
 * An Arabic document's paragraphs inherit right to left from the reference's styles. Weavon marks every paragraph of a
 * `dir: rtl` document with `<w:bidi/>`, except the title block and the paragraphs of a `::: {dir=ltr}` block; those
 * left-to-right ones would inherit right to left, so they are marked left to right here. Code blocks are always left
 * to right.
 * @param {string} xml word/document.xml
 * @returns {string}
 */
export function fixDirections(xml) {
  return xml.replace(/<w:p(?=[\s>/])([^>]*?)(\/?)>(\s*<w:pPr>([\s\S]*?)<\/w:pPr>)?/g, (whole, attrs, empty, pPrWhole, pPr) => {
    if (empty) return whole; // <w:p/>: an empty paragraph has no text to lay out
    if (pPrWhole === undefined) return `<w:p${attrs}><w:pPr>${LTR}</w:pPr>`;
    const style = /<w:pStyle w:val="([^"]+)"/.exec(pPr)?.[1];
    let inner = /** @type {string} */ (pPr);
    if (style === 'SourceCode') inner = inner.replace(/<w:bidi\b[^>]*\/>/g, '');
    else if (/<w:bidi\b/.test(inner) || (style && TITLE_BLOCK.has(style))) return whole;
    return `<w:p${attrs}><w:pPr>${insertBidi(inner)}</w:pPr>`;
  });
}

/** tblPr children that come before w:bidiVisual in the schema */
const BEFORE_VISUAL = /^(?:<w:tblStyle\b[^>]*\/>|<w:tblpPr\b[^>]*\/>|<w:tblOverlap\b[^>]*\/>)*/;

/**
 * A table whose paragraphs all read left to right (a table inside a `::: {dir=ltr}` block) keeps its columns left to
 * right, against the Arabic reference's table style. Run after `fixDirections`. Tables inside tables are left as they are.
 * @param {string} xml word/document.xml
 * @returns {string}
 */
export function fixTables(xml) {
  return xml.replace(/<w:tbl>(\s*<w:tblPr>)([\s\S]*?)(<\/w:tblPr>)([\s\S]*?)<\/w:tbl>/g, (whole, open, tblPr, close, rest) => {
    if (rest.includes('<w:tbl>') || /<w:bidiVisual\b/.test(tblPr)) return whole;
    const paras = rest.match(/<w:pPr>[\s\S]*?<\/w:pPr>/g) ?? [];
    if (!paras.length || !paras.every((/** @type {string} */ p) => p.includes(LTR))) return whole;
    const head = BEFORE_VISUAL.exec(tblPr)?.[0] ?? '';
    return `<w:tbl>${open}${head}<w:bidiVisual w:val="0"/>${tblPr.slice(head.length)}${close}${rest}</w:tbl>`;
  });
}

/** @param {string} pPr */
function insertBidi(pPr) {
  let at = pPr.length;
  for (const name of AFTER_BIDI) {
    const i = pPr.search(new RegExp(`<w:${name}[\\s/>]`));
    if (i >= 0 && i < at) at = i;
  }
  return pPr.slice(0, at) + LTR + pPr.slice(at);
}

/**
 * @typedef {{ code: number | null, signal: NodeJS.Signals | null, stderr: string, timedOut: boolean, missing: boolean }} RunResult
 * @typedef {(cmd: string, args: string[], o: { cwd?: string, env?: NodeJS.ProcessEnv, timeoutMs: number }) => Promise<RunResult>} Runner
 */

/**
 * Runs a program in its own process group, so a timeout ends it and everything it started (LibreOffice's soffice
 * starts soffice.bin).
 * @type {Runner}
 */
export const runProgram = (cmd, args, o) => new Promise(done => {
  /** @type {import('node:child_process').ChildProcess} */
  let child;
  try {
    child = spawn(cmd, args, { cwd: o.cwd, env: o.env, stdio: ['ignore', 'ignore', 'pipe'], detached: true });
  } catch {
    done({ code: null, signal: null, stderr: '', timedOut: false, missing: true });
    return;
  }
  let stderr = '';
  let timedOut = false;
  child.stderr?.on('data', d => { if (stderr.length < 64 * 1024) stderr += String(d); });
  const timer = setTimeout(() => {
    timedOut = true;
    try { if (child.pid) process.kill(-child.pid, 'SIGKILL'); } catch { child.kill('SIGKILL'); }
  }, o.timeoutMs);
  child.on('error', e => {
    clearTimeout(timer);
    done({ code: null, signal: null, stderr: String(e), timedOut: false, missing: /** @type {NodeJS.ErrnoException} */ (e).code === 'ENOENT' });
  });
  child.on('close', (code, signal) => {
    clearTimeout(timer);
    // whatever the program left running in its group goes too
    try { if (child.pid) process.kill(-child.pid, 'SIGKILL'); } catch { /* the group is already gone */ }
    done({ code, signal, stderr, timedOut, missing: false });
  });
});

/** the first line of a program's complaint worth showing */
const firstLine = (/** @type {string} */ s) => s.split('\n').map(l => l.trim()).find(l => l && !/^warning\b/i.test(l)) ?? s.trim().split('\n')[0] ?? '';

/**
 * @typedef {{
 *   weavon?: string, soffice?: string, referenceDir?: string, tmpDir?: string,
 *   timeoutMs?: number, run?: Runner,
 * }} Options
 */

const HERE = dirname(fileURLToPath(import.meta.url));
export const DEFAULT_REFERENCE_DIR = resolve(HERE, '..', 'reference');

/**
 * Makes the document. Returns the path written.
 * @param {{ input: string, to: Target, lang?: Lang, output?: string }} a
 * @param {Options} [o]
 * @returns {Promise<string>}
 */
export async function convert(a, o = {}) {
  const run = o.run ?? runProgram;
  const weavon = o.weavon ?? process.env.LABIB_DOC_WEAVON ?? 'weavon';
  const soffice = o.soffice ?? process.env.LABIB_DOC_SOFFICE ?? 'soffice';
  const referenceDir = o.referenceDir ?? process.env.LABIB_DOC_REFERENCES ?? DEFAULT_REFERENCE_DIR;
  const timeoutMs = o.timeoutMs ?? (Number(process.env.LABIB_DOC_TIMEOUT_MS) || 120_000);

  const input = resolve(a.input);
  if (!existsSync(input)) throw new DocError(`${a.input} does not exist`);
  if (!statSync(input).isFile()) throw new DocError(`${a.input} is not a file`);
  const text = readFileSync(input, 'utf8');
  if (!text.trim()) throw new DocError(`${a.input} is empty`);
  const lang = a.lang ?? detectLang(text);
  let output = resolve(a.output ?? join(dirname(input), `${basename(input, extname(input))}.${a.to}`));
  if (!extname(output)) output += `.${a.to}`;
  if (output === input) throw new DocError('the output would replace the input; give another name with -o');
  if (!existsSync(dirname(output))) throw new DocError(`the folder ${dirname(output)} does not exist`);
  try { accessSync(dirname(output), constants.W_OK); } catch { throw new DocError(`cannot write to the folder ${dirname(output)}; give another place with -o`); }
  const reference = join(referenceDir, `labib-${lang}.docx`);
  if (!existsSync(reference)) throw new DocError(`Labib's ${lang === 'ar' ? 'Arabic' : 'English'} reference document is missing (${reference})`);

  const work = mkdtempSync(join(o.tmpDir ?? tmpdir(), 'labib-doc-'));
  try {
    const docx = join(work, `${basename(output, extname(output))}.docx`);
    // dir: rtl makes every paragraph right to left, so an English document must not get it; ltr overrides a stray
    // `dir: rtl` in its front matter
    const meta = lang === 'ar' ? ['-M', 'lang=ar-SA', '-M', 'dir=rtl'] : ['-M', 'lang=en-US', '-M', 'dir=ltr'];
    const w = await run(weavon, [
      '--from=markdown', '--to=docx', `--reference-doc=${reference}`, ...meta,
      `--resource-path=${dirname(input)}`, '--offline', '--quiet', `--output=${docx}`, input,
    ], { cwd: dirname(input), timeoutMs });
    if (w.missing) throw new DocError('Weavon is not installed on this computer (the weavon command was not found)');
    if (w.timedOut) throw new DocError(`Weavon took longer than ${seconds(timeoutMs)} on ${a.input} and was stopped`);
    if (w.code !== 0 || !existsSync(docx)) throw new DocError(`Weavon could not convert ${a.input}: ${firstLine(w.stderr) || `exit ${w.code ?? w.signal}`}`);
    if (lang === 'ar') {
      const parts = readZip(readFileSync(docx));
      const doc = parts.get('word/document.xml');
      if (!doc) throw new DocError(`Weavon wrote a Word file without a document part for ${a.input}`);
      parts.set('word/document.xml', Buffer.from(fixTables(fixDirections(doc.toString('utf8'))), 'utf8'));
      writeFileSync(docx, writeZip(parts));
    }
    if (a.to === 'docx') {
      place(docx, output);
      return output;
    }
    // LibreOffice: a profile of its own in the work folder (never the person's), no window, no restore, no lock files
    const profile = `file://${encodeURI(join(work, 'profile'))}`;
    const outDir = join(work, 'pdf');
    const env = { ...process.env, HOME: work, TMPDIR: work, SAL_USE_VCLPLUGIN: 'svp' };
    /** @type {RunResult} */
    let l;
    try {
      l = await run(soffice, [
        `-env:UserInstallation=${profile}`, '--headless', '--invisible', '--norestore', '--nolockcheck',
        '--nodefault', '--nologo', '--convert-to', 'pdf:writer_pdf_Export', '--outdir', outDir, docx,
      ], { cwd: work, env, timeoutMs });
    } finally {
      // a LibreOffice stopped at the time limit leaves its single-instance socket in /tmp; it is this run's own
      for (const pipe of officePipes(profile)) rmSync(pipe, { force: true });
    }
    if (l.missing) throw new DocError('LibreOffice is not installed on this computer (the soffice command was not found)');
    if (l.timedOut) throw new DocError(`LibreOffice took longer than ${seconds(timeoutMs)} to make the PDF and was stopped`);
    const pdf = join(outDir, `${basename(docx, '.docx')}.pdf`);
    if (l.code !== 0 || !existsSync(pdf)) throw new DocError(`LibreOffice could not make the PDF: ${firstLine(l.stderr) || `exit ${l.code ?? l.signal}`}`);
    place(pdf, output);
    return output;
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
}

/**
 * Moves a finished file into place (copies it when the work folder is on another disk).
 * @param {string} from @param {string} to
 */
function place(from, to) {
  try { renameSync(from, to); return; } catch { /* another disk: copy */ }
  try { copyFileSync(from, to); } catch (e) {
    throw new DocError(`could not save ${to}: ${/** @type {NodeJS.ErrnoException} */ (e).code ?? String(e)}`);
  }
}

/** @param {number} ms */
const seconds = ms => `${Math.max(1, Math.round(ms / 1000))} s`;

/**
 * Where LibreOffice keeps its single-instance socket for a profile: /tmp (or /var/tmp) OSL_PIPE_<uid>_SingleOfficeIPC_
 * and the MD5 of the profile's URL in UTF-16, each byte in hex without a leading zero (desktop/source/app/officeipcthread.cxx).
 * @param {string} profileUrl
 * @param {number} [uid]
 * @returns {string[]}
 */
export function officePipes(profileUrl, uid = process.getuid?.() ?? 0) {
  const hash = [...createHash('md5').update(Buffer.from(profileUrl, 'utf16le')).digest()].map(b => b.toString(16)).join('');
  return ['/tmp', '/var/tmp'].map(dir => join(dir, `OSL_PIPE_${uid}_SingleOfficeIPC_${hash}`));
}

/**
 * @param {string[]} argv
 * @param {Options & { out?: (s: string) => void, err?: (s: string) => void }} [o]
 * @returns {Promise<number>} the exit code
 */
export async function main(argv, o = {}) {
  const out = o.out ?? (s => process.stdout.write(`${s}\n`));
  const err = o.err ?? (s => process.stderr.write(`${s}\n`));
  try {
    const a = parseArgs(argv);
    if ('help' in a) { out(USAGE); return 0; }
    out(await convert(a, o));
    return 0;
  } catch (e) {
    if (e instanceof DocError) { err(`labib-doc: ${e.message}`); return e.code; }
    err(`labib-doc: ${e instanceof Error ? e.message : String(e)}`.split('\n')[0] ?? 'labib-doc: failed');
    return 1;
  }
}
