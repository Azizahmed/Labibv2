import { describe, expect, it } from 'vitest';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Part } from '@appubot/protocol';
import type { CoreCtx } from '../../../../apps/desktop/src/main/core/context';
import { importNote, importNotesLine } from '../src';
import { importPendingBots, writePending } from '../src/copy';

/** the importer's notes, as botBundle.ts writes them */
const NOTES = [
  'It used Codex there, which this computer doesn’t have: it runs on OpenCode here. Change it in its settings.',
  'Install Claude Code here (Settings › Agents): the bot runs on it.',
  'Sign in to Claude Code here (Settings › Agents): logins stay with each computer.',
  'It worked in a folder of its own choosing there; here it works in its own folder. Pick another in its settings if you like.',
  'The routine “Morning brief” couldn’t be set up here: bad schedule',
  'Its routines are here but off: turn them on when this computer should run them.',
  'On Telegram it answered as @ada_bot there. To move that too, disconnect it there and connect it here (Settings › Channels).',
  'It used Gmail, Notion and Slack there. Apps connect per computer and person: connect them here (Apps) for it to keep using them.',
  'The Vault’s logins and the agents’ keys stayed where they were: they never travel.',
];
const plain = (s: string) => s.replace(/[⁨⁩]/g, '');

describe('the notes a copied bot brings', () => {
  it('keep the importer’s words in English, and are each said in Arabic', () => {
    for (const n of NOTES) expect(importNote('en', n)).toBe(n);
    const ar = NOTES.map((n) => plain(importNote('ar', n)));
    for (const [i, line] of ar.entries()) expect(line, NOTES[i]).toMatch(/[؀-ۿ]/);
    expect(ar[0]).toBe('كان يعمل على Codex هناك، وهو غير موجود على هذا الكمبيوتر، فصار يعمل هنا على OpenCode. غيّره من إعداداته.');
    expect(ar[2]).toBe('سجّل الدخول إلى Claude Code هنا (الإعدادات › منصات الذكاء الاصطناعي)، فتسجيلات الدخول تبقى على كل كمبيوتر.');
    expect(ar[4]).toBe('تعذّر ضبط الروتين «Morning brief» هنا: bad schedule');
    expect(ar[6]).toContain('@ada_bot');
    expect(ar[7]).toContain('Gmail، Notion وSlack');
    // a note this file doesn't know keeps its words
    expect(importNote('ar', 'Something new.')).toBe('Something new.');
  });

  it('make one line: what arrived, then each thing to do, one to a line', () => {
    expect(importNotesLine('en', 'Ada (copy)', NOTES.slice(1, 3))).toBe(`Ada (copy) was copied here from another workspace. A few things to set up here by hand:\n• ${NOTES[1]}\n• ${NOTES[2]}`);
    expect(plain(importNotesLine('ar', 'Ada', NOTES.slice(5, 6)))).toBe('نُسخ Ada إلى هنا من مساحة عمل أخرى. أمور قليلة تحتاج إلى ضبطها هنا يدويا:\n• روتيناته هنا لكنها متوقفة: شغّلها حين تريد أن يشغّلها هذا الكمبيوتر.');
  });
});

describe('unpacking a bot copied here', () => {
  /** a core with the importer stubbed: what it would say of each bundle, and the lines its chats got */
  function fakeCtx(dataDir: string, lang: string, notesFor: (n: number) => string[]) {
    const lines: { threadId: string; part: Part }[] = [];
    let n = 0;
    const ctx = {
      paths: { dataDir },
      deps: { systemLanguage: () => lang },
      log: { info: () => undefined, warn: () => undefined },
      s: {
        files: { upload: () => ({ id: `f${n}` }) },
        botBundle: { import: async () => { n += 1; return { bot: { id: `b${n}`, name: n === 1 ? 'Ada (copy)' : 'Bob' }, notes: notesFor(n) }; } },
        threads: { chatFor: (botId: string) => ({ id: `t_${botId}` }) },
        chat: { appendPart: (threadId: string, part: Part) => { lines.push({ threadId, part }); return { messageId: 'm', partIndex: 0 }; } },
      },
    } as unknown as CoreCtx;
    return { ctx, lines };
  }

  it('puts what to set up by hand in the bot’s chat, in the computer’s language; a bot with nothing to do gets no line', async () => {
    const root = mkdtempSync(join(tmpdir(), 'labib-import-notes-'));
    try {
      const bundle = join(root, 'b.zip');
      writeFileSync(bundle, 'zip');
      writePending(root, bundle, { v: 1, name: 'Ada', from: 'personal', at: 1 });
      writePending(root, bundle, { v: 1, name: 'Bob', from: 'personal', at: 2 });
      const { ctx, lines } = fakeCtx(root, 'ar-SA', (n) => (n === 1 ? [NOTES[2]!, NOTES[5]!] : []));
      const out = await importPendingBots(ctx);
      expect(out.map((r) => [r.name, r.notes.length])).toEqual([['Ada (copy)', 2], ['Bob', 0]]);
      expect(lines).toHaveLength(1);
      expect(lines[0]!.threadId).toBe('t_b1');
      expect(lines[0]!.part).toMatchObject({ type: 'system', level: 'warning' });
      const text = plain((lines[0]!.part as { text: string }).text);
      expect(text.split('\n')).toEqual([
        'نُسخ Ada (copy) إلى هنا من مساحة عمل أخرى. أمور قليلة تحتاج إلى ضبطها هنا يدويا:',
        '• سجّل الدخول إلى Claude Code هنا (الإعدادات › منصات الذكاء الاصطناعي)، فتسجيلات الدخول تبقى على كل كمبيوتر.',
        '• روتيناته هنا لكنها متوقفة: شغّلها حين تريد أن يشغّلها هذا الكمبيوتر.',
      ]);
    } finally { rmSync(root, { recursive: true, force: true }); }
  });

  it('in English on an English computer', async () => {
    const root = mkdtempSync(join(tmpdir(), 'labib-import-notes-'));
    try {
      const bundle = join(root, 'b.zip');
      writeFileSync(bundle, 'zip');
      writePending(root, bundle, { v: 1, name: 'Ada', from: 'personal', at: 1 });
      const { ctx, lines } = fakeCtx(root, 'en-US', () => [NOTES[1]!]);
      await importPendingBots(ctx);
      expect((lines[0]!.part as { text: string }).text).toBe(`Ada (copy) was copied here from another workspace. A few things to set up here by hand:\n• ${NOTES[1]}`);
    } finally { rmSync(root, { recursive: true, force: true }); }
  });
});
