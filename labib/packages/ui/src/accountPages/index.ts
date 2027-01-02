/**
 * Settings › Account and management in Arabic and English: the words AppuBot's Account, Billing, Usage, Permissions
 * and Team pages and their cloud helpers call (`t('labib.acct.*')` and `words.ts`).
 */
import { installTranslations } from '../i18n';

// the pages' helpers are pure functions read in tests and in the window alike: the strings are there whichever loads
// first (the window's seam installs them too; it happens once)
installTranslations();

export * from './words';
export * from './usageWords';
export * from './paywallWords';
export * from './repairWords';
export * from './cloudWords';
export * from './webScreen';
