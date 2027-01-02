import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, test } from 'vitest';
import { SITE } from '@labib/brand';
import { deleteAccountPage, downloadPage, privacyPage, supportMail, termsPage } from './about';
import { translate } from './i18n';

describe('Settings › Delete your account', () => {
  test('opens the account’s own page, in the app’s language, and says how long it takes', () => {
    expect(deleteAccountPage('ar')).toBe(`${SITE.api}/account/delete?lang=ar`);
    expect(deleteAccountPage('en')).toBe(`${SITE.api}/account/delete?lang=en`);
    const server = readFileSync(join(__dirname, '..', '..', '..', 'server', 'src', 'http', 'deletion.ts'), 'utf8');
    expect(server).toContain("app.get('/account/delete'");
    const settings = readFileSync(join(__dirname, '..', '..', 'app', '(tabs)', 'settings.tsx'), 'utf8');
    expect(settings).toContain('Linking.openURL(deleteAccountPage(lang))');
    for (const lang of ['ar', 'en'] as const) expect(translate(lang, 'settings.deleteAccount.hint')).toContain('14');
  });
});

describe('the cloud computer’s card', () => {
  test('opens the plans in the app itself', () => {
    for (const file of [['src', 'ui', 'ComputersSheet.tsx'], ['app', 'bot-settings', '[id].tsx']]) {
      expect(readFileSync(join(__dirname, '..', '..', ...file), 'utf8')).toContain("router.push({ pathname: '/start', params: { path: 'new' } })");
    }
  });
});

describe('joining', () => {
  test('links the terms and the privacy policy the website has, and writes to support', () => {
    expect(termsPage('ar')).toBe(`${SITE.web}/legal/terms/`);
    expect(privacyPage('en')).toBe(`${SITE.web}/en/legal/privacy/`);
    const docs = readFileSync(join(__dirname, '..', '..', '..', 'site', 'lib', 'site.ts'), 'utf8').match(/LEGAL_DOCS = \[(.*?)\]/)?.[1];
    expect(docs).toContain("'terms'");
    expect(docs).toContain("'privacy'");
    expect(supportMail).toBe('mailto:support@labib.bot');
  });
});

describe('About › newer versions (#47)', () => {
  test('the link is the website’s download page, in the app’s language', () => {
    expect(downloadPage('ar')).toBe(`${SITE.web}/download/`);
    expect(downloadPage('en')).toBe(`${SITE.web}/en/download/`);
    expect(downloadPage('en').startsWith('https://')).toBe(true);
  });

  test('the website has that download page in both languages, with the Android APK on it', () => {
    // labib/site (Next.js, static export): Arabic at /download/, English at /en/download/, both drawn by one page
    const app = join(__dirname, '..', '..', '..', 'site', 'app');
    expect(readFileSync(join(app, '(ar)', 'download', 'page.tsx'), 'utf8')).toContain("pageMeta('ar', '/download/'");
    expect(readFileSync(join(app, '(en)', 'en', 'download', 'page.tsx'), 'utf8')).toContain("pageMeta('en', '/download/'");
    const page = readFileSync(join(__dirname, '..', '..', '..', 'site', 'components', 'pages', 'Download.tsx'), 'utf8');
    expect(page).toContain('DOWNLOADS.android');
  });

  test('Settings › About opens it, with words in both languages', () => {
    const settings = readFileSync(join(__dirname, '..', '..', 'app', '(tabs)', 'settings.tsx'), 'utf8');
    expect(settings).toContain('Linking.openURL(downloadPage(lang))');
    expect(translate('en', 'settings.update')).toBe('Get the latest version');
    expect(translate('ar', 'settings.update')).toBe('أحدث إصدار');
  });
});
