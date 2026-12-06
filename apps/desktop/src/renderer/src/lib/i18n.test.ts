/**
 * LABIB (#82): a component drawn with `useT`/`useLocale` draws again when its language's strings come, not only when
 * the language changes. Labib's Arabic joins chat-core's table a moment after the switch to Arabic; Settings' section
 * list, drawn in between, stayed English ("General settings & info") until Settings was opened again.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { TRANSLATIONS, addTranslations, setLocale, t } from '@appubot/chat-core';
import { installTranslations } from '@labib/ui/i18n';
import { SETTINGS_GROUPS, settingsGroupLabel } from '@labib/ui/settingsGroups';
import { localeStore } from './i18n';

const EN = ['General settings & info', 'Account & administration', 'Agent capabilities', 'Integrations & data'];
const AR = ['الإعدادات العامة والمعلومات', 'الحساب والإدارة', 'قدرات الوكلاء', 'التكامل والبيانات'];
const groups = () => SETTINGS_GROUPS.map((g) => settingsGroupLabel(g.id));

/** what a subscribed component is told, and whether React would draw it again (its snapshot moved) */
function component() {
  let seen = localeStore.getSnapshot();
  let draws = 0;
  const off = localeStore.subscribe(() => {
    const now = localeStore.getSnapshot();
    if (!Object.is(now, seen)) { seen = now; draws++; }
  });
  return { draws: () => draws, off };
}

beforeAll(() => { installTranslations(); });
afterAll(() => setLocale('en', false));

describe('the Settings section list follows a language change at once', () => {
  it('draws again in Arabic when Labib’s Arabic comes after the switch, and back in English', async () => {
    setLocale('en', false);
    const c = component();
    expect(groups()).toEqual(EN);
    // the switch: chat-core's Arabic is here, the language changes, Labib's Arabic joins a moment later
    addTranslations({ ar: TRANSLATIONS.ar });
    setLocale('ar', false);
    const afterSwitch = c.draws();
    expect(afterSwitch).toBeGreaterThan(0);
    await new Promise((r) => setTimeout(r, 50));
    expect(t('labib.settings.group.general')).toBe(AR[0]);
    // the strings came with the language unchanged: the list draws again, now in Arabic
    expect(c.draws()).toBeGreaterThan(afterSwitch);
    expect(groups()).toEqual(AR);
    // and back
    const beforeBack = c.draws();
    setLocale('en', false);
    expect(c.draws()).toBeGreaterThan(beforeBack);
    expect(groups()).toEqual(EN);
    c.off();
  });
});
