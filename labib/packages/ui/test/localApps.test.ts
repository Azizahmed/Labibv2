/** The Marketplace's shelves for a business here: every app on them can be connected, has both languages, and is found in Arabic. */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { LOCAL_APPS, LOCAL_SHELVES, categoryWords, localAppLine, localAppSearch, orderedCategories } from '../src/market/localApps';

const data = (name: string) => JSON.parse(readFileSync(join(__dirname, '../../../../apps/desktop/src/main/core/services', name), 'utf8'));
const directory = data('composioDirectory.json') as { categories: { id: string; name: string }[]; toolkits: { slug: string }[] };
const unavailable = (data('composioUnavailable.json') as { unavailable: Record<string, string> }).unavailable;

describe('the shelves', () => {
  it('hold each app once, and only apps that can be connected', () => {
    expect(new Set(LOCAL_APPS).size).toBe(LOCAL_APPS.length);
    expect(LOCAL_APPS.length).toBeLessThanOrEqual(50); // what one call to the directory may ask for
    const there = new Set(directory.toolkits.map((t) => t.slug));
    expect(LOCAL_APPS.filter((s) => !there.has(s) || s in unavailable)).toEqual([]);
  });

  it('start with mail, WhatsApp, the calendar and sheets, in both languages', () => {
    expect(LOCAL_SHELVES.map((s) => s.id)).toEqual(['mail', 'calendar', 'files', 'money', 'customers', 'social', 'work']);
    expect(LOCAL_APPS.slice(0, 3)).toEqual(['gmail', 'outlook', 'whatsapp']);
    for (const slug of LOCAL_APPS) {
      expect(localAppLine(slug, 'ar'), slug).toMatch(/[\u0600-\u06FF]/);
      expect(localAppLine(slug, 'en'), slug).not.toMatch(/[\u0600-\u06FF]/);
      expect(localAppLine(slug, 'ar'), slug).not.toMatch(/[\u064B-\u064D]/);
    }
    expect(localAppLine('serpapi', 'ar')).toBeUndefined();
  });
});

describe('a search in Arabic', () => {
  it('finds the apps by the names people write', () => {
    for (const [q, slug] of [['واتساب', 'whatsapp'], ['جيميل', 'gmail'], ['إكسل', 'excel'], ['أوتلوك', 'outlook'], ['الفواتير', 'zoho_books'], ['تقويم', 'googlecalendar'], ['انستا', 'instagram']] as const) {
      expect(localAppSearch(q), q).toContain(slug);
    }
    expect(localAppSearch('جيميل')[0]).toBe('gmail');
    expect(localAppSearch('gmail')).toEqual([]);
    expect(localAppSearch('قطار')).toEqual([]);
  });
});

describe('the kinds', () => {
  it('have Arabic names, a business’s first and the developers’ last', () => {
    for (const c of directory.categories) expect(categoryWords(c, 'ar'), c.id).toMatch(/[\u0600-\u06FF]/);
    const ids = orderedCategories(directory.categories).map((c) => c.id);
    expect(ids).toHaveLength(directory.categories.length);
    expect(ids[0]).toBe('email');
    expect(ids.slice(-2)).toEqual(['developer-tools', 'model-context-protocol']);
  });
});
