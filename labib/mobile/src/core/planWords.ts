/**
 * The plan cards' words on the phone: the desktop's and the web version's own (@labib/ui `planPages`), put into chat-core's
 * tables, where their helpers read them in the language `applyLanguage` (i18n.ts) set. So a plan reads the same on every
 * screen of Labib, and a price or a line is changed in one place.
 */
import { TRANSLATIONS, en } from '@appubot/chat-core';
import { PLAN_WORDS } from '@labib/ui/planPages';

let there = false;
export function installPlanWords(): void {
  if (there) return;
  there = true;
  Object.assign(en as Record<string, string>, PLAN_WORDS.en);
  if (TRANSLATIONS.ar) Object.assign(TRANSLATIONS.ar as Record<string, string>, PLAN_WORDS.ar);
}
