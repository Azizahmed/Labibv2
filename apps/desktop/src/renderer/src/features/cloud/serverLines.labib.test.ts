/**
 * LABIB: what the backend says itself reads in Arabic where the window shows it: a cloud computer's progress line
 * while setup makes it ("Starting Labib…"), its failure line, and an error notice's body (`errorMessage`) by the
 * refusal's code. English keeps the backend's exact words.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { GatewayError } from '@appubot/client';
import { TRANSLATIONS, addTranslations, setLocale } from '@appubot/chat-core';
import type { CloudAccountView } from '@appubot/protocol';
import { installTranslations } from '@labib/ui/i18n';
import { errorMessage } from '../../lib/gateway';
import { phaseWords } from './cloudView';

const view = (computer: Record<string, unknown>) => ({ signedIn: true, computer } as unknown as CloudAccountView);

beforeAll(async () => { installTranslations(); addTranslations(TRANSLATIONS); setLocale('ar'); await new Promise((r) => setTimeout(r, 50)); });
afterAll(() => setLocale('en'));

describe('the backend’s lines in the window', () => {
  it('say a cloud computer’s progress and failure in Arabic', () => {
    expect(phaseWords('provisioning', view({ progress: 'Starting Labib' })).line).toBe('يجري تشغيل لبيب عليه…');
    expect(phaseWords('provisioning', view({ progress: 'Creating your computer' })).line).toBe('يجري إنشاء كمبيوترك…');
    expect(phaseWords('failed', view({ message: 'Setting up didn’t finish. We’re on it; write to support if it takes more than a day.' })).line)
      .toBe('لم يكتمل الإعداد. نحن نتابع الأمر، وراسل الدعم إن تأخر أكثر من يوم.');
    // a plan's size that didn't happen: said on the awake or sleeping computer, with the support address
    const resize = 'Your computer couldn’t change to your new plan’s size, so it keeps the size it had. Write to support@labib.bot and we’ll sort it out.';
    for (const p of ['running', 'asleep'] as const) {
      expect(phaseWords(p, view({ state: p, message: resize, computer: {} }))).toMatchObject({ tone: 'warning', line: 'تعذّر تغيير كمبيوترك إلى حجم باقتك الجديدة، فبقي على حجمه السابق. راسلنا على support@labib.bot وسنحلّ الأمر.' });
    }
    expect(phaseWords('failed', view({ message: 'Your computer couldn’t be set up at your plan’s size. Write to support@labib.bot and we’ll sort it out.' })).line)
      .toBe('تعذّر إعداد كمبيوترك بحجم باقتك. راسلنا على support@labib.bot وسنحلّ الأمر.');
    // a line the backend adds later: the phase's own Arabic, not English
    expect(phaseWords('provisioning', view({ progress: 'Copying your files' })).line).not.toMatch(/[A-Za-z]/);
  });

  it('say an error notice’s body in Arabic by its code, and keep a particular message', () => {
    expect(errorMessage(new GatewayError('on_hold', 'Your payment is on hold; update your card from Manage billing.'))).toBe('دفعتك معلّقة، فحدّث بطاقتك من إدارة الفوترة.');
    expect(errorMessage(new GatewayError('cloud_unreachable', 'fetch failed'))).toMatch(/^تعذّر الوصول/);
    expect(errorMessage(new GatewayError('invalid_params', 'name is required'))).toBe('name is required');
    expect(errorMessage(new Error('Cancelled.'))).toBe('Cancelled.');
  });

  it('keep the backend’s English in English', () => {
    setLocale('en');
    expect(phaseWords('provisioning', view({ progress: 'Starting Labib' })).line).toBe('Starting Labib…');
    expect(phaseWords('running', view({ state: 'running', message: 'Your computer couldn’t change to your new plan’s size, so it keeps the size it had. Write to support@labib.bot and we’ll sort it out.', computer: {} })))
      .toMatchObject({ tone: 'warning', line: expect.stringContaining('support@labib.bot') });
    expect(phaseWords('running', view({ state: 'running', computer: { resizing: true } })).tone).toBe('success');
    expect(errorMessage(new GatewayError('on_hold', 'Your payment is on hold.'))).toBe('Your payment is on hold.');
    setLocale('ar');
  });
});
