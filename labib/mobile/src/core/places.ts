/**
 * A message that waits for a free place on the cloud computer (`Thread.place`): as many agents work there as the plan
 * allows at once. The words are @labib/outward `placeWords`, as in the window.
 */
import { MOST_AGENTS_AT_ONCE, SITE } from '@labib/brand';
import { placeWords } from '@labib/outward';
import type { ThreadPlace } from '@appubot/protocol';
import type { Lang } from './i18n';

/** Where a plan is changed: the account's page on the website, in the app's language. */
export const plansPage = (lang: Lang): string => `${SITE.web}/${lang === 'en' ? 'en/' : ''}account/`;

export interface PlaceNote { title: string; body: string; /** no larger plan: no button */ upgrade?: string }

export function placeNote(place: Pick<ThreadPlace, 'atOnce' | 'ahead'>, lang: Lang): PlaceNote {
  const w = placeWords(lang);
  return { title: w.title, body: w.body(place), ...(place.atOnce < MOST_AGENTS_AT_ONCE ? { upgrade: w.upgrade } : {}) };
}
