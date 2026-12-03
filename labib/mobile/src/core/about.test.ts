import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, test } from 'vitest';
import { SITE } from '@labib/brand';
import { downloadPage } from './about';
import { translate } from './i18n';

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
    expect(translate('ar', 'settings.update')).toBe('احصل على أحدث إصدار');
  });
});
