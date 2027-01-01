/**
 * LABIB: pressing a Marketplace agent, team or skill opens its brief (item 49, comment 6). The panel's words in English
 * and Arabic, its parts for each kind, its Hire / Add and its ✕, the side it opens from, the rows that open it, and
 * Escape closing the brief before the Marketplace.
 */
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { TRANSLATIONS, addTranslations, setLocale } from '@appubot/chat-core';
import { installTranslations } from '@labib/ui/i18n';

const { BriefPanel, briefEscapes } = await import('./MarketBrief');
const { MarketRow } = await import('./marketKit');
type Briefs = import('./MarketBrief').Briefs;
type BriefTarget = import('./MarketBrief').BriefTarget;

const briefs = (top: BriefTarget, canGoBack = false): Briefs => ({ top, canGoBack, show() {}, push() {}, back() {}, close() {} });
const panel = (top: BriefTarget, canGoBack = false) => renderToStaticMarkup(createElement(BriefPanel, { briefs: briefs(top, canGoBack) }));
/** the words a person reads: no tags */
const words = (html: string) => html.replace(/<[^>]+>/g, ' ').replace(/&#x27;/g, "'").replace(/\s+/g, ' ');

beforeAll(() => {
  (globalThis as { window?: unknown }).window ??= { addEventListener() {}, removeEventListener() {} };
  installTranslations();
  addTranslations(TRANSLATIONS);
});
afterAll(() => setLocale('en'));
const lang = async (l: 'en' | 'ar') => { setLocale(l); await new Promise((r) => setTimeout(r, 50)); };

describe('a team\'s brief', () => {
  it('says what it does, its agents, skills, apps and routines, with Hire and a close', async () => {
    await lang('en');
    const html = panel({ kind: 'team', id: 'operations-office' });
    const text = words(html);
    for (const part of ['What it does', 'The team’s agents', 'Skills it comes with', 'Apps it connects to', 'Routines']) expect(text).toContain(part);
    expect(text).toContain('Agent team · by Labib');
    expect(text).toContain('Add');
    expect(text).toMatch(/Gmail/);
    expect(text).toMatch(/Run by \S+/);
    expect(html).toContain('role="dialog"');
    expect(html).toMatch(/aria-label="About [^"]+"/);
    expect(html).toContain('lb-close');
    // the panel sits at the section's end: the right in English, the left in Arabic, by the same class
    expect(html).toMatch(/class="absolute inset-y-0 end-0 /);
    expect(html).not.toMatch(/\b(left|right)-0\b/);
  });

  it('reads in Arabic, with no English but the apps\' names', async () => {
    await lang('ar');
    const text = words(panel({ kind: 'team', id: 'operations-office' }));
    for (const part of ['ما يقدّمه', 'وكلاء الفريق', 'المهارات التي تأتي معه', 'التطبيقات التي يتصل بها', 'الروتينات', 'إضافة', 'مكتب العمليات']) expect(text).toContain(part);
    expect(text).toMatch(/يتولّاه \S+/);
    // the catalogue's own Arabic keeps terms such as CSV and SQL in Latin letters
    const latin = [...text.matchAll(/[A-Za-z][A-Za-z]{2,}/g)].map((m) => m[0]).filter((w) => !/^[A-Z]+$|^Google|^Gmail|^Calendar|^Docs|^Sheets|^Labib$/.test(w));
    expect(latin).toEqual([]);
  });
});

describe('a single agent\'s brief', () => {
  it('has Add, and no team section', async () => {
    await lang('en');
    const text = words(panel({ kind: 'agent', id: 'day-planner' }));
    expect(text).toContain('Agent · by Labib');
    expect(text).toContain('Add');
    expect(text).not.toContain('The team’s agents');
    expect(text).toMatch(/On workdays|Every/);
  });

  it('shows Back once another brief was opened from it', async () => {
    await lang('en');
    expect(words(panel({ kind: 'agent', id: 'day-planner' }))).not.toContain('Back');
    expect(words(panel({ kind: 'skill', id: 'day-ahead' }, true))).toContain('Back');
  });
});

describe('a skill\'s brief', () => {
  it('says what it does and which teams and agents use it, with Add', async () => {
    await lang('en');
    const text = words(panel({ kind: 'skill', id: 'decision-memo' }));
    expect(text).toContain('Skill · by Labib');
    expect(text).toContain('What it does');
    expect(text).toContain('Agents and teams that use it');
    expect(text).toContain('Add');
    await lang('ar');
    const ar = words(panel({ kind: 'skill', id: 'decision-memo' }));
    for (const part of ['مهارة', 'ما تقدّمه', 'الوكلاء والفرق التي تستخدمها', 'إضافة', 'مكتب العمليات']) expect(ar).toContain(part);
  });
});

describe('a Marketplace row', () => {
  it('is pressable when it has a brief, its action kept apart', async () => {
    await lang('en');
    const html = renderToStaticMarkup(createElement(MarketRow, {
      picture: null, title: 'Fahim', line: 'Researches', onOpen: () => {}, openLabel: 'About Fahim', action: createElement('button', { type: 'button' }, 'Add'),
    }));
    expect(html).toMatch(/<button[^>]*aria-haspopup="dialog"[^>]*aria-label="About Fahim"/);
    expect(html).toMatch(/<span class="relative inline-flex shrink-0"><button type="button">Add<\/button><\/span>/);
    const plain = renderToStaticMarkup(createElement(MarketRow, { picture: null, title: 'Mine', line: 'Made by you' }));
    expect(plain).not.toContain('aria-haspopup');
  });
});

describe('Escape', () => {
  // a stand-in for the DOM: which modal holds the focus, and what that modal contains
  const node = (modal: object | null) => ({ contains: () => false, closest: () => modal }) as never;
  const market = { contains: (x: unknown) => x === thePanel, closest: () => null };
  const thePanel = { contains: () => true, closest: () => market } as never;
  const over = { contains: () => false, closest: () => null };
  const esc = { key: 'Escape', defaultPrevented: false, isComposing: false };

  it('closes the brief when the focus is in it or in the Marketplace around it', () => {
    expect(briefEscapes(esc, thePanel, node(market))).toBe(true);
    expect(briefEscapes(esc, thePanel, node(null))).toBe(true);
  });

  it('leaves a dialog over the Marketplace, a key taken first, other keys and a closed brief alone', () => {
    expect(briefEscapes(esc, thePanel, node(over))).toBe(false);
    expect(briefEscapes({ ...esc, defaultPrevented: true }, thePanel, node(market))).toBe(false);
    expect(briefEscapes({ ...esc, key: 'Enter' }, thePanel, node(market))).toBe(false);
    expect(briefEscapes(esc, null, node(market))).toBe(false);
  });
});
