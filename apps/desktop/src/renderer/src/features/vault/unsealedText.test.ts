import { describe, expect, it } from 'vitest';
import { TRANSLATIONS, addTranslations, setLocale } from '@appubot/chat-core';
import { installTranslations } from '@labib/ui/i18n'; // LABIB: Labib's strings, for the Arabic below
import { unsealedVaultText } from './unsealedText';

describe('a cloud computer whose Vault isn’t encrypted', () => {
  it('is told to update only while an update is there to take', () => {
    expect(unsealedVaultText('Your Labib computer', false, 'carry')).toBe('Your Labib computer doesn’t encrypt its Vault yet, so nothing is sent to it. Update it first (Settings › Account › Manage › Update), then come back.');
    expect(unsealedVaultText('Your Labib computer', false, 'page')).toContain('Update it (Settings › Account › Manage › Update)');
  });

  it('on the newest version, or with the version not known, never says to update', () => {
    for (const upToDate of [true, undefined]) {
      for (const place of ['carry', 'page'] as const) {
        const text = unsealedVaultText('Acme Cloud Computer', upToDate, place);
        expect(text).not.toMatch(/Update it/);
        expect(text).toContain('isn’t out for this computer yet');
        expect(text.startsWith('Acme Cloud Computer doesn’t encrypt its Vault yet')).toBe(true);
      }
    }
    expect(unsealedVaultText('Your Labib computer', true, 'carry')).toContain('nothing is sent to it');
    expect(unsealedVaultText('Your Labib computer', true, 'page')).toContain('kept as typed');
  });
});

// LABIB: العربية 6: said in Arabic, the computer and the path in the interface's words
describe('a cloud computer whose Vault isn’t encrypted, in Arabic', () => {
  it('says the same thing in Arabic', async () => {
    installTranslations();
    addTranslations(TRANSLATIONS);
    setLocale('ar');
    await new Promise((r) => setTimeout(r, 50));
    const text = unsealedVaultText('كمبيوتر لبيب الخاص بك', false, 'carry', 'ar');
    expect(text).toBe('الخزنة على كمبيوتر لبيب الخاص بك غير مشفّرة بعد، لذلك لا يُنقل إليها شيء. حدّثه أولا (الإعدادات › الحساب › إدارة › تحديث)، ثم عُد.');
    expect(unsealedVaultText('x', true, 'page', 'ar')).not.toMatch(/[A-Za-z]{2,}/);
    setLocale('en');
  });
});
