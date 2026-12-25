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

/** the plans and their prices, on the website */
export const pricingPage = (lang: Lang): string => sitePage(lang, 'pricing');
