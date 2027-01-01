// @ts-check
/**
 * labib-doc: Markdown into a Word file, a PDF, a PowerPoint deck or a web page, in Arabic or English, on Labib's cloud
 * computer; and the other way, a Word, PowerPoint or Excel file (or ODT, RTF, EPUB, HTML, CSV) into Markdown to read.
 *
 *   labib-doc <input.md> --to docx|pdf|pptx|html [--lang ar|en] [-o out]
 *   labib-doc read <file> [-o out.md]
 *
 * Weavon makes the DOCX with Labib's reference document for the language (reference/labib-{ar,en}.docx), and the PPTX
 * with its own default deck. For a PDF, LibreOffice (headless, a throwaway profile, a time limit) prints that DOCX;
 * Weavon's own PDF engine is not used, it lays Arabic out left to right (builds/2026-12-06-weavon-spike/REPORT.md).
 *
 * Weavon itself is used as released. Labib's add-on fixes its Arabic gaps through two stable interfaces only: the Lua
 * filter filters/labib-direction.lua (Pandoc's filter API) gives English blocks in an Arabic document, and Arabic blocks
 * in an English one, their own direction; src/ooxml.mjs then edits the finished Word or PowerPoint XML for what a filter
 * cannot reach (paragraph and table direction in a deck, table direction in Word). test/golden.test.ts checks both
 * against the pinned Weavon release (see README.md, "Updating Weavon").
 *
 * A web page (--to html) is Weavon's HTML through Labib's template (templates/labib.html: the brand's colours and fonts,
 * logical CSS) with the direction filter and filters/labib-html.lua, every local picture embedded, nothing fetched.
 * Reading (`read`) is Weavon's own reader into GitHub Markdown through filters/labib-read.lua (slides and sheets
 * numbered, images named but not read, tables kept as pipe tables). PDFs are refused: Weavon gives their Arabic reversed.
 *
 * Plain JavaScript with Node's built-ins only: the cloud computer runs it as it is, as the agents' user, offline.
 */
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { accessSync, constants, copyFileSync, existsSync, mkdtempSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, extname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { BusinessError, businessDocx, businessNote, picture, readBusiness } from './business.mjs';
import { fixDocument, fixSlide, isSlidePart } from './ooxml.mjs';
import { readZip, writeZip, zipNames } from './zip.mjs';

export const USAGE = `Usage: labib-doc <input.md> --to docx|pdf|pptx|html [--lang ar|en] [-o <output>]
       labib-doc <quotation.json> --to docx|pdf [-o <output>]
       labib-doc read <file> [-o <output.md>]

Makes a Word file (docx), a PDF, a PowerPoint deck (pptx) or a web page (html) from Markdown, in Arabic (right to left)
or English.
  --to docx|pdf|pptx|html  what to make (or give -o a name ending in .docx, .pdf, .pptx or .html)
  --lang ar|en             the document's language; without it, the front matter's lang:, else the text decides
  -o <output>              where to write it (default: the input's name with the new extension, beside it)
English paragraphs in an Arabic document (and Arabic ones in an English document) get their own direction by
themselves. To set one yourself, put the block between "::: {dir=ltr lang=en}" (or "::: {dir=rtl lang=ar}") and ":::".
In a deck, each "# heading" starts a new slide. A web page is one file, with its pictures inside and nothing to fetch.

A quotation, an invoice or a letter has a ready design: write what it says as JSON and give that file instead. The
layout, the VAT and the totals are made for you; leave out what you don't know, and it is marked "to confirm".
  { "design": "quotation", "lang": "ar", "number": "Q-1024", "date": "2027-01-05", "until": "2027-01-20",
    "from": { "name": "", "tagline": "", "cr": "", "vat": "", "address": "", "phone": "", "email": "", "web": "" },
    "to": { "name": "", "person": "", "address": "" }, "subject": "", "intro": "",
    "items": [{ "title": "", "details": "", "qty": 2, "unit": "", "price": 1500 }],
    "discount": "10%", "vat": 15, "pricesIncludeVat": false, "currency": "SAR", "terms": [""], "notes": "",
    "bank": { "name": "", "account": "", "iban": "" }, "color": "#0F766E", "logo": "logo.png" }
"design": "invoice" takes the same ("due" instead of "until"). "design": "letter" takes from, to, date, subject,
"body": ["paragraph", ...], "closing", "signer": { "name": "", "title": "" }, color and logo. "vat": 0 for none.

read turns a Word (.docx), PowerPoint (.pptx) or Excel (.xlsx) file, or .odt, .rtf, .epub, .html, .csv or .tsv, into
Markdown: headings, lists and tables, "Slide N:" before each slide and "Sheet N:" before each sheet. It prints the text,
or writes it to -o. Pictures are not read; each is marked "(image, not read)". PDFs are not read.`;

/** a mistake the person or the agent can fix; the message is printed as it is, on one line */
export class DocError extends Error {
  /** @param {string} message @param {number} [code] */
  constructor(message, code = 1) {
    super(message);
    this.code = code;
  }
}

/**
 * @typedef {'docx' | 'pdf' | 'pptx' | 'html'} Target
 * @typedef {'ar' | 'en'} Lang
 * @typedef {{ read: true, input: string, output?: string }} ReadArgs
 * @typedef {{ input: string, to: Target, lang?: Lang, output?: string } | ReadArgs | { help: true }} Args
 */

const TARGETS = /** @type {const} */ (['docx', 'pdf', 'pptx', 'html']);
/** @param {string} t @returns {t is Target} */
const isTarget = t => /** @type {readonly string[]} */ (TARGETS).includes(t);

/**
 * @param {string[]} argv the arguments after the command's name
 * @returns {Args}
 */
export function parseArgs(argv) {
  if (argv[0] === 'read') return parseReadArgs(argv.slice(1));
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
  let outExt = output ? extname(output).toLowerCase().slice(1) : '';
  if (outExt === 'htm') outExt = 'html';
  if (to === undefined) {
    if (isTarget(outExt)) to = outExt;
    else throw new DocError(`say what to make: --to docx (Word), --to pdf, --to pptx (PowerPoint) or --to html (a web page). ${hint()}`, 2);
  }
  to = to.toLowerCase();
  if (to === 'word' || to === 'doc') to = 'docx';
  if (to === 'ppt' || to === 'powerpoint' || to === 'slides' || to === 'deck') to = 'pptx';
  if (to === 'htm' || to === 'web' || to === 'page' || to === 'html5') to = 'html';
  if (!isTarget(to)) throw new DocError(`cannot make "${to}"; use --to docx, --to pdf, --to pptx or --to html`, 2);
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
 * `labib-doc read <file> [-o out.md]`
 * @param {string[]} argv the arguments after `read`
 * @returns {ReadArgs | { help: true }}
 */
function parseReadArgs(argv) {
  /** @type {string | undefined} */ let input;
  /** @type {string | undefined} */ let output;
  for (let i = 0; i < argv.length; i++) {
    const a = /** @type {string} */ (argv[i]);
    const eq = a.startsWith('--') ? a.indexOf('=') : -1;
    const flag = eq > 0 ? a.slice(0, eq) : a;
    switch (flag) {
      case '-h': case '--help': return { help: true };
      case '-o': case '--output': {
        if (eq > 0) { output = a.slice(eq + 1); break; }
        const v = argv[i + 1];
        if (v === undefined || (v.startsWith('-') && v !== '-')) throw new DocError(`${flag} needs a value. ${hint()}`, 2);
        output = v;
        i++;
        break;
      }
      case '--to': case '-t': case '--lang': case '-l':
        throw new DocError(`read takes only a file and -o; it always gives Markdown, in the file's own language. ${hint()}`, 2);
      default:
        if (a.startsWith('-') && a !== '-') throw new DocError(`unknown option ${a}. ${hint()}`, 2);
        if (input !== undefined) throw new DocError(`give one file to read, not "${input}" and "${a}". ${hint()}`, 2);
        input = a;
    }
  }
  if (input === undefined) throw new DocError(`give the file to read: labib-doc read <file.docx|pptx|xlsx>. ${hint()}`, 2);
  if (input === '-') throw new DocError('reading from standard input is not supported; save the file first', 2);
  if (output === '-') output = undefined;
  return { read: true, input, ...(output ? { output } : {}) };
}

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
 *   weavon?: string, soffice?: string, referenceDir?: string, filter?: string, tmpDir?: string,
 *   timeoutMs?: number, run?: Runner, htmlFilter?: string, template?: string, readFilter?: string,
 *   maxReadBytes?: number, maxPrintBytes?: number, hasProgram?: (cmd: string) => boolean,
 * }} Options
 */

const HERE = dirname(fileURLToPath(import.meta.url));
export const DEFAULT_REFERENCE_DIR = resolve(HERE, '..', 'reference');
export const DEFAULT_FILTER = resolve(HERE, '..', 'filters', 'labib-direction.lua');
export const DEFAULT_HTML_FILTER = resolve(HERE, '..', 'filters', 'labib-html.lua');
export const DEFAULT_READ_FILTER = resolve(HERE, '..', 'filters', 'labib-read.lua');
export const DEFAULT_TEMPLATE = resolve(HERE, '..', 'templates', 'labib.html');

/**
 * Weavon's arguments for one conversion; labib-doc and scripts/make-fixtures.ts both use them.
 * @param {{ kind: 'docx' | 'pptx' | 'html', lang: Lang, reference: string, filter: string, input: string, output: string,
 *   htmlFilter?: string, template?: string }} a
 * @returns {string[]}
 */
export function weavonArgs(a) {
  // dir: rtl makes every paragraph right to left, so an English document must not get it; ltr overrides a stray
  // `dir: rtl` in its front matter. The direction filter reads them too. A page says plain ar or en (<html lang>).
  const meta = a.kind === 'html'
    ? (a.lang === 'ar' ? ['-M', 'lang=ar', '-M', 'dir=rtl'] : ['-M', 'lang=en', '-M', 'dir=ltr'])
    : (a.lang === 'ar' ? ['-M', 'lang=ar-SA', '-M', 'dir=rtl'] : ['-M', 'lang=en-US', '-M', 'dir=ltr']);
  const kind = a.kind === 'html'
    ? ['--to=html5', '--standalone', `--template=${a.template ?? DEFAULT_TEMPLATE}`, '--embed-resources', '--wrap=none']
    : [`--to=${a.kind}`, ...(a.kind === 'docx' ? [`--reference-doc=${a.reference}`] : [])];
  const filters = [`--lua-filter=${a.filter}`, ...(a.kind === 'html' ? [`--lua-filter=${a.htmlFilter ?? DEFAULT_HTML_FILTER}`] : [])];
  return [
    '--from=markdown', ...kind, ...meta,
    ...filters, `--resource-path=${dirname(a.input)}`, '--offline', '--quiet', `--output=${a.output}`, a.input,
  ];
}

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
  const filter = o.filter ?? process.env.LABIB_DOC_FILTER ?? DEFAULT_FILTER;
  const timeoutMs = o.timeoutMs ?? (Number(process.env.LABIB_DOC_TIMEOUT_MS) || 120_000);

  const input = resolve(a.input);
  if (!existsSync(input)) throw new DocError(`${a.input} does not exist`);
  if (!statSync(input).isFile()) throw new DocError(`${a.input} is not a file`);
  const text = readFileSync(input, 'utf8');
  if (!text.trim()) throw new DocError(`${a.input} is empty`);
  const business = extname(input).toLowerCase() === '.json' ? asked(() => readBusiness(text, a.lang)) : undefined;
  if (business && a.to !== 'docx' && a.to !== 'pdf') throw new DocError(`a ${business.design} is made as --to docx or --to pdf`, 2);
  const lang = business?.lang ?? a.lang ?? detectLang(text);
  let output = resolve(a.output ?? join(dirname(input), `${basename(input, extname(input))}.${a.to}`));
  if (!extname(output)) output += `.${a.to}`;
  if (output === input) throw new DocError('the output would replace the input; give another name with -o');
  if (!existsSync(dirname(output))) throw new DocError(`the folder ${dirname(output)} does not exist`);
  try { accessSync(dirname(output), constants.W_OK); } catch { throw new DocError(`cannot write to the folder ${dirname(output)}; give another place with -o`); }
  const reference = join(referenceDir, `labib-${lang}.docx`);
  if ((a.to === 'docx' || a.to === 'pdf') && !existsSync(reference)) throw new DocError(`Labib's ${lang === 'ar' ? 'Arabic' : 'English'} reference document is missing (${reference})`);
  if (!business && !existsSync(filter)) throw new DocError(`Labib's direction filter for Weavon is missing (${filter})`);
  const htmlFilter = o.htmlFilter ?? DEFAULT_HTML_FILTER;
  const template = o.template ?? DEFAULT_TEMPLATE;
  if (a.to === 'html') {
    if (!existsSync(template)) throw new DocError(`Labib's web page template is missing (${template})`);
    if (!existsSync(htmlFilter)) throw new DocError(`Labib's web page filter for Weavon is missing (${htmlFilter})`);
  }

  const work = mkdtempSync(join(o.tmpDir ?? tmpdir(), 'labib-doc-'));
  try {
    // Weavon makes a Word file (also for a PDF), a deck or a web page
    const kind = a.to === 'pptx' ? 'pptx' : a.to === 'html' ? 'html' : 'docx';
    const made = join(work, `${basename(output, extname(output))}.${kind}`);
    if (business) {
      writeFileSync(made, asked(() => businessDocx(business, readFileSync(reference), business.logo === undefined ? undefined : logoOf(resolve(dirname(input), business.logo)))));
    } else {
      const w = await run(weavon, weavonArgs({ kind, lang, reference, filter, htmlFilter, template, input, output: made }), { cwd: dirname(input), timeoutMs });
      if (w.missing) throw new DocError('Weavon is not installed on this computer (the weavon command was not found)');
      if (w.timedOut) throw new DocError(`Weavon took longer than ${seconds(timeoutMs)} on ${a.input} and was stopped`);
      if (w.code !== 0 || !existsSync(made)) throw new DocError(`Weavon could not convert ${a.input}: ${firstLine(w.stderr) || `exit ${w.code ?? w.signal}`}`);
      if (kind === 'html') writeFileSync(made, logicalAlign(readFileSync(made, 'utf8')));
      else postProcess(made, kind, lang, a.input);
    }
    if (a.to !== 'pdf') {
      place(made, output);
      return output;
    }
    const docx = made;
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

/** a mistake in a business document's JSON, said as labib-doc says its own @template T @param {() => T} f @returns {T} */
function asked(f) {
  try { return f(); } catch (e) { throw e instanceof BusinessError ? new DocError(`${e.message}. ${hint()}`) : e; }
}

/** @param {string} file */
function logoOf(file) {
  if (!existsSync(file)) throw new BusinessError(`the logo ${file} does not exist`);
  return picture(readFileSync(file));
}

/**
 * The add-on's edits to the finished file (src/ooxml.mjs), in place.
 * @param {string} file @param {'docx' | 'pptx'} kind @param {Lang} lang @param {string} input for messages
 */
export function postProcess(file, kind, lang, input) {
  const parts = readZip(readFileSync(file));
  if (kind === 'docx') {
    const doc = parts.get('word/document.xml');
    if (!doc) throw new DocError(`Weavon wrote a Word file without a document part for ${input}`);
    parts.set('word/document.xml', Buffer.from(fixDocument(doc.toString('utf8'), lang), 'utf8'));
  } else {
    let slides = 0;
    for (const [name, data] of parts) {
      if (!isSlidePart(name)) continue;
      if (name.startsWith('ppt/slides/')) slides++;
      parts.set(name, Buffer.from(fixSlide(data.toString('utf8'), lang), 'utf8'));
    }
    if (!slides) throw new DocError(`Weavon wrote a deck without slides for ${input}`);
  }
  writeFileSync(file, writeZip(parts));
}

/**
 * A table column's alignment in a web page, logical: Weavon writes a Markdown column's `:--` and `--:` as
 * `text-align: left` and `right`, which this makes `start` and `end`, so a right-to-left table lines up the same way.
 * @param {string} html
 */
export function logicalAlign(html) {
  return html.replace(/(<t[hd]\b[^>]*\sstyle="[^"]*text-align:\s*)(left|right)\b/g, (_, head, side) => `${head}${side === 'left' ? 'start' : 'end'}`);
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

/** what `read` takes, by file extension: Weavon's input format */
export const READ_FORMATS = /** @type {const} */ ({
  docx: 'docx', pptx: 'pptx', xlsx: 'xlsx', odt: 'odt', rtf: 'rtf', epub: 'epub',
  html: 'html', htm: 'html', xhtml: 'html', csv: 'csv', tsv: 'tsv',
});
/** the largest file `read` takes, in MB (LABIB_DOC_READ_MAX_MB changes it) */
export const READ_MAX_MB = 50;
/** the longest text `read` prints; longer text must go to a file with -o */
export const PRINT_MAX_BYTES = 1024 * 1024;
/** how long Weavon may take to read a file (LABIB_DOC_TIMEOUT_MS changes it) */
export const READ_TIMEOUT_MS = 60_000;

/** older formats Weavon does not read, and what to ask for instead */
const OLD_FORMATS = /** @type {Record<string, string>} */ ({ doc: 'docx', ppt: 'pptx', xls: 'xlsx', pps: 'pptx', dot: 'docx' });

/** is a program on PATH? (for the PDF message: pdftotext is suggested only where it is installed) */
export const onPath = (/** @type {string} */ cmd) => (process.env.PATH ?? '').split(':').some(d => {
  if (!d) return false;
  try { accessSync(join(d, cmd), constants.X_OK); return true; } catch { return false; }
});

/** @param {number} bytes */
const megabytes = bytes => `${(bytes / 1024 / 1024).toFixed(bytes < 10 * 1024 * 1024 ? 1 : 0)} MB`;

/**
 * What Weavon passes over without a trace: charts in a Word file, deck or workbook, and a workbook's pictures (a Word
 * file's and a deck's pictures are marked where they stand by filters/labib-read.lua). A line saying how many, or ''.
 * @param {string} file @param {string} from
 */
export function unreadNote(file, from) {
  if (from !== 'docx' && from !== 'pptx' && from !== 'xlsx') return '';
  /** @type {string[]} */
  let names;
  try { names = zipNames(readFileSync(file)); } catch { return ''; }
  const root = from === 'docx' ? 'word' : from === 'pptx' ? 'ppt' : 'xl';
  const charts = names.filter(n => new RegExp(`^${root}/charts/chart\\d+\\.xml$`).test(n)).length;
  const pictures = from === 'xlsx' ? names.filter(n => n.startsWith('xl/media/')).length : 0;
  const parts = [];
  if (pictures) parts.push(`${pictures} ${pictures === 1 ? 'picture' : 'pictures'}`);
  if (charts) parts.push(`${charts} ${charts === 1 ? 'chart' : 'charts'}`);
  if (!parts.length) return '';
  const what = from === 'xlsx' ? 'workbook' : from === 'pptx' ? 'deck' : 'document';
  return `\n\n*(This ${what} also has ${parts.join(' and ')}, not read.)*`;
}

/**
 * Reads a Word, PowerPoint or Excel file (or ODT, RTF, EPUB, HTML, CSV or TSV) into Markdown. Returns the Markdown, or,
 * with an output, the path written.
 * @param {{ input: string, output?: string }} a
 * @param {Options} [o]
 * @returns {Promise<string>}
 */
export async function read(a, o = {}) {
  const run = o.run ?? runProgram;
  const weavon = o.weavon ?? process.env.LABIB_DOC_WEAVON ?? 'weavon';
  const filter = o.readFilter ?? process.env.LABIB_DOC_READ_FILTER ?? DEFAULT_READ_FILTER;
  const timeoutMs = o.timeoutMs ?? (Number(process.env.LABIB_DOC_TIMEOUT_MS) || READ_TIMEOUT_MS);
  const maxBytes = o.maxReadBytes ?? (Number(process.env.LABIB_DOC_READ_MAX_MB) || READ_MAX_MB) * 1024 * 1024;
  const maxPrint = o.maxPrintBytes ?? PRINT_MAX_BYTES;
  const hasProgram = o.hasProgram ?? onPath;

  const input = resolve(a.input);
  const ext = extname(input).toLowerCase().slice(1);
  if (ext === 'pdf') {
    const instead = hasProgram('pdftotext')
      ? `for its text, run pdftotext -layout ${JSON.stringify(a.input)} - and check the Arabic against the page`
      : 'ask for the Word or PowerPoint file it was made from';
    throw new DocError(`labib-doc read does not read PDFs: Weavon gives their Arabic in reverse order; ${instead}`);
  }
  if (!existsSync(input)) throw new DocError(`${a.input} does not exist`);
  if (!statSync(input).isFile()) throw new DocError(`${a.input} is not a file`);
  const from = /** @type {Record<string, string>} */ (READ_FORMATS)[ext];
  if (!from) {
    if (OLD_FORMATS[ext]) throw new DocError(`labib-doc read takes the newer .${OLD_FORMATS[ext]}, not .${ext}; ask for the file saved as .${OLD_FORMATS[ext]}`);
    if (ext === 'md' || ext === 'markdown' || ext === 'txt') throw new DocError(`${a.input} is already text; read it as it is`);
    throw new DocError(`labib-doc read cannot read ${ext ? `.${ext} files` : `${a.input} (it has no extension)`}; it reads .docx, .pptx, .xlsx, .odt, .rtf, .epub, .html, .csv and .tsv`);
  }
  const size = statSync(input).size;
  if (size === 0) throw new DocError(`${a.input} is empty`);
  if (size > maxBytes) throw new DocError(`${a.input} is ${megabytes(size)}; labib-doc read takes files up to ${megabytes(maxBytes)}`);
  if (!existsSync(filter)) throw new DocError(`Labib's reading filter for Weavon is missing (${filter})`);
  /** @type {string | undefined} */
  let output;
  if (a.output !== undefined) {
    output = resolve(a.output);
    if (!extname(output)) output += '.md';
    if (output === input) throw new DocError('the output would replace the input; give another name with -o');
    if (!existsSync(dirname(output))) throw new DocError(`the folder ${dirname(output)} does not exist`);
    try { accessSync(dirname(output), constants.W_OK); } catch { throw new DocError(`cannot write to the folder ${dirname(output)}; give another place with -o`); }
  }

  const work = mkdtempSync(join(o.tmpDir ?? tmpdir(), 'labib-doc-'));
  try {
    const made = join(work, 'read.md');
    const w = await run(weavon, [
      `--from=${from}`, '--to=gfm-raw_html', '--wrap=none', `--lua-filter=${filter}`,
      '--offline', '--quiet', `--output=${made}`, input,
    ], { cwd: work, timeoutMs });
    if (w.missing) throw new DocError('Weavon is not installed on this computer (the weavon command was not found)');
    if (w.timedOut) throw new DocError(`Weavon took longer than ${seconds(timeoutMs)} to read ${a.input} and was stopped; the file may be too large to read whole`);
    if (w.code !== 0 || !existsSync(made)) throw new DocError(`Weavon could not read ${a.input}: ${firstLine(w.stderr) || `exit ${w.code ?? w.signal}`}`);
    const text = `${readFileSync(made, 'utf8').replace(/\s+$/, '')}${unreadNote(input, from)}`.trimStart();
    if (!text) throw new DocError(`found no text in ${a.input}${from === 'docx' || from === 'pptx' ? ' (it may hold only pictures)' : ''}`);
    if (output) {
      writeFileSync(made, `${text}\n`);
      place(made, output);
      return output;
    }
    const bytes = Buffer.byteLength(text);
    if (bytes > maxPrint) throw new DocError(`the text of ${a.input} is ${megabytes(bytes)}, too long to print; write it to a file with -o <name>.md and read that in parts`);
    return text;
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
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
    if ('read' in a) { out(await read(a, o)); return 0; }
    out(await convert(a, o));
    // the sums and what is still to confirm, for the agent's reply
    if (extname(a.input).toLowerCase() === '.json') { const note = businessNote(readBusiness(readFileSync(a.input, 'utf8'), a.lang)); if (note) out(note); }
    return 0;
  } catch (e) {
    if (e instanceof DocError) { err(`labib-doc: ${e.message}`); return e.code; }
    err(`labib-doc: ${e instanceof Error ? e.message : String(e)}`.split('\n')[0] ?? 'labib-doc: failed');
    return 1;
  }
}
