import { describe, expect, it } from 'vitest';
import { JADAWEL_ACCOUNT, connectedPage } from '../src/index';

describe('the page Jadawel\u2019s sign-in comes back to', () => {
  it('shows the two connected, in either language and direction', () => {
    const ar = connectedPage(true, 'ar'), en = connectedPage(true, 'en');
    expect(ar).toContain('<html lang="ar" dir="rtl">');
    expect(ar).toContain('<h1>تم ربط لبيب وجداول</h1>');
    expect(en).toContain('<html lang="en" dir="ltr">');
    expect(en).toContain('<h1>Labib and Jadawel are connected</h1>');
  });

  it('says so when it did not finish, with nothing moving', () => {
    const page = connectedPage(false, 'ar');
    expect(page).toContain('<h1>لم يكتمل ربط جداول</h1>');
    expect(page).toContain('<body class="not">');
    expect(page.match(/animation:/g)!.length).toBe(page.match(/\.ok [^{]+\{animation:/g)!.length);
  });

  it('says how to sign in to an account made for them, that an older one was used, or nothing when it isn’t known', () => {
    for (const lang of ['ar', 'en'] as const) {
      const w = JADAWEL_ACCOUNT[lang], made = connectedPage(true, lang, false), had = connectedPage(true, lang, true);
      expect(made).toContain(w.made);
      expect(made).toContain(w.madeHow);
      expect(made).not.toContain(w.had);
      expect(had).toContain(w.had);
      expect(had).not.toContain(w.made);
      for (const page of [connectedPage(true, lang), connectedPage(false, lang, false)]) expect(page).not.toContain('class="account"');
    }
    expect(Object.values(JADAWEL_ACCOUNT.ar).join('')).not.toMatch(/[\u064b-\u064d]/); // tanween is never written
  });

  it('loads nothing and runs nothing: it may be shown with no connection', () => {
    for (const ok of [true, false]) expect(connectedPage(ok, 'en')).not.toMatch(/<script|https?:|url\(|<link|<img/);
  });
});
