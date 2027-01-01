import { FACTS } from './facts';

/** the common questions (lib/strings.ts, `faq.<id>.q` and `.a`), on the front page and on the help page, and the numbers in their answers */
export const QUESTIONS = ['free', 'ai', 'apps', 'data', 'hosting', 'arabic', 'os', 'cancel'] as const;
export const faqParams = { minutes: FACTS.freeVoiceMinutes, days: FACTS.refundDays };
