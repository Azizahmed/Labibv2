#!/usr/bin/env node
/**
 * Labib's rebrand of AppuBot (docs/PLAN.md, phase 1; section 8.5, rule 4).
 *
 * AppuBot's TRADEMARKS.md: a build that isn't theirs needs its own name, icon, app ID and link scheme. This script
 * changes **what a person sees** and nothing else:
 *  - in code (.ts .tsx .mts .mjs .js): only string literals, template text and JSX text, never comments or
 *    identifiers. Internal names (`@appubot/*` packages, `APPUBOT_*` variables, file names, the `appu` slug) stay, so
 *    a merge from upstream meets as few conflicts as possible;
 *  - in Swift: only string literals;
 *  - a few config files (electron-builder.yml, package.json, Info.plist, index.html) by their own exact rules;
 *  - JSON data files (credits, directories): only string values, never keys (a package.json keeps its own rules);
 *  - pictures: AppuBot's icons and art are replaced by Labib's (labib/packages/brand/assets).
 *
 * It is pure and repeatable: `rebrandFile(path, upstreamBytes)` gives the same bytes every time, and
 * upstream-guard.mjs accepts any file that equals the rebrand of its upstream version without registering it.
 *
 * Usage: node labib/scripts/rebrand.mjs [--check]
 *   applies the rebrand to the working tree (from each file's upstream version), or with --check only lists the
 *   files that differ from what the rebrand would make.
 */
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
export const ROOT = join(here, '..', '..');
const require = createRequire(join(ROOT, 'package.json'));
const babelParser = require('@babel/parser');

const BRAND = 'labib/packages/brand/assets';
const SITE = 'labib.azoz.cloud';
// the backend and the relay live on Labib's own domain, on CranL (labib/packages/brand SITE.api, SITE.relay)
const API_HOST = 'run.labib.bot';
const RELAY_HOST = 'relay.labib.bot';
// support is email to Labib's own address (labib/packages/brand SITE.support); the brand's test holds these equal
const SUPPORT = 'support@labib.bot';

/** Text rules, in order, for any text a person can see. */
// a word, also right after an escape in source text (`\nAppu` is "newline, Appu")
const word = (w) => new RegExp(`(?<=^|[^A-Za-z0-9_]|\\\\[ntrbfv0])${w}(?![A-Za-z0-9_])`, 'g');
// a host name: not the start of a longer word (`appubot.computer_click` is a tool name, not a domain)
const host = (h) => new RegExp(`${h.replace(/\./g, '\\.')}(?![A-Za-z0-9_-])`, 'g');

/** Text rules, in order, for any text a person can see. */
const TEXT_RULES = [
  ['sarthak@appubot.com', SUPPORT],
  ['https://account.appubot.com', `https://${API_HOST}`],
  [host('account.appubot.com'), API_HOST],
  [host('connect.appubot.com'), RELAY_HOST],
  ['github.com/sarthakguptadev/AppuBot/releases', 'github.com/Azizahmed/labib-releases/releases'],
  ['github.com/sarthakguptadev/appubot/releases', 'github.com/Azizahmed/labib-releases/releases'],
  ['github.com/sarthakguptadev/AppuBot', 'github.com/Azizahmed/Labibv2'],
  // the version policy (which versions still work) is read from the releases repo: Labib's, never AppuBot's
  ['raw.githubusercontent.com/sarthakguptadev/appubot/', 'raw.githubusercontent.com/Azizahmed/labib-releases/'],
  [host('appubot.com'), SITE],
  ['ai.appubot.', 'sa.labib.'],
  ['appubot://', 'labib://'],
  ['appubot:\\/\\/', 'labib:\\/\\/'], // the same, inside a regular expression
  [word('AppuBot'), 'Labib'],
  // the first bot is "Appu": a name that sounds like AppuBot (TRADEMARKS.md) becomes Labib's own
  [word('Appu'), 'Labib'],
  // "an AppuBot computer" reads "a Labib computer" (the article follows the new name's sound)
  [word('an Labib'), 'a Labib'],
  [word('An Labib'), 'A Labib'],
];

export function rebrandText(s) {
  for (const [from, to] of TEXT_RULES) s = typeof from === 'string' ? s.split(from).join(to) : s.replace(from, to);
  return s;
}

/** Per-file exact rules for literals that aren't text but must follow the name (the link scheme). */
const LITERAL_RULES = {
  'apps/desktop/src/main/electron/deeplinks.ts': [
    ["'appubot'", "'labib'"],
    ["'appubot:'", "'labib:'"],
  ],
  // the Apps sign-in's return address: Labib's own scheme (the phone apps' exp:// stays)
  'apps/desktop/src/main/core/services/composio.ts': [
    ['/^(appubot|exps?):\\/\\/[^\\s]+$/i', '/^(labib|exps?):\\/\\/[^\\s]+$/i'],
  ],
};

/** Per-file substring rules inside literals (paths written in lower case, as Windows compares them). */
const FILE_TEXT_RULES = {
  'apps/desktop/src/main/core/services/providerUpdates.test.ts': [['\\\\appubot\\\\', '\\\\labib\\\\']],
  'apps/desktop/src/main/core/services/usage.test.ts': [['/appubot/', '/labib/']],
};

/** Code files: rewrite string literals, template pieces and JSX text only. */
function rebrandCode(path, src) {
  const plugins = ['decorators-legacy'];
  if (path.endsWith('.ts') || path.endsWith('.tsx') || path.endsWith('.mts')) plugins.push('typescript');
  if (path.endsWith('.tsx') || path.endsWith('.jsx')) plugins.push('jsx');
  const ast = babelParser.parse(src, { sourceType: 'unambiguous', errorRecovery: true, plugins });
  const edits = [];
  const literal = (start, end) => {
    const text = src.slice(start, end);
    let next = rebrandText(text);
    for (const [from, to] of FILE_TEXT_RULES[path] ?? []) next = next.split(from).join(to);
    for (const [from, to] of LITERAL_RULES[path] ?? []) if (next === from) next = to;
    if (next !== text) edits.push([start, end, next]);
  };
  const visit = (node) => {
    if (!node || typeof node !== 'object') return;
    switch (node.type) {
      case 'StringLiteral':
      case 'DirectiveLiteral':
      case 'RegExpLiteral':
      case 'JSXText':
        if (typeof node.start === 'number' && typeof node.end === 'number') literal(node.start, node.end);
        return;
      case 'TemplateLiteral':
        for (const q of node.quasis ?? []) {
          if (typeof q.start === 'number' && typeof q.end === 'number') literal(q.start, q.end);
        }
        for (const expr of node.expressions ?? []) visit(expr);
        return;
      default:
        for (const [k, v] of Object.entries(node)) {
          if (k === 'loc' || k === 'start' || k === 'end' || k === 'tokens' || k === 'comments' || k === 'extra') continue;
          if (Array.isArray(v)) {
            for (const item of v) if (item && typeof item.type === 'string') visit(item);
          } else if (v && typeof v.type === 'string') {
            visit(v);
          }
        }
    }
  };
  visit(ast.program);
  if (!edits.length) return src;
  let out = '';
  let at = 0;
  for (const [s, e, t] of edits.sort((a, b) => a[0] - b[0])) {
    out += src.slice(at, s) + t;
    at = e;
  }
  return out + src.slice(at);
}

/** Swift: string literals only (comments and identifiers stay). */
function rebrandSwift(src) {
  return src
    .split('\n')
    .map((line) => {
      const comment = line.indexOf('//');
      const code = comment >= 0 ? line.slice(0, comment) : line;
      const rest = comment >= 0 ? line.slice(comment) : '';
      return code.replace(/"(?:[^"\\]|\\.)*"/g, (lit) => rebrandText(lit)) + rest;
    })
    .join('\n');
}

/** electron-builder.yml: values on non-comment lines, plus the exact keys that name files and the scheme. */
function rebrandBuilder(src) {
  const exact = {
    'appId: ai.appubot.desktop': 'appId: sa.labib.desktop',
    '  owner: sarthakguptadev': '  owner: Azizahmed',
    '  repo: appubot': '  repo: labib-releases',
    '  executableName: appubot': '  executableName: labib',
    '  mimeTypes: [x-scheme-handler/appubot]': '  mimeTypes: [x-scheme-handler/labib]',
    '  packageName: appubot': '  packageName: labib',
    '  artifactName: appubot_${arch}.${ext}': '  artifactName: labib_${arch}.${ext}',
    '  maintainer: Sarthak Gupta <sarthakguptadev@users.noreply.github.com>': `  maintainer: Labib <${SUPPORT}>`,
    "  synopsis: Your computer's AI agents, reachable from Telegram.": "  synopsis: Labib, a team of AI agents on your computer, reachable from Telegram.",
    // an earlier run's line: a colon followed by a space inside a plain YAML value broke the file
    "  synopsis: Labib: a team of AI agents on your computer, reachable from Telegram.": "  synopsis: Labib, a team of AI agents on your computer, reachable from Telegram.",
    // AppuBot's icon compiled for macOS 26 (Assets.car, named Icon) would win over Labib's icns: left out (the file and
    // its Icon Composer bundle are gone; Labib's own would need Xcode 26 on a Mac)
    '    - from: resources/compiled-icon/Assets.car': null,
    '      to: Assets.car': null,
    '    CFBundleIconName: Icon': null,
  };
  return src
    .split('\n')
    .filter((line) => exact[line] !== null)
    .map((line) => {
      if (line in exact) return exact[line];
      if (/^\s*#/.test(line)) return line;
      if (/^\s*(-\s*)?(from|to):/.test(line)) return line; // internal file names (the helper, the notices cache)
      return rebrandText(line);
    })
    .join('\n');
}

function rebrandPackageJson(src) {
  const exact = {
    '  "description": "AppuBot desktop — your laptop\'s AI agent (ACP agents + computer use), controlled from your phone over Tailscale.",':
      '  "description": "Labib desktop: a team of AI agents on your computer.",',
    '  "desktopName": "appubot.desktop",': '  "desktopName": "labib.desktop",',
    '  "author": "AppuBot",': '  "author": "Labib",',
    '  "homepage": "https://appubot.com",': `  "homepage": "https://${SITE}",`,
  };
  return src
    .split('\n')
    .map((line) => exact[line] ?? line)
    .join('\n');
}

/** JSON data: string values only (a key is followed by a colon), so names and ids that are keys stay. */
function rebrandJson(src) {
  // every string in order (so a key's closing quote never starts a match); a key keeps its text
  return src.replace(/"(?:[^"\\]|\\.)*"(\s*:)?/g, (lit, key) => (key ? lit : rebrandText(lit)));
}

function rebrandPlist(src) {
  return src
    .split('\n')
    .map((line) => (/^\s*<!--/.test(line) || /^\s*\w.*-->/.test(line) ? line : rebrandText(line)))
    .join('\n');
}

/** Pictures replaced whole by Labib's (paths under BRAND). */
export const PICTURES = {
  'apps/desktop/resources/icon.png': 'icons/icon-1024.png',
  'apps/desktop/resources/dock-icon.png': 'icons/icon-macos-1024.png',
  'apps/desktop/resources/icon.svg': 'icons/icon.svg',
  'apps/desktop/resources/compiled-icon/Icon.icns': 'icons/icon.icns',
  'apps/desktop/resources/installerHeader.bmp': 'icons/installerHeader.bmp',
  'apps/desktop/resources/installerSidebar.bmp': 'icons/installerSidebar.bmp',
  'apps/desktop/resources/background.tiff': 'icons/background.tiff',
  'apps/desktop/src/renderer/src/assets/cloud-promo.webp': 'icons/cloud-promo.webp',
  // the app icon's looks (Settings › Appearance; main/electron/appIcon.ts), the new logo recoloured (2026-12-15)
  'apps/desktop/resources/app-icons/default.ico': 'icons/icon.ico',
  ...Object.fromEntries(['dark', 'amber', 'midnight'].flatMap((look) => [
    [`apps/desktop/resources/app-icons/${look}.png`, `icons/app-icons/${look}.png`],
    [`apps/desktop/resources/app-icons/${look}-mac.png`, `icons/app-icons/${look}-mac.png`],
    [`apps/desktop/resources/app-icons/${look}.ico`, `icons/app-icons/${look}.ico`],
  ])),
  ...Object.fromEntries(['default', 'dark', 'amber', 'midnight'].map((look) => [
    `apps/desktop/src/renderer/src/assets/app-icons/${look}.png`, `icons/app-icons/${look}-256.png`,
  ])),
};

const CODE = /\.(ts|tsx|mts|mjs|js)$/;
const SCOPE = /^(apps|packages|native|scripts)\//;

/** What the rebrand makes of one file (bytes in, bytes out); null when it never touches that path. */
export function rebrandFile(path, bytes) {
  if (path in PICTURES) {
    const p = join(ROOT, BRAND, PICTURES[path]);
    return existsSync(p) ? readFileSync(p) : bytes;
  }
  if (!SCOPE.test(path) || path.includes('/node_modules/')) return null;
  const src = bytes.toString('utf8');
  let out;
  if (path === 'apps/desktop/electron-builder.yml') out = rebrandBuilder(src);
  else if (path === 'apps/desktop/package.json') out = rebrandPackageJson(src);
  else if (path.endsWith('Info.plist')) out = rebrandPlist(src);
  else if (path === 'apps/desktop/src/renderer/index.html') out = src.replace('<title>AppuBot</title>', '<title>Labib</title>');
  else if (path.endsWith('.swift')) out = rebrandSwift(src);
  else if (path.endsWith('.json') && !path.endsWith('package.json')) out = rebrandJson(src);
  else if (CODE.test(path)) out = rebrandCode(path, src);
  else return null;
  return Buffer.from(out, 'utf8');
}

function git(...a) {
  return execFileSync('git', a, { cwd: ROOT, maxBuffer: 256 * 1024 * 1024, stdio: ['ignore', 'pipe', 'pipe'] });
}

/** Paths registered in docs/UPSTREAM.md (Labib's hand-made changes to AppuBot's files). */
export function registeredPaths() {
  const p = join(ROOT, 'docs', 'UPSTREAM.md');
  const out = new Set();
  if (!existsSync(p)) return out;
  for (const m of readFileSync(p, 'utf8').matchAll(/^\|\s*`([^`]+)`\s*\|/gm)) out.add(m[1]);
  return out;
}

export function upstreamBytes(path, base = 'refs/heads/upstream') {
  try {
    return git('show', `${base}:${path}`);
  } catch {
    return null;
  }
}

function main() {
  const check = process.argv.includes('--check');
  const paths = git('ls-tree', '-r', '--name-only', '-z', 'refs/heads/upstream').toString().split('\0').filter(Boolean);
  let changed = 0;
  const off = [];
  const byHand = registeredPaths();
  for (const path of paths) {
    const before = upstreamBytes(path);
    if (!before) continue;
    const after = rebrandFile(path, before);
    if (!after) continue;
    const cur = existsSync(join(ROOT, path)) ? readFileSync(join(ROOT, path)) : null;
    if (after.equals(before)) {
      // the rules no longer touch this file: an earlier run's output goes back to upstream's (unless Labib's by hand)
      if (!check && cur && !cur.equals(before) && !byHand.has(path)) writeFileSync(join(ROOT, path), before);
      continue;
    }
    changed++;
    if (check) {
      if (byHand.has(path)) {
        const mixed = cur && rebrandFile(path, cur);
        if (mixed && !mixed.equals(cur)) off.push(path);
      } else if (!cur || !cur.equals(after)) off.push(path);
    } else if (!cur || !cur.equals(after)) {
      // a file Labib also changed by hand (registered in UPSTREAM.md): the rules (idempotent) go over its current text
      if (byHand.has(path)) {
        const mixed = cur && rebrandFile(path, cur);
        if (mixed && !mixed.equals(cur)) {
          writeFileSync(join(ROOT, path), mixed);
          off.push(path);
        }
        continue;
      }
      writeFileSync(join(ROOT, path), after);
    }
  }
  if (check) {
    console.log(`rebrand --check: ${changed} files rebranded, ${off.length} differ`);
    for (const p of off) console.log(`  ${p}`);
    process.exit(off.length ? 1 : 0);
  }
  console.log(`rebrand: ${changed} files rebranded`);
  for (const p of off) console.log(`  rebranded over Labib's own changes (registered in UPSTREAM.md): ${p}`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) main();
