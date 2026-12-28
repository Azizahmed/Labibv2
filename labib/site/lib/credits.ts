/**
 * Whose work Labib uses, for the licences page: the one list the app and its notices file use (packages/chat-core/src/credits.ts,
 * credits.json and origin.ts), in the app's own words (labib/packages/ui/src/words/settings.ts, `credits.*`). Read at build time.
 */
import { creditGroups, type Credit, type CreditGroup } from '@appubot/chat-core/credits';
import { SETTINGS_WORDS_AR } from '@labib/ui/words/settings';
import type { Lang } from './strings';

export { creditByline, creditLinkText, type Credit } from '@appubot/chat-core/credits';
export { ORIGIN_LICENSE, ORIGIN_NOTICE } from '@appubot/chat-core/origin';

const arabic = (key: string): string | undefined => SETTINGS_WORDS_AR[`labib.set.credits.${key}`];

export interface Group { kind: CreditGroup['kind']; title: string; line: string; credits: (Credit & { /** what it is used for, in the page's language; `en` when only English has it */ words: string; en: boolean })[] }

export function readCredits(lang: Lang): Group[] {
  return creditGroups().map((g) => ({
    kind: g.kind,
    title: (lang === 'ar' && arabic(`group.${g.kind}`)) || g.title,
    line: (lang === 'ar' && arabic(`line.${g.kind}`)) || g.line,
    credits: g.credits.map((c) => {
      const ar = c.used === 'Hears what you say.' ? arabic('hears') : c.used === 'Reads replies aloud.' ? arabic('reads') : arabic(`used.${c.name}`);
      return { ...c, words: lang === 'ar' && ar ? ar : c.used, en: lang === 'ar' && !ar };
    }),
  }));
}
