/**
 * A stored file's text, with no model and no outside service, one file at a time (the host's queue):
 *
 * - text files (Markdown, plain text, CSV, JSON, code) as they are, from Labib's stored copy;
 * - Word, PowerPoint, Excel, ODT, RTF and HTML: on the cloud computer through `labib-doc read` (Weavon, with Labib's
 *   reading filter), on the desktop app through this package's own readers (office.ts, markup.ts), which write the same
 *   Markdown; the cloud falls back to them when `labib-doc` isn't there;
 * - PDFs: on the cloud computer through poppler's `pdftotext` (in the image only: it is GPL), page by page; on the
 *   desktop app not at all (no reader there passed the Arabic reading-order test: test/pdf.golden.test.ts), so a PDF is
 *   listed there but not searchable. A PDF with no text (a scan) is image-only: there is no OCR;
 * - pictures are image-only; anything else is not searchable.
 * Files that hold secrets by their kind (.env, keys, certificates, Labib's vault) are never read.
 */
import { execFile } from 'node:child_process';
import { copyFileSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, extname, join } from 'node:path';
import type { TextKind } from '../chunk';
import { readDocx, readOdt, readPptx, readXlsx, type Read } from './office';
import { readHtml, readRtf } from './markup';

export type Extractor = 'desktop' | 'cloud';
export type ExtractStatus = 'ready' | 'image_only' | 'unsupported' | 'failed' | 'blocked';
export interface Extracted { status: ExtractStatus; kind: TextKind; text: string; via: string; reason?: string }

export interface RunResult { code: number | null; stdout: string; stderr: string; missing?: boolean }
export type Run = (cmd: string, args: string[], o: { timeoutMs: number }) => Promise<RunResult>;

export interface ExtractOptions {
  extractor: Extractor;
  /** runs a program (on the cloud computer the core's spawns run as the agents' user); the default is `execFile` */
  run?: Run;
  /** hands a temporary file or folder to the user the programs run as (`CoreDeps.agentOwn`) */
  own?: (path: string) => void;
  tmpDir?: string;
  timeoutMs?: number;
}

const TEXT: Record<string, TextKind> = {
  md: 'markdown', markdown: 'markdown', mdx: 'markdown', txt: 'text', text: 'text', rst: 'text', org: 'text', log: 'text', tex: 'text', srt: 'text', vtt: 'text',
  csv: 'csv', tsv: 'csv',
};
const CODE = new Set([
  'json', 'jsonl', 'ndjson', 'yaml', 'yml', 'toml', 'ini', 'cfg', 'conf', 'xml', 'sql', 'graphql', 'proto',
  'js', 'mjs', 'cjs', 'jsx', 'ts', 'mts', 'cts', 'tsx', 'py', 'rb', 'go', 'rs', 'java', 'kt', 'kts', 'swift', 'c', 'h', 'cc', 'cpp', 'hpp', 'cs',
  'php', 'sh', 'bash', 'zsh', 'fish', 'ps1', 'css', 'scss', 'less', 'vue', 'svelte', 'lua', 'r', 'pl', 'dart', 'scala', 'ex', 'exs', 'erl', 'hs', 'clj', 'm', 'mm',
]);
const OFFICE = new Set(['docx', 'pptx', 'xlsx', 'odt', 'rtf', 'html', 'htm', 'xhtml', 'epub']);
const IMAGE = new Set(['png', 'jpg', 'jpeg', 'gif', 'webp', 'heic', 'heif', 'bmp', 'tif', 'tiff', 'svg', 'avif', 'ico']);

/** a file name that is a secret's by its kind: never read, whoever asks */
export function isSecretName(name: string): boolean {
  const n = basename(name).toLowerCase();
  return /^\.env(\..*)?$/.test(n) || n.endsWith('.env')
    || /\.(key|pem|p12|pfx|crt|cer|der|csr|keystore|jks|asc|gpg|pgp|kdbx|ovpn|ppk)$/.test(n)
    || /^id_(rsa|dsa|ecdsa|ed25519)(\.pub)?$/.test(n)
    || /^(credentials?|secrets?|service[-_]account)([-_.][\w-]+)?\.(json|ya?ml|toml|ini|txt)$/.test(n)
    || ['vault.json', '.netrc', '.npmrc', '.pypirc', '.pgpass', '.git-credentials', 'known_hosts', 'authorized_keys'].includes(n);
}

/** a path inside Labib's own vault (the core's `vault.json` and `vault-keys/`) */
export const isVaultPath = (p: string): boolean => /(^|[\\/])vault-keys([\\/]|$)/.test(p) || /(^|[\\/])vault\.json$/.test(p);

/** what the text says about itself that no reference file should hold */
const PRIVATE_KEY = /-----BEGIN ([A-Z ]+ )?PRIVATE KEY-----/;

export const extOf = (name: string): string => extname(name).slice(1).toLowerCase();

/** whether this computer can make a file of this name searchable at all (before reading it) */
export function readable(name: string, extractor: Extractor): boolean {
  const ext = extOf(name);
  if (TEXT[ext] || CODE.has(ext)) return true;
  if (ext === 'pdf') return extractor === 'cloud';
  if (ext === 'epub') return extractor === 'cloud';
  return OFFICE.has(ext);
}

/** a text file's characters: UTF-8 (a BOM dropped) or UTF-16 with its BOM; null when it is binary */
export function decodeText(buf: Buffer): string | null {
  if (buf.length >= 2 && buf[0] === 0xff && buf[1] === 0xfe) return new TextDecoder('utf-16le').decode(buf.subarray(2));
  if (buf.length >= 2 && buf[0] === 0xfe && buf[1] === 0xff) return new TextDecoder('utf-16be').decode(buf.subarray(2));
  const head = buf.subarray(0, 8192);
  if (head.includes(0)) return null;
  return new TextDecoder('utf-8').decode(buf).replace(/^\uFEFF/, '');
}

const defaultRun: Run = (cmd, args, o) => new Promise((resolve) => {
  execFile(cmd, args, { timeout: o.timeoutMs, maxBuffer: 64 * 1024 * 1024, encoding: 'utf8', windowsHide: true }, (err, stdout, stderr) => {
    const e = err as (NodeJS.ErrnoException & { code?: string | number }) | null;
    resolve({ code: e ? (typeof e.code === 'number' ? e.code : 1) : 0, stdout: String(stdout ?? ''), stderr: String(stderr ?? ''), ...(e?.code === 'ENOENT' ? { missing: true } : {}) });
  });
});

const BIDI_MARKS = /[\u202A-\u202E\u2066-\u2069\u200E\u200F]/g;

/** pdftotext's pages (form feeds between them) with a "## Page N" line before each */
export function pdfPages(raw: string): { text: string; pages: number; letters: number } {
  // in a right-to-left line pdftotext wraps a number or Latin run in LRE…PDF marks, with the space that follows it in
  // reading order moved to its start ("للمشروع \u202A 4500000\u202Cريال"): the space goes back after the run
  const pages = raw.replace(/\u202A([ \t]+)([^\u202A-\u202E\n]*?)\u202C/g, (_, sp: string, run: string) => `${run}${sp}`).replace(BIDI_MARKS, '').split('\f');
  while (pages.length && !pages.at(-1)!.trim()) pages.pop();
  const letters = pages.join('').replace(/\s+/g, '').length;
  const text = pages.map((p, i) => `## Page ${i + 1}\n\n${p.replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim()}`).join('\n\n');
  return { text, pages: pages.length, letters };
}

/** the same Markdown `labib-doc read` writes, from this package's own readers */
function readHere(ext: string, buf: Buffer): Read {
  switch (ext) {
    case 'docx': return readDocx(buf);
    case 'pptx': return readPptx(buf);
    case 'xlsx': return readXlsx(buf);
    case 'odt': return readOdt(buf);
    case 'rtf': return readRtf(buf.toString('latin1'));
    case 'html': case 'htm': case 'xhtml': return readHtml(decodeText(buf) ?? '');
    default: throw new Error(`.${ext} files are not read on this computer`);
  }
}

/** a temporary copy of the file, with its own extension, in a folder the programs' user may use */
function scratchCopy(path: string, ext: string, o: ExtractOptions): { dir: string; file: string } {
  const dir = mkdtempSync(join(o.tmpDir ?? tmpdir(), 'labib-knowledge-'));
  const file = join(dir, `input.${ext}`);
  copyFileSync(path, file);
  if (o.own) { o.own(dir); o.own(file); }
  return { dir, file };
}

export async function extractFile(path: string, name: string, o: ExtractOptions): Promise<Extracted> {
  const ext = extOf(name);
  const run = o.run ?? defaultRun;
  const timeoutMs = o.timeoutMs ?? 120_000;
  if (isSecretName(name) || isVaultPath(path)) return { status: 'blocked', kind: 'text', text: '', via: 'none', reason: 'a secret’s kind of file' };
  if (IMAGE.has(ext)) return { status: 'image_only', kind: 'text', text: '', via: 'none' };
  try {
    if (TEXT[ext] || CODE.has(ext)) {
      const text = decodeText(readFileSync(path));
      if (text === null) return { status: 'unsupported', kind: 'text', text: '', via: 'text', reason: 'not text' };
      if (PRIVATE_KEY.test(text)) return { status: 'blocked', kind: 'text', text: '', via: 'text', reason: 'holds a private key' };
      return { status: 'ready', kind: TEXT[ext] ?? 'code', text, via: 'text' };
    }
    if (ext === 'pdf') {
      if (o.extractor !== 'cloud') return { status: 'unsupported', kind: 'markdown', text: '', via: 'none', reason: 'PDFs are searchable on the cloud computer only' };
      const tmp = scratchCopy(path, ext, o);
      try {
        const r = await run('pdftotext', ['-enc', 'UTF-8', tmp.file, '-'], { timeoutMs });
        if (r.missing) return { status: 'unsupported', kind: 'markdown', text: '', via: 'pdftotext', reason: 'pdftotext is not installed' };
        if (r.code !== 0) return { status: 'failed', kind: 'markdown', text: '', via: 'pdftotext', reason: firstLine(r.stderr) || `exit ${r.code}` };
        const p = pdfPages(r.stdout);
        // a scan: pages with next to no text on them
        if (!p.pages || p.letters < p.pages * 20) return { status: 'image_only', kind: 'markdown', text: '', via: 'pdftotext' };
        return { status: 'ready', kind: 'markdown', text: p.text, via: 'pdftotext' };
      } finally { rmSync(tmp.dir, { recursive: true, force: true }); }
    }
    if (!OFFICE.has(ext)) return { status: 'unsupported', kind: 'text', text: '', via: 'none' };
    let read: Read | null = null;
    let via = 'labib';
    if (o.extractor === 'cloud') {
      const tmp = scratchCopy(path, ext, o);
      try {
        const out = join(tmp.dir, 'read.md');
        const r = await run('labib-doc', ['read', tmp.file, '-o', out], { timeoutMs });
        if (!r.missing) {
          if (r.code !== 0) return { status: 'failed', kind: 'markdown', text: '', via: 'labib-doc', reason: firstLine(r.stderr) || `exit ${r.code}` };
          read = { text: readFileSync(out, 'utf8'), images: 0 };
          via = 'labib-doc';
        }
      } finally { rmSync(tmp.dir, { recursive: true, force: true }); }
    }
    if (!read) {
      if (ext === 'epub') return { status: 'unsupported', kind: 'markdown', text: '', via: 'none' };
      read = readHere(ext, readFileSync(path));
    }
    const letters = read.text.replace(/\(image, not read[^)]*\)/g, '').replace(/^#+ (Slide|Sheet) \d+.*$/gm, '').replace(/\s+/g, '').length;
    if (letters < 20 && (read.images > 0 || /\(image, not read/.test(read.text))) return { status: 'image_only', kind: 'markdown', text: '', via };
    if (PRIVATE_KEY.test(read.text)) return { status: 'blocked', kind: 'markdown', text: '', via, reason: 'holds a private key' };
    return { status: 'ready', kind: 'markdown', text: read.text, via };
  } catch (e) {
    return { status: 'failed', kind: 'text', text: '', via: 'labib', reason: e instanceof Error ? e.message : String(e) };
  }
}

const firstLine = (s: string): string => s.split('\n').map((l) => l.trim()).find(Boolean)?.slice(0, 200) ?? '';
