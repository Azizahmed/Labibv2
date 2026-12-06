// @ts-check
/**
 * labib-doc: Markdown into a Word file, a PDF or a PowerPoint deck, in Arabic or English, on Labib's cloud computer.
 *
 *   labib-doc <input.md> --to docx|pdf|pptx [--lang ar|en] [-o out]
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
 * Plain JavaScript with Node's built-ins only: the cloud computer runs it as it is, as the agents' user, offline.
 */
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { accessSync, constants, copyFileSync, existsSync, mkdtempSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, extname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { fixDocument, fixSlide, isSlidePart } from './ooxml.mjs';
import { readZip, writeZip } from './zip.mjs';

export const USAGE = `Usage: labib-doc <input.md> --to docx|pdf|pptx [--lang ar|en] [-o <output>]

Makes a Word file (docx), a PDF or a PowerPoint deck (pptx) from Markdown, in Arabic (right to left) or English.
  --to docx|pdf|pptx  what to make (or give -o a name ending in .docx, .pdf or .pptx)
  --lang ar|en        the document's language; without it, the front matter's lang:, else the text decides
  -o <output>         where to write it (default: the input's name with the new extension, beside it)
English paragraphs in an Arabic document (and Arabic ones in an English document) get their own direction by
themselves. To set one yourself, put the block between "::: {dir=ltr lang=en}" (or "::: {dir=rtl lang=ar}") and ":::".
In a deck, each "# heading" starts a new slide.`;

/** a mistake the person or the agent can fix; the message is printed as it is, on one line */
export class DocError extends Error {
  /** @param {string} message @param {number} [code] */
  constructor(message, code = 1) {
    super(message);
    this.code = code;
  }
}

/**
 * @typedef {'docx' | 'pdf' | 'pptx'} Target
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
    if (outExt === 'docx' || outExt === 'pdf' || outExt === 'pptx') to = outExt;
    else throw new DocError(`say what to make: --to docx (Word), --to pdf or --to pptx (PowerPoint). ${hint()}`, 2);
  }
  to = to.toLowerCase();
  if (to === 'word' || to === 'doc') to = 'docx';
  if (to === 'ppt' || to === 'powerpoint' || to === 'slides' || to === 'deck') to = 'pptx';
  if (to !== 'docx' && to !== 'pdf' && to !== 'pptx') throw new DocError(`cannot make "${to}"; use --to docx, --to pdf or --to pptx`, 2);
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
 *   timeoutMs?: number, run?: Runner,
 * }} Options
 */

const HERE = dirname(fileURLToPath(import.meta.url));
export const DEFAULT_REFERENCE_DIR = resolve(HERE, '..', 'reference');
export const DEFAULT_FILTER = resolve(HERE, '..', 'filters', 'labib-direction.lua');

/**
 * Weavon's arguments for one conversion; labib-doc and scripts/make-fixtures.ts both use them.
 * @param {{ kind: 'docx' | 'pptx', lang: Lang, reference: string, filter: string, input: string, output: string }} a
 * @returns {string[]}
 */
export function weavonArgs(a) {
  // dir: rtl makes every paragraph right to left, so an English document must not get it; ltr overrides a stray
  // `dir: rtl` in its front matter. The direction filter reads them too.
  const meta = a.lang === 'ar' ? ['-M', 'lang=ar-SA', '-M', 'dir=rtl'] : ['-M', 'lang=en-US', '-M', 'dir=ltr'];
  return [
    '--from=markdown', `--to=${a.kind}`, ...(a.kind === 'docx' ? [`--reference-doc=${a.reference}`] : []), ...meta,
    `--lua-filter=${a.filter}`, `--resource-path=${dirname(a.input)}`, '--offline', '--quiet', `--output=${a.output}`, a.input,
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
  const lang = a.lang ?? detectLang(text);
  let output = resolve(a.output ?? join(dirname(input), `${basename(input, extname(input))}.${a.to}`));
  if (!extname(output)) output += `.${a.to}`;
  if (output === input) throw new DocError('the output would replace the input; give another name with -o');
  if (!existsSync(dirname(output))) throw new DocError(`the folder ${dirname(output)} does not exist`);
  try { accessSync(dirname(output), constants.W_OK); } catch { throw new DocError(`cannot write to the folder ${dirname(output)}; give another place with -o`); }
  const reference = join(referenceDir, `labib-${lang}.docx`);
  if (a.to !== 'pptx' && !existsSync(reference)) throw new DocError(`Labib's ${lang === 'ar' ? 'Arabic' : 'English'} reference document is missing (${reference})`);
  if (!existsSync(filter)) throw new DocError(`Labib's direction filter for Weavon is missing (${filter})`);

  const work = mkdtempSync(join(o.tmpDir ?? tmpdir(), 'labib-doc-'));
  try {
    // Weavon makes a Word file (also for a PDF) or a deck
    const kind = a.to === 'pptx' ? 'pptx' : 'docx';
    const made = join(work, `${basename(output, extname(output))}.${kind}`);
    const w = await run(weavon, weavonArgs({ kind, lang, reference, filter, input, output: made }), { cwd: dirname(input), timeoutMs });
    if (w.missing) throw new DocError('Weavon is not installed on this computer (the weavon command was not found)');
    if (w.timedOut) throw new DocError(`Weavon took longer than ${seconds(timeoutMs)} on ${a.input} and was stopped`);
    if (w.code !== 0 || !existsSync(made)) throw new DocError(`Weavon could not convert ${a.input}: ${firstLine(w.stderr) || `exit ${w.code ?? w.signal}`}`);
    postProcess(made, kind, lang, a.input);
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
