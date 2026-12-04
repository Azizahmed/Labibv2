// LABIB: whole file (العربية 6): Settings and the Vault say nothing in English inline any more, every title they show
// has its Arabic, and what chat-core hands them in English (a voice model's line, an import's notes, a password
// file's refusal) reads in Arabic in an Arabic window and exactly as it came in an English one.
import { readFileSync, readdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { TRANSLATIONS, addTranslations, setLocale } from '@appubot/chat-core';
import { VOICE_MODELS } from '@appubot/protocol';
import { installTranslations } from '@labib/ui/i18n';
import {
  importNoteWords, importSummaryWords, passwordErrorWords, st, stn, titleWords, voiceFactsWords, voiceOptionWords, voiceSpeaksWords,
} from './settingsWords';

const ROOT = join(__dirname, '../../../../../../..');
const parser = createRequire(join(ROOT, 'package.json'))('@babel/parser') as typeof import('@babel/parser');

/** the props and fields a screen shows */
const PROPS = new Set(['title', 'label', 'placeholder', 'aria-label', 'description', 'hint', 'alt', 'detail', 'text', 'body', 'note', 'heading', 'subtitle', 'caption', 'confirmLabel', 'errorTitle', 'success', 'emptyText', 'tooltip', 'lede', 'help', 'cta']);
const WORD = /[A-Za-z]{2,}/;
type Node = { type: string; [k: string]: unknown; loc?: { start: { line: number } } };

/** The English a file still writes inline: JSX text, literal children and the visible props' and fields' literals. */
function englishLeft(src: string): { line: number; text: string }[] {
  const ast = parser.parse(src, { sourceType: 'module', plugins: ['typescript', 'jsx'], errorRecovery: true }) as unknown as Node;
  const hits: { line: number; text: string }[] = [];
  const add = (n: Node, s: string) => {
    const v = s.replace(/\s+/g, ' ').trim();
    if (v && WORD.test(v)) hits.push({ line: n.loc?.start.line ?? 0, text: v });
  };
  const strOf = (n: Node | undefined | null) => {
    if (!n) return;
    if (n.type === 'StringLiteral') add(n, n.value as string);
    else if (n.type === 'TemplateLiteral') add(n, (n.quasis as Node[]).map((q) => (q.value as { cooked: string }).cooked).join('{}'));
    else if (n.type === 'ConditionalExpression') { strOf(n.consequent as Node); strOf(n.alternate as Node); }
    else if (n.type === 'LogicalExpression') { strOf(n.left as Node); strOf(n.right as Node); }
    else if (n.type === 'JSXExpressionContainer') strOf(n.expression as Node);
  };
  const walk = (n: unknown): void => {
    if (!n || typeof n !== 'object') return;
    if (Array.isArray(n)) { n.forEach(walk); return; }
    const node = n as Node;
    if (typeof node.type !== 'string') { Object.values(node).forEach(walk); return; }
    if (node.type === 'JSXText') add(node, node.value as string);
    else if (node.type === 'JSXExpressionContainer' && ['StringLiteral', 'TemplateLiteral', 'ConditionalExpression', 'LogicalExpression'].includes((node.expression as Node).type)) strOf(node.expression as Node);
    else if (node.type === 'JSXAttribute') {
      if (PROPS.has((node.name as Node).name as string)) strOf(node.value as Node);
      if (node.value && (node.value as Node).type === 'JSXExpressionContainer') walk((node.value as Node).expression);
      return;
    } else if (node.type === 'ObjectProperty') {
      const key = (node.key as Node).name ?? (node.key as Node).value;
      if (typeof key === 'string' && PROPS.has(key)) strOf(node.value as Node);
    }
    for (const [k, v] of Object.entries(node)) if (k !== 'loc' && k !== 'start' && k !== 'end') walk(v);
  };
  walk(ast);
  return hits;
}

/** what stays as it is in any language: names of things, commands, examples of what to type */
const KEEP = new Set([
  'Connect', 'Labib Connect', 'tailscale up', 'Tailscale', 'labib.azoz.cloud', 'Enter', '123456789:AA...', '@BotFather', '/pair', 'Telegram',
  'Synara', 'OpenCode', 'GitHub', 'OpenAI', 'github.com', 'MM/YY', 'CVC', 'OPENAI_API_KEY', 'sk-…', 'Open ASR Leaderboard',
]);

const HERE = __dirname;
const VAULT = join(HERE, '../vault');
/** the screens this change made bilingual */
const FILES = [
  'CreditsDialog.tsx', 'PairDialog.tsx', 'PairingView.tsx', 'PhoneApps.tsx', 'TailscaleGuide.tsx', 'TailscaleSettingRow.tsx',
  ...['About', 'Apps', 'Channels', 'ComputerUse', 'Connectors', 'Devices', 'Import', 'Providers', 'Vault', 'Voice'].map((s) => `sections/${s}.tsx`),
].map((f) => join(HERE, f)).concat(readdirSync(VAULT).filter((f) => f.endsWith('.tsx')).map((f) => join(VAULT, f)));

describe('Settings and the Vault in Arabic', () => {
  beforeAll(async () => {
    installTranslations();
    addTranslations(TRANSLATIONS);
    setLocale('ar');
    // Labib's Arabic is merged in a moment after the language changes (@labib/ui i18n's mergeArabic)
    for (let i = 0; i < 100 && st('title.control') === 'Control'; i++) await new Promise((r) => setTimeout(r, 10));
  });
  afterAll(() => setLocale('en'));

  it('write no English inline: what is left is a name, a command, an example, or a title said by titleWords', () => {
    const left: string[] = [];
    for (const file of FILES) {
      for (const { line, text } of englishLeft(readFileSync(file, 'utf8'))) {
        if (KEEP.has(text)) continue;
        // a title SettingsGroup / SettingRow show through titleWords, its Arabic there
        if (/[؀-ۿ]/.test(titleWords(text))) continue;
        left.push(`${file.slice(HERE.length - 'settings'.length)}:${line}  ${text}`);
      }
    }
    expect(left).toEqual([]);
  });

  it('give every title a section shows its Arabic', () => {
    for (const title of ['Control', 'Status', 'Connected apps', 'Paired devices', 'Custom models', 'Services', 'Speech', 'Website', 'On X', 'Telegram group', 'Credits', 'Where are your bots now?', 'Ask it for your setup', 'Bring its answer here', 'Same Wi-Fi without Tailscale']) {
      expect(titleWords(title), title).toMatch(/[؀-ۿ]/);
    }
  });

  it('count in Arabic’s plurals, the digits Latin', () => {
    expect(stn('imp.import', 1)).toBe('استورد وكيلًا واحدًا');
    expect(stn('imp.import', 2)).toBe('استورد وكيلين');
    expect(stn('imp.import', 3)).toBe('استورد 3 وكلاء');
    expect(stn('imp.import', 11)).toBe('استورد 11 وكيلًا');
    expect(stn('imp.import', 100)).toBe('استورد 100 وكيل');
    expect(stn('apps.count', 1234)).toBe('1,234 تطبيقًا');
    expect(importSummaryWords({ memory: ['a', 'b'], routines: [], skills: [{} as never] })).toBe('ذكريان · مهارة واحدة');
  });

  it('say chat-core’s English about voice models, imports and password files in Arabic', () => {
    expect(voiceSpeaksWords('14 languages')).toBe(stn('voice.langs', 14));
    expect(voiceSpeaksWords('14 languages')).not.toMatch(/languages/);
    for (const m of VOICE_MODELS) {
      expect(voiceFactsWords(m), m.id).not.toMatch(/\b(languages|voices?|wrong|Under)\b/);
      expect(st(`voice.about.${m.id}`), m.id).toMatch(/[؀-ۿ]/);
    }
    expect(voiceOptionWords({ name: 'Female 1' })).toBe(st('voice.who.Female', { n: '1' }));
    expect(importNoteWords('Bot 2 has no name, so it was left out.')).toBe('الوكيل 2 بلا اسم، فتُرك.');
    expect(importNoteWords('Something new from chat-core.')).toBe('Something new from chat-core.');
    expect(passwordErrorWords('This file has 6,000 rows, more than Labib brings in at once (5,000).')).toMatch(/6,000/);
    expect(passwordErrorWords('This file has 6,000 rows, more than Labib brings in at once (5,000).')).toMatch(/[؀-ۿ]/);
  });

  it('and in an English window, leave all of it exactly as it was', () => {
    setLocale('en');
    try {
      expect(stn('imp.import', 1)).toBe('Import 1 bot');
      expect(stn('imp.import', 3)).toBe('Import 3 bots');
      expect(voiceSpeaksWords('14 languages')).toBe('14 languages');
      expect(importNoteWords('Bot 2 has no name, so it was left out.')).toBe('Bot 2 has no name, so it was left out.');
      expect(titleWords('Speech')).toBe('Speech');
      expect(importSummaryWords({ memory: ['a'], routines: [{} as never, {} as never], skills: [] })).toBe('1 memory · 2 routines');
    } finally {
      setLocale('ar');
    }
  });
});
