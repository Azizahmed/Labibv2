import { describe, expect, it } from 'vitest';
import { SECRET_MARK, hasSecret, hideSecrets, secretIn, secretInSteps } from '../src/secrets';
import { keepLessons } from '../src/reflect';

describe('secrets are never learned', () => {
  it('finds passwords, codes, keys, card and account numbers, in English and Arabic', () => {
    for (const t of [
      'My password is Hunter2!',
      'pwd: correct-horse',
      'The verification code is 482913',
      'my PIN is 4821',
      'Card 4111 1111 1111 1111 exp 12/27',
      'IBAN SA03 8000 0000 6080 1016 7519',
      'Account number 0123456789012',
      'Use the key sk-ant-api03-abcdefghijklmnopqrstuvwxyz012345',
      'token=ghp_abcdefghijklmnopqrstuvwxyz0123456789',
      'كلمة السر هي Riyadh2025',
      'الرمز ٤٨٢١٩٣',
      'رمز التحقق 552211',
      'رقم البطاقة ٤١١١١١١١١١١١١١١١',
    ]) expect(secretIn(t), t).toBeDefined();
  });

  it('finds the Vault\'s own values wherever they are', () => {
    expect(secretIn('the wifi is called BlueFalcon77', ['BlueFalcon77'])).toBe('a value saved in the Vault');
    expect(hasSecret('the wifi is called BlueFalcon77')).toBe(false);
  });

  it('leaves ordinary facts alone', () => {
    for (const t of [
      'Prefers replies in Saudi Arabic',
      'Works at the finance department, reports go out on Thursdays',
      'Uses a password manager (1Password)',
      'The code review happens on Sundays',
      'The key is to keep summaries under five lines',
      'Meeting on 2026-11-29 at 10:00',
      'يفضّل الردود القصيرة باللهجة السعودية',
      'أسبوعه يبدأ يوم الأحد',
    ]) expect(secretIn(t), t).toBeUndefined();
  });

  it('hides them in the transcript the reflection reads, and keeps the rest', () => {
    const out = hideSecrets('User: here you go\nUser: my password is Hunter2!\nBot: thanks, the card 4111 1111 1111 1111 is saved\nVault: BlueFalcon77', ['BlueFalcon77']);
    expect(out).not.toContain('Hunter2');
    expect(out).not.toContain('4111');
    expect(out).not.toContain('BlueFalcon77');
    expect(out).toContain('User: here you go');
    expect(out).toContain(SECRET_MARK);
  });

  it('reads a skill\'s steps more narrowly: dates, long numbers and words about codes are fine, keys and cards are not', () => {
    for (const t of ['Reports since 2026-01-01 2026-02-01 for account 1234567890', 'Type the code from the SMS, 6 digits', 'Ask the user for the password']) expect(secretInSteps(t), t).toBeUndefined();
    for (const t of ['Use sk-test-0000000000000000000000000000', 'Pay with 4111 1111 1111 1111', '-----BEGIN PRIVATE KEY-----']) expect(secretInSteps(t), t).toBeDefined();
    expect(secretInSteps('Wifi is BlueFalcon77', ['BlueFalcon77'])).toBe('a value saved in the Vault');
  });

  it('drops a lesson that holds one, whole', () => {
    const kept = keepLessons([
      { kind: 'memory', text: 'Their bank login password is Hunter2!' },
      { kind: 'memory', text: 'Prefers the summary first' },
      { kind: 'memory', text: 'Wifi is BlueFalcon77' },
      { kind: 'skill', name: 'pay-rent', description: 'Pays the rent', steps: ['Open the bank', 'Enter card 4111 1111 1111 1111'] },
    ], { memory: '', known: ['BlueFalcon77'] });
    expect(kept).toEqual([{ kind: 'memory', text: 'Prefers the summary first' }]);
  });
});
