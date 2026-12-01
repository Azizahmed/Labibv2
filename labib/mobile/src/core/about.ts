/**
 * The About section's link to newer versions. The phone app is installed from an APK (no store yet), so nothing
 * updates it by itself: the website's download page, in the app's language, is where a newer one is.
 */
import { SITE } from '@labib/brand';
import type { Lang } from './i18n';

export function downloadPage(lang: Lang): string {
  return `${SITE.web}/${lang === 'en' ? 'en/' : ''}#download`;
}
