// LABIB: whole file: the microphone's errors (`openMic`) in the interface's language. They show under dictation's
// Arabic title and on the call screen, so in Arabic they are Arabic; English stays word for word.
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { TRANSLATIONS, addTranslations, setLocale } from '@appubot/chat-core';
import { installTranslations } from '@labib/ui/i18n';

let access: 'granted' | 'denied' = 'granted';
vi.mock('../../lib/native', () => ({ native: () => ({ requestMicrophone: async () => access }) }));
vi.mock('./pcmTap.worklet.ts?worker&url', () => ({ default: '' }));

const { openMic } = await import('./audio');

/** the browser's refusal, by its DOMException name */
function browserSays(name: string | null): void {
  vi.stubGlobal('navigator', { mediaDevices: { getUserMedia: () => Promise.reject(name ? new DOMException('no', name) : 'odd') } });
}
/** the language, once its strings are in (as featuresArabic.test.ts waits) */
const speak = async (lang: 'ar' | 'en'): Promise<void> => { setLocale(lang); await new Promise((r) => setTimeout(r, 50)); };
const said = (): Promise<string> => openMic().then(() => 'opened', (e: Error) => e.message);

beforeAll(() => { installTranslations(); addTranslations(TRANSLATIONS); });
afterEach(() => { access = 'granted'; vi.unstubAllGlobals(); });
afterAll(() => { setLocale('en'); });

describe('the microphone’s errors', () => {
  it('are Arabic in an Arabic window', async () => {
    await speak('ar');
    browserSays('NotReadableError');
    expect(await said()).toBe('الميكروفون مستخدم في تطبيق آخر.');
    browserSays('NotFoundError');
    expect(await said()).toBe('لا يوجد ميكروفون. وصّل ميكروفونا ثم أعد المحاولة.');
    browserSays(null);
    expect(await said()).toBe('تعذّر فتح الميكروفون.');
    browserSays('NotAllowedError');
    expect(await said()).toMatch(/^الميكروفون غير مسموح\. .*ثم أعد المحاولة\.$/);
    access = 'denied';
    expect(await said()).toMatch(/^الميكروفون غير مسموح\. /);
  });

  it('stay as they were in English', async () => {
    await speak('en');
    browserSays('NotReadableError');
    expect(await said()).toBe('The microphone is in use by another app.');
    browserSays('OverconstrainedError');
    expect(await said()).toBe('No microphone found. Connect one and try again.');
    browserSays(null);
    expect(await said()).toBe('Couldn’t open the microphone.');
    browserSays('SecurityError');
    expect(await said()).toMatch(/^Allow .* then try again\.$/);
  });
});
