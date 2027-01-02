/**
 * The pages Settings opens in the browser.
 *
 * The About section's link to newer versions. The phone app is installed from an APK (no store yet), so nothing
 * updates it by itself: the website's download page, in the app's language, is where a newer one is.
 */
import { SITE, sitePage } from '@labib/brand';
import type { Lang } from './i18n';

/**
 * Where a person deletes their account: its own page (labib/server http/deletion.ts), which asks again who they are and
 * waits 14 days. Both app stores want a way to it from the app. The page opens in the app's language.
 */
export const deleteAccountPage = (lang: Lang): string => `${SITE.api}/account/delete?lang=${lang}`;

export const downloadPage = (lang: Lang): string => sitePage(lang, 'download');

/** what a person agrees to as they join, on the website */
export const termsPage = (lang: Lang): string => sitePage(lang, 'legal/terms');
export const privacyPage = (lang: Lang): string => sitePage(lang, 'legal/privacy');

/** support is email alone (@labib/brand SITE.support) */
export const supportMail = `mailto:${SITE.support}`;
