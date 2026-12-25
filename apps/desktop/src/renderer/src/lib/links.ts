import { getLocale } from '@appubot/chat-core';
import { sitePage } from '@labib/ui/chatWordsCore'; // LABIB

/** Where AppuBot lives outside the app: shared by Settings › About's links and onboarding. */

/** AppuBot's X account (the same as the website's). */
// LABIB: Labib's own account, set in @labib/brand (X_ACCOUNT); '' while there is none, which hides the X row in
// Settings › About and setup's Follow step
export { X_HANDLE, X_URL } from '@labib/ui/onboarding';

/** the phone apps themselves (the same links as the website's): drawn as codes by `PhoneAppCodes`. The App Store link names no country, so it opens each person's own store. */
// LABIB: Labib's phone apps are not in the stores yet: the codes open Labib's website (labib/mobile, phase 9)
export const IOS_APP_URL = 'https://labib.bot';
export const ANDROID_APP_URL = 'https://labib.bot';
/** LABIB: the phone downloads (the account menu's code): Labib's site, as the codes above */
export const phoneDownloadUrl = (): string => sitePage(getLocale());
/** LABIB: Labib's phone app is in neither store yet: the phone window shows only its code (Labib's site), no store badges */
export const PHONE_IN_STORES = false;

/** the maker's own X account (the site's `FOUNDER`) */
// LABIB: AppuBot's maker's account is not Labib's
export const FOUNDER_X_HANDLE = '';
export const FOUNDER_X_URL = '';

/** AppuBot's Telegram group for people using it ('' hides its row in Settings › About) */
// LABIB: no Telegram group yet ('' hides its row)
export const TELEGRAM_GROUP_URL = '';
export const TELEGRAM_GROUP_HANDLE = '';
