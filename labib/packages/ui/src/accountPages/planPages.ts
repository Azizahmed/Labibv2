/**
 * The plan cards and the account's screens, for an app that isn't the desktop window: the phone. The same views and
 * words as Settings › Billing and the web version, without the desktop's own strings (`index.ts` installs all of them).
 * The app puts `PLAN_WORDS` into chat-core's tables itself (labib/mobile core/planWords.ts).
 */
import { ACCOUNT_PAGES_AR, ACCOUNT_PAGES_EN } from './strings';

export { displayWords, labibPaywallView, paywallIntervalWords, paywallKindLine, paywallKindWords, paywallPeopleWords, paywallSpecWords, teamStartSteps, type LabibPaywallCell, type LabibPaywallView } from './paywallWords';
export { planWords } from './cloudWords';
export { dateWords, iso, keepDaysWords } from './words';
export { webScreen, type WebScreen } from './webScreen';

/** only what the plan cards, prices and dates say: the phone carries no words of pages it doesn't have */
const SAID = /^labib\.(pw|plan|acct)\./;
const pick = (t: Record<string, string>): Record<string, string> => Object.fromEntries(Object.entries(t).filter(([k]) => SAID.test(k)));
export const PLAN_WORDS: { en: Record<string, string>; ar: Record<string, string> } = { en: pick(ACCOUNT_PAGES_EN), ar: pick(ACCOUNT_PAGES_AR) };
