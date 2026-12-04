/**
 * LABIB: the notice when a cloud computer can't be opened, in the window's language. Opening a team's computer that
 * couldn't be paired showed "Couldn't open your team's Labib computer · This computer couldn't connect to your team's
 * Labib computer." in English beside the Arabic notice of the same failure (release check 2026-12-04, ar-74).
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { TRANSLATIONS, addTranslations, setLocale } from '@appubot/chat-core';
import { installTranslations } from '@labib/ui/i18n';

(globalThis as { document?: unknown }).document ??= { visibilityState: 'visible', hasFocus: () => true, addEventListener() {}, removeEventListener() {}, documentElement: { style: {}, dataset: {}, setAttribute() {}, classList: { toggle() {}, add() {}, remove() {} } } };

const toast = vi.fn();
let paired: boolean | 'full' = false;
vi.mock('../../lib/native', () => ({ native: () => ({ version: 'test' }) }));
vi.mock('../../lib/macName', () => ({ macName: () => 'Test Mac' }));
vi.mock('../../lib/platform', async (orig) => ({ ...(await orig<typeof import('../../lib/platform')>()), MACHINE: 'computer' }));
vi.mock('../../lib/store', async (orig) => ({ ...(await orig<typeof import('../../lib/store')>()), pushToast: (t: unknown) => toast(t) }));
vi.mock('../../lib/gateway', async (orig) => ({
  ...(await orig<typeof import('../../lib/gateway')>()),
  localGateway: () => ({ state: 'connected', call: async () => null, close() {}, connect() {} }),
}));
vi.mock('./cloudAccount', async (orig) => {
  const real = await orig<typeof import('./cloudAccount')>();
  return { ...real, cloudConnection: async () => null, loadCloud: async () => real.useCloud.getState().view, pairCloud: async () => paired };
});
vi.mock('./cloudView', async (orig) => ({ ...(await orig<typeof import('./cloudView')>()), canWork: () => true, cloudPhase: () => 'running' }));

const { switchComputer, useCloudLink } = await import('./cloudClient');

/** the language, once its strings have loaded (Arabic's load in their own time) */
const speak = async (lang: 'ar' | 'en') => { setLocale(lang); await new Promise((r) => setTimeout(r, 50)); };

beforeAll(() => { installTranslations(); addTranslations(TRANSLATIONS); });
afterAll(() => setLocale('en'));
beforeEach(() => { toast.mockClear(); paired = false; useCloudLink.setState({ switching: false }); });

describe('a cloud computer that can’t be opened', () => {
  it('says so in Arabic, the team’s and one’s own', async () => {
    await speak('ar');
    await switchComputer('cloud', 'team_acme');
    expect(toast).toHaveBeenCalledWith({ title: 'تعذّر فتح كمبيوتر لبيب لفريقك', body: 'تعذّر ربط هذا الجهاز بكمبيوتر لبيب لفريقك.', level: 'error' });
    toast.mockClear();
    await switchComputer('cloud');
    expect(toast).toHaveBeenCalledWith({ title: 'تعذّر فتح كمبيوتر لبيب', body: 'تعذّر ربط هذا الجهاز بكمبيوتر لبيب.', level: 'error' });
  });

  it('says so in English', async () => {
    await speak('en');
    await switchComputer('cloud', 'team_acme');
    expect(toast).toHaveBeenCalledWith({ title: 'Couldn’t open your team’s Labib computer', body: 'Couldn’t connect this computer to your team’s Labib computer.', level: 'error' });
  });

  it('says nothing more when a full computer already asked for a device to be removed', async () => {
    await speak('ar');
    paired = 'full';
    await switchComputer('cloud', 'team_acme');
    expect(toast).not.toHaveBeenCalled();
  });
});
