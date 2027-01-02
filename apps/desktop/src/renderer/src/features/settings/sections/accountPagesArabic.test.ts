/**
 * LABIB: Settings › Account, Billing and Team in Arabic. These pages said every line in English ("SAR / month 499",
 * "of 5 used 4", "Renews by itself"), and the numbers, SAR and seat counts were reordered by the Arabic around them.
 * Rendered over the mock accounts, the words left must be Arabic or a name (the team's, a plan's, an email), prices
 * read `199 ر.س` with Latin digits, and every price or count sits apart (FSI … PDI) so right to left can't reorder it.
 */
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { TRANSLATIONS, addTranslations, setLocale } from '@appubot/chat-core';
import { installTranslations } from '@labib/ui/i18n';
import { kashida } from '@labib/ui/kashida';
import type { MockCloudState } from '../../../dev/mockCloud';

// server rendering reads a zustand store's initial state, so the pages read this one instead (as accountPages.test.ts)
const cloudState: { view: unknown; supported: boolean; loading: boolean; busy: Record<string, true> } = { view: null, supported: true, loading: false, busy: {} };
vi.mock('../../cloud/cloudAccount', async (orig) => {
  const real = await orig<typeof import('../../cloud/cloudAccount')>();
  const useCloud = Object.assign(<T,>(sel: (s: typeof cloudState) => T): T => sel(cloudState), {
    getState: () => cloudState, setState: (p: Partial<typeof cloudState>) => Object.assign(cloudState, p), subscribe: () => () => {},
  });
  return { ...real, useCloud };
});
vi.mock('../../cloud/cloudOnly', async (orig) => {
  const real = await orig<typeof import('../../cloud/cloudOnly')>();
  return { ...real, useCloudOnly: () => real.cloudOnlyOf(false, cloudState.view as never, cloudState.supported) };
});

const STATES: MockCloudState[] = ['no-plan', 'running', 'asleep', 'on-hold', 'past-due', 'ending', 'scheduled', 'export-only', 'team-admin', 'team-member', 'team-invite', 'personal-team'];
/** the page's words: no tags, no stylesheet, no isolates */
const words = (html: string) => html.replace(/<style>[\s\S]*?<\/style>/g, ' ').replace(/<[^>]+>/g, ' ').replace(/[⁨⁩]/g, '');
/**
 * Latin words allowed on an Arabic page: names (the mock team, plans, AI makers, Labib's apps), units and the
 * mock person's email. Anything else Latin is English left untranslated.
 */
// plan names are Arabic too (احترافي, فريق… as Labib's site says them), so they aren't here
const NAMES = new Set([
  'Acme', 'Claude', 'ChatGPT', 'Codex', 'Telegram', 'Labib', 'WhatsApp', 'Microsoft', 'Teams', 'Slack', 'Discord',
  'vCPU', 'RAM', 'GB', 'Mac', 'Linux', 'Windows', 'Stripe', 'Visa', 'Mastercard', 'Gemini', 'Grok', 'Opus', 'Sonnet',
]);
const english = (text: string): string[] =>
  [...text.replace(/[\w.+-]+@[\w.-]+/g, ' ').replace(/https?:\S+/g, ' ').matchAll(/[A-Za-z][A-Za-z’']{2,}/g)].map((m) => m[0]).filter((w) => !NAMES.has(w));

describe('account pages in Arabic', async () => {
  beforeAll(async () => {
    (globalThis as { window?: unknown }).window ??= { addEventListener() {}, removeEventListener() {} };
    installTranslations();
    addTranslations(TRANSLATIONS);
    setLocale('ar');
    await new Promise((r) => setTimeout(r, 50)); // Labib's Arabic joins the table as the locale changes
  });
  afterAll(() => setLocale('en'));
  const { mockCloudView } = await import('../../../dev/mockCloud');
  const { AccountSection } = await import('./Account');
  const { BillingSection } = await import('./Billing');
  const { TeamSection } = await import('./Team');
  const render = (state: MockCloudState, page: () => unknown, view = mockCloudView(state)): string => {
    Object.assign(cloudState, { view, supported: true, busy: {} });
    return renderToStaticMarkup(createElement(page as never));
  };

  for (const state of STATES) {
    it(`${state}: Account, Billing and Team say no English`, () => {
      for (const page of [AccountSection, BillingSection, TeamSection]) {
        expect(english(words(render(state, page))).join(" "), `${state} ${page.name}`).toBe("");
      }
    });
  }

  it('Account: a signed-in person finds how to delete their account, in both languages; nobody else does', () => {
    const ar = words(render('running', AccountSection));
    expect(ar).toContain(kashida('حذف الحساب'));
    expect(ar).toContain('يُطلب الحذف من صفحة الحساب، ويُنفّذ بعد 14 يوما. يمكن التراجع خلالها.');
    expect(ar).toContain('فتح الصفحة');
    expect(words(render('signed-out', AccountSection))).not.toContain('حذف الحساب');
    setLocale('en');
    const en = words(render('running', AccountSection));
    setLocale('ar');
    expect(en).toContain('Delete your account');
    expect(en).toContain('The account is deleted 14 days later, and you can undo it until then.');
    expect(en).not.toMatch(/support/i);
  });

  it('Billing: a team’s price, its seats and its parts read in order, each number set apart', () => {
    const html = render('team-admin', BillingSection);
    // a price: Latin digits, then ر.س, held together (no-break space) and isolated
    expect(html).toContain('⁨199 ر.س⁩');
    expect(html).toMatch(/⁨\d+ ر\.س⁩ شهريا/);
    // "SAR 199 + 4 extra seats × SAR 75"
    expect(words(html)).toMatch(/199 ر\.س \+ (?:\d+ مقاعد إضافية|مقعد إضافي واحد|مقعدان إضافيان) × 75 ر\.س/);
    // "of 5 used 4" → "4 من 5 مشغولة"
    expect(words(html)).toMatch(/\d+ من \d+ مشغولة/);
    expect(html).not.toMatch(/SAR|\/ month|extra seats?|Renews by itself|See plans|Manage billing|Start another team|See Work plans/);
  });

  it('Billing: a team’s ended plan says no English, kept or gone', () => {
    const v = mockCloudView('team-admin');
    for (const computer of [{ state: 'export-only', exportUntil: Date.now() + 20 * 86_400_000 }, { state: 'deleted' }]) {
      const view = { ...v, teams: v.teams!.map((t) => ({ ...t, team: { ...t.team, status: 'ended', startAgain: true }, computer: { ...t.computer, ...computer } })) } as typeof v;
      const html = words(render('team-admin', BillingSection, view));
      expect(html).toContain('تفعيل الباقة من جديد');
      expect(english(html).join(' ')).toBe('');
    }
  });

  it('plans read as Labib’s site names them: احترافي, فريق, and the plan cards’ names', () => {
    const own = words(render('personal-team', BillingSection));
    expect(own).toContain('احترافي');
    expect(own).toContain('فريق');
    expect(own).not.toMatch(/\b(Pro|Team)\b/);
    const cards = words(render('no-plan', BillingSection, { ...mockCloudView('no-plan'), teams: [] }));
    for (const n of ['أفراد', 'أعمال', 'أساسي', 'احترافي', 'متقدم', 'قصوى', 'مجاني', 'كل ما في «متقدم»، ومعه', 'حتى وكيلين في الوقت نفسه', 'حتى 11 وكيلا في الوقت نفسه']) expect(cards).toContain(n);
    for (const gone of ['vCPU', 'ذاكرة', 'بلا حد']) expect(cards).not.toContain(gone);
    expect(words(render('team-admin', TeamSection))).toContain('فريق');
  });

  it('Billing: a failed payment and no plan say their fix in Arabic', () => {
    expect(words(render('past-due', BillingSection))).toContain('تعذّر الدفع');
    const none = words(render('no-plan', BillingSection, { ...mockCloudView('no-plan'), teams: [] }));
    expect(none).not.toMatch(/Start a team|Your plans/);
  });

  it('Team: the card, the people and the danger zone in Arabic', () => {
    const html = words(render('team-admin', TeamSection));
    for (const w of ['دعوة أشخاص', 'تغيير المقاعد', kashida('منطقة الخطر'), 'إلغاء باقة الفريق', 'بانتظار القبول', 'الجميع']) expect(html).toContain(w);
  });
});
