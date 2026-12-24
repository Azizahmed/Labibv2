/**
 * What a person reads never names AppuBot, the project Labib started from, except in View credits (the owner,
 * 2026-12-09, when the launch-gift screen that named it and linked to its Product Hunt page was removed). Its name and
 * its links stay in the credits only: chat-core `origin.ts` / `origin.json` / `credits.json`, and the `credits.*`
 * words in @labib/ui.
 *
 * Scope: the source the apps are built from (desktop main and renderer, the shared packages, Labib's packages, the
 * phone, the cloud computer's headless core): every string literal, template text and JSX text, and the string values
 * of JSON data beside them. Tests, dev-only mocks and comments are not read. Internal names stay as they are and are
 * not words: `@appubot/*`, `APPUBOT_*`, `appubot:` channels, `appubot.` storage keys, `appubot-` file names. A string is
 * words (and fails) when it has a space in it, is a link, or spells the name as a name ("AppuBot", "Appu Bot").
 */
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const ROOT = fileURLToPath(new URL('../../../../', import.meta.url));
const parser = createRequire(join(ROOT, 'package.json'))('@babel/parser') as typeof import('@babel/parser');

const TREES = ['apps/desktop/src', 'apps/headless/src', 'packages/*/src', 'labib/packages/*/src', 'labib/mobile/src', 'labib/mobile/app'];
/** the credits: the one place the name and its links are shown */
const CREDITS = new Set(['packages/chat-core/src/origin.ts', 'packages/chat-core/src/origin.json', 'packages/chat-core/src/credits.json']);
/**
 * Internal names inside text that runs but is not read as words, each by its file: what the code is, and why it keeps
 * the name (changing it would break a running computer, a paired phone or files already written).
 */
const INTERNAL: [file: string, text: RegExp, why: string][] = [
  ['apps/desktop/src/main/core/services/foreground.ts', /AppuBotForeground/, 'the Windows foreground probe’s PowerShell class'],
  ['apps/desktop/src/main/electron/power.ts', /^AppuBotPowerRecovery$|APPUBOT_PMSET/, 'the Windows Run value and the macOS sudoers alias already installed on computers'],
  ['apps/desktop/src/main/core/pageDocument.ts', /appubotPage/, 'the page bridge’s postMessage tag'],
  ['apps/desktop/src/main/core/services/dashboard.ts', /<body data-appubot-keep>/, 'the attribute the page bridge (pageDocument.ts) looks for in a dashboard card'],
  ['apps/desktop/src/main/core/services/deviceLogin.ts', /APPUBOT_LOGIN_URLS/, 'an environment variable in the sign-in shim script'],
  ['apps/desktop/src/main/core/services/bots.ts', /MCP server "appubot"/, 'the bots’ tool server id (their tools are named mcp__appubot__*)'],
  ['apps/desktop/src/main/core/services/cloudExport.ts', /^appubot-data\/ /, 'the export archive’s folder name, which transfers and imports read'],
  ['packages/mcp-bridge/src/outside.ts', /^APPUBOT_MCP_ACCESS is not set: /, 'the environment variable the MCP config sets, named in a developer’s log line'],
  ['packages/client/src/connect.ts', /AppuBotFormBoundary/, 'a multipart form boundary'],
  ['packages/protocol/src/connect.ts', /^appubot-connect-v3 /, 'the Connect handshake’s key-derivation labels, fixed by paired phones'],
  ['labib/packages/ui/src/words/settings.ts', /^credits\.used\.AppuBot$|^The project Labib started from\.|^المشروع الذي بدأ منه لبيب\./, 'View credits'],
];

const NAME = /appu ?bot/i;
/** words or a link, not an internal name */
const shown = (s: string): boolean => NAME.test(s) && (/\s/.test(s.trim()) || /^(https?:\/\/|www\.)/i.test(s.trim()) || /Appu ?Bot/.test(s));

function sources(): string[] {
  // tracked and new files alike (a file not committed yet is read too)
  const out = execFileSync('git', ['ls-files', '--cached', '--others', '--exclude-standard', '--', ...TREES.map((t) => `${t}/**`)], { cwd: ROOT, encoding: 'utf8' });
  return [...new Set(out.split('\n'))].filter((f) => f && existsSync(join(ROOT, f))
    && /\.(ts|tsx|mts|mjs|json)$/.test(f)
    && !/\.test\.|\/test\/|__tests__|\/dev\/|\.d\.ts$|(^|\/)package\.json$|tsconfig/.test(f)
    && !CREDITS.has(f));
}

type Node = { type: string; [k: string]: unknown; loc?: { start: { line: number } } };

/** every string a file's code holds, with its line (import paths and object keys left out) */
function codeStrings(src: string): { line: number; text: string }[] {
  const ast = parser.parse(src, { sourceType: 'module', plugins: ['typescript', 'jsx'], errorRecovery: true }) as unknown as { program: Node };
  const hits: { line: number; text: string }[] = [];
  const walk = (n: unknown, parent: Node | null, key: string): void => {
    if (!n || typeof n !== 'object') return;
    if (Array.isArray(n)) { n.forEach((x) => walk(x, parent, key)); return; }
    const node = n as Node;
    if (typeof node.type !== 'string') return;
    if (node.type === 'ImportDeclaration' || node.type === 'ExportAllDeclaration') return;
    if (key === 'source' && parent && /Export|Import/.test(parent.type)) return;
    let text: string | null = null;
    if (node.type === 'StringLiteral') text = node.value as string;
    else if (node.type === 'TemplateElement') text = (node.value as { cooked: string | null }).cooked ?? '';
    else if (node.type === 'JSXText') text = node.value as string;
    const isKey = parent?.type === 'ObjectProperty' && key === 'key';
    if (text !== null && !isKey) hits.push({ line: node.loc?.start.line ?? 0, text });
    for (const [k, v] of Object.entries(node)) {
      if (k === 'loc' || k === 'start' || k === 'end' || k === 'extra' || k.endsWith('Comments')) continue;
      walk(v, node, k);
    }
  };
  walk(ast.program, null, 'program');
  return hits;
}

/** every string value in a JSON file (its keys left out) */
function jsonStrings(src: string): { line: number; text: string }[] {
  const hits: { line: number; text: string }[] = [];
  const walk = (v: unknown): void => {
    if (typeof v === 'string') hits.push({ line: 0, text: v });
    else if (Array.isArray(v)) v.forEach(walk);
    else if (v && typeof v === 'object') Object.values(v).forEach(walk);
  };
  try { walk(JSON.parse(src)); } catch { /* not data */ }
  return hits;
}

describe('the name AppuBot', () => {
  it('appears in no string or link a person reads, outside View credits', () => {
    const files = sources();
    expect(files.length).toBeGreaterThan(500);
    const found: string[] = [];
    for (const f of files) {
      const src = readFileSync(join(ROOT, f), 'utf8');
      // only a file that says the name somewhere other than a package import or an APPUBOT_* name is parsed
      if (!NAME.test(src.replace(/@appubot\/|\bAPPUBOT_\w*/g, ''))) continue;
      let strings: { line: number; text: string }[];
      // a file the parser can't read fails here by name: none goes unread
      try { strings = f.endsWith('.json') ? jsonStrings(src) : codeStrings(src); } catch (e) { throw new Error(`${f}: ${(e as Error).message}`); }
      for (const { line, text } of strings) {
        if (!shown(text) || INTERNAL.some(([file, re]) => file === f && re.test(text.trim()))) continue;
        found.push(`${f}:${line}  ${text.replace(/\s+/g, ' ').trim().slice(0, 120)}`);
      }
    }
    expect(found).toEqual([]);
  }, 30_000);

  it('is caught in words and links, and left alone in internal names', () => {
    for (const s of ['Labib is not AppuBot', 'https://www.producthunt.com/products/appubot', '@AppuBot_ launched today', 'AppuBot']) expect(shown(s), s).toBe(true);
    for (const s of ['@appubot/protocol', 'APPUBOT_DATA_DIR', 'appubot:language', 'appubot.launchGiftStep', 'appubot-notify', 'Labib']) expect(shown(s), s).toBe(false);
  });
});
