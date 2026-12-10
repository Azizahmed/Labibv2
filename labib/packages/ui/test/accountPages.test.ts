/**
 * Settings › Account and management's numbers, prices and limits (@labib/ui/accountPages): English exactly as AppuBot's
 * helpers say it, Arabic with Latin digits, SAR as `199 ر.س` and every number or name set apart (FSI … PDI) so a
 * right-to-left line can't reorder "SAR 199 + 4" or "4 of 5".
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { TRANSLATIONS, addTranslations, setLocale } from '@appubot/chat-core';
import {
  backupLabelWords, computerWords, dateWords, displayWords, freeCardWords, limitsSourcesWords, moneyWords, perWords, planRows, planSizeWords, planWords, repairAskWords,
  repairOptionWords, resetWords, updateLineWords, windowLabelWords,
} from '../src/accountPages';
import type { PlanRow } from '@appubot/chat-core';
import { AR, EN } from '../src/i18n';
import { STRINGS } from '../../../site/lib/strings';

const FSI = '\u2068', PDI = '\u2069', NBSP = '\u00a0';
/** a paid card's rows as chat-core `paywall.ts` writes them: only the storage (and a team's members and seat price) is read */
const CHAT_CORE_ROWS: PlanRow[] = [
  { icon: 'chip', text: '8 GB memory · 4 vCPU' }, { icon: 'storage', text: '20 GB storage' }, { icon: 'moonSleep', text: 'Sleeps when idle, wakes in seconds' },
  { icon: 'infinity', text: 'No hour limits' }, { icon: 'claude', text: 'Launch offer: higher Claude allowance' }, { icon: 'bolt', text: 'Unlimited bots, about 8 working at once' },
];
const price = { amount: 49_900, currency: 'SAR', display: 'SAR 499', interval: 'month' as const };

describe('account pages’ words', () => {
  beforeAll(() => { addTranslations(TRANSLATIONS); setLocale('en'); });
  afterAll(() => setLocale('en'));

  it('say English as AppuBot did, with SAR as the catalog writes it', () => {
    setLocale('en');
    expect(moneyWords(39_800, 'SAR')).toBe('SAR 398');
    expect(perWords(price)).toBe('SAR 499 / month');
    expect(displayWords('499 SAR')).toBe('499 SAR'); // English is never rewritten
    // what a plan gives is Labib's own wording: agents at the same time and storage, never the machine's CPU or memory
    expect(planRows('pro', CHAT_CORE_ROWS).map((r) => r.text)).toEqual(['Up to 5 agents at the same time', '5 hours of voice a month', 'Room for busy websites all day', '20 GB of storage']);
    expect(planSizeWords('pro', 20)).toBe('Up to 5 agents at the same time · 20 GB of storage');
    expect(computerWords({ team: 'Acme' })).toBe('Acme Cloud Computer');
    expect(windowLabelWords('Week · Opus')).toBe('Week · Opus');
    expect(freeCardWords().name).toBe('Free');
  });

  it('say Arabic with Latin digits, SAR after the number and every number set apart', async () => {
    setLocale('ar');
    await new Promise((r) => setTimeout(r, 50)); // Labib's Arabic joins the table as the locale changes
    expect(moneyWords(19_900, 'SAR')).toBe(`${FSI}199${NBSP}ر.س${PDI}`);
    expect(moneyWords(1_234_500, 'SAR')).toBe(`${FSI}12,345${NBSP}ر.س${PDI}`);
    expect(perWords(price)).toBe(`${FSI}499${NBSP}ر.س${PDI} شهريًا`);
    // the catalog's English display and chat-core's own sum both come back as SAR in Arabic
    expect(displayWords('SAR 89')).toBe(`${FSI}89${NBSP}ر.س${PDI}`);
    expect(displayWords('499 SAR')).toBe(`${FSI}499${NBSP}ر.س${PDI}`);
    expect(displayWords('$49')).toBe(`${FSI}$49${PDI}`);
    expect(planRows('pro', CHAT_CORE_ROWS).map((r) => r.text)).toEqual(['حتى 5 وكلاء في الوقت نفسه', '5 ساعات من المحادثة الصوتية شهريًا', 'يتّسع للعمل في المواقع المزدحمة طوال اليوم', `مساحة تخزين ${FSI}20 GB${PDI}`]);
    expect(planRows('business', [...CHAT_CORE_ROWS, { icon: 'users', text: 'Up to 15 members' }, { icon: 'tag', text: 'SAR 299 + SAR 75 per extra member' }]).map((r) => r.text))
      .toEqual(['حتى 15 عضوًا', 'حتى 11 وكيلًا في الوقت نفسه', '10 ساعات من المحادثة الصوتية شهريًا', `مساحة تخزين ${FSI}20 GB${PDI}`, `${FSI}299${NBSP}ر.س${PDI} + ${FSI}75${NBSP}ر.س${PDI} لكل عضو إضافي`]);
    expect(planSizeWords('starter', 12)).toBe(`حتى وكيلين في الوقت نفسه · مساحة تخزين ${FSI}12 GB${PDI}`);
    // a plan Labib doesn't name says its storage and nothing it would have to guess
    expect(planRows('enterprise', CHAT_CORE_ROWS).map((r) => r.text)).toEqual([`مساحة تخزين ${FSI}20 GB${PDI}`]);
    expect(computerWords({ team: 'Acme' })).toBe(`الكمبيوتر السحابي لفريق ${FSI}Acme${PDI}`);
    expect(windowLabelWords('Week · Opus')).toBe(`أسبوعي · ${FSI}Opus${PDI}`);
    expect(windowLabelWords('7-day')).toMatch(/7/);
    expect(dateWords(Date.UTC(2026, 11, 14, 12), Date.UTC(2026, 11, 4))).toBe('14 ديسمبر');
    const now = Date.UTC(2026, 11, 4, 12);
    expect(resetWords(now + 3 * 3_600_000 + 10 * 60_000, now)).toContain(`${FSI}3 س 10 د${PDI}`);
    expect(limitsSourcesWords([])).not.toMatch(/[A-Za-z]{4,}/);
    expect(freeCardWords().price).toBe(`${FSI}0${NBSP}ر.س${PDI}`);
    setLocale('en');
  });

  it('name the plans as Labib’s site does (its strings are the source), English as the catalog', async () => {
    const ids = ['free', 'starter', 'pro', 'max', 'ultra', 'team', 'business', 'scale'] as const;
    for (const id of ids) {
      const site = STRINGS[`plan.${id}` as keyof typeof STRINGS] as { en: string; ar: string };
      expect(AR[`labib.plan.${id}`], id).toBe(site.ar);
      expect(EN[`labib.plan.${id}`], id).toBe(site.en);
    }
    setLocale('en');
    expect(planWords('pro', 'Pro')).toBe('Pro');
    setLocale('ar');
    await new Promise((r) => setTimeout(r, 50));
    expect(planWords('pro', 'Pro')).toBe('احترافي');
    expect(planWords('team', 'Team')).toBe('فريق');
    expect(planWords('enterprise', 'Enterprise')).toBe('Enterprise'); // a plan the site doesn't name keeps the catalog's
    setLocale('en');
  });

  it('say Fix your computer in Arabic from the repair itself, and in English as chat-core does', async () => {
    setLocale('en');
    expect(repairOptionWords('reset').confirm).toBe('Reset');
    expect(repairAskWords('update', 13).line).toBe('Moves your Labib computer to the newest version. It’s on version 13 now. It takes a few minutes; your bots are paused meanwhile and you can keep using this app.');
    setLocale('ar');
    await new Promise((r) => setTimeout(r, 50));
    expect(repairOptionWords('recover').keeps).toHaveLength(3);
    expect(repairOptionWords('recover').keeps.join(' ')).not.toMatch(/[A-Za-z]{4,}/);
    expect(repairAskWords('reset', undefined).title).toBe('أتعيد ضبط كمبيوتر لبيب؟');
    expect(updateLineWords({ upToDate: false, latestVersion: 14 }, 13)).toBe(`الإصدار ${FSI}13${PDI} ← ${FSI}14${PDI}. جرّب هذا أولًا.`);
    const now = new Date(2026, 10, 5, 9, 0).getTime();
    expect(backupLabelWords({ kind: 'nightly', createdAt: new Date(2026, 10, 5, 2, 10).getTime() }, now).title).toMatch(/^الليلة الماضية، /);
    expect(backupLabelWords({ kind: 'manual', createdAt: new Date(2026, 10, 4, 12, 0).getTime() }, now)).toMatchObject({ title: expect.stringMatching(/^أمس، /), detail: 'محفوظة عند الطلب' });
    setLocale('en');
  });
});
