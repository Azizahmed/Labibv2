/**
 * LABIB (#81): a Vault item whose saved secret the key on this computer can't open shows as locked, as a locked chat
 * channel does: a line asking for it again, in English and Arabic; and the core's refusal of Show reads in Arabic too,
 * never the key's error.
 */
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { TRANSLATIONS, addTranslations, setLocale } from '@appubot/chat-core';
import type { VaultItem } from '@appubot/protocol';
import { CORE_ERRORS } from '@labib/outward';
import { installTranslations } from '@labib/ui/i18n';
import { errorWords } from '@labib/ui/serverWords';
import { ItemRow } from './Vault';

const item: VaultItem = { id: 'vlt_key', kind: 'apiKey', name: 'Test key', envName: 'TEST_API_KEY', secrets: ['key'], createdAt: 1, updatedAt: 1 };
const row = (i: VaultItem) => renderToStaticMarkup(createElement(ItemRow, { item: i, onOpen: () => undefined, onRemove: () => undefined }));
const LOCKED_EN = 'Can’t be opened on this computer. Open it and enter the secret again.';
const LOCKED_AR = 'تعذّر فتحه على هذا الكمبيوتر. افتح العنصر وأدخل قيمته السرية من جديد.';

beforeAll(() => { installTranslations(); addTranslations(TRANSLATIONS); });
afterAll(() => setLocale('en', false));

describe('a locked Vault item', () => {
  it('says so under its name, and an item that opens does not', () => {
    setLocale('en', false);
    expect(row({ ...item, locked: true })).toContain(LOCKED_EN);
    expect(row({ ...item, hint: 'TKEY' })).not.toContain(LOCKED_EN);
    expect(row({ ...item, hint: 'TKEY' })).toContain('…TKEY');
  });

  it('says so in Arabic in an Arabic window', async () => {
    setLocale('ar', false);
    // Labib's Arabic joins chat-core's table once the window is Arabic (as it does in the app)
    await new Promise((r) => setTimeout(r, 50));
    const html = row({ ...item, locked: true });
    expect(html).toContain(LOCKED_AR);
    expect(html).not.toContain(LOCKED_EN);
  });

  it('is refused Show in words a person reads, in Arabic too, never the key’s error', () => {
    const en = CORE_ERRORS.vaultLocked!.en;
    expect(errorWords('secret_locked', en, 'en')).toBe(en);
    expect(errorWords('secret_locked', en, 'ar')).toBe('تعذّر فتح القيمة السرية لهذا العنصر على هذا الكمبيوتر. أدخلها من جديد ثم احفظ.');
    expect(en).not.toMatch(/ENOENT|secrets\.key|\//);
  });
});
