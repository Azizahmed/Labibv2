// LABIB (2026-12-09, the owner): Settings › Import (استيراد) asks for labib-import.json with "format": "labib-import",
// in English and Arabic; a file saved with the earlier appubot-import.json name or format value still comes in.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { IMPORT_FILE_NAME, TRANSLATIONS, addTranslations, importPrompt, parseImport, setLocale } from '@appubot/chat-core';
import { installTranslations } from '@labib/ui/i18n';
import { keep, st } from './settingsWords';

const PAGE = readFileSync(join(__dirname, 'sections/Import.tsx'), 'utf8');
const say = () => st('imp.promptDesc', { who: keep('Grok Bot'), file: keep(IMPORT_FILE_NAME) });

describe('Settings › Import asks for labib-import.json', () => {
  beforeAll(() => { installTranslations(); addTranslations(TRANSLATIONS); });
  afterAll(() => setLocale('en'));

  it('names the file and the format in the prompt and on the page, in English and Arabic', async () => {
    // the page gives the prompt and the file's name from chat-core
    expect(PAGE).toMatch(/st\('imp\.promptDesc', \{ who: keep\(who\), file: keep\(IMPORT_FILE_NAME\) \}\)/);
    expect(PAGE).toMatch(/importPrompt\(sourceId\)/);
    const prompt = importPrompt('grokbot');
    expect(prompt).toContain('"format": "labib-import"');
    expect(prompt).toContain('a file named labib-import.json');
    expect(prompt).not.toMatch(/appubot/i);

    setLocale('en');
    expect(say()).toMatch(/a file named \S*labib-import\.json/);
    setLocale('ar');
    for (let i = 0; i < 100 && !/[؀-ۿ]/.test(say()); i++) await new Promise((r) => setTimeout(r, 10));
    expect(say()).toMatch(/بملف اسمه \S*labib-import\.json/);
    expect(say()).not.toMatch(/appubot/i);
  });

  it('still takes a file saved under the old name or with the old format value', () => {
    // the chooser goes by the ending, so appubot-import.json and labib-import.json are both offered
    expect(PAGE).toMatch(/type="file" accept="\.json,[^"]*"/);
    const doc = (format: string) => JSON.stringify({ format, version: 1, from: 'Grok Bot', bots: [{ name: 'Ada', memory: ['Likes tea.'] }] });
    for (const format of ['labib-import', 'appubot-import']) expect(parseImport(doc(format)).bots[0]).toMatchObject({ name: 'Ada', memory: ['Likes tea.'] });
  });
});
