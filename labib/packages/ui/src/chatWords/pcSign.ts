/**
 * The sign on the person's screen while an agent in the cloud uses this computer (apps/desktop electron/pcSign.ts), in the
 * window's language, for main's process (no `t()` there).
 */
import { windowLanguage, type WindowLanguage } from './core';

/** first strong isolate … pop: a name kept in its own order inside the line */
const iso = (s: string) => `\u2068${s}\u2069`;

export interface PcSignWords { dir: 'ltr' | 'rtl'; lang: WindowLanguage; line: string; stop: string }

function arabic(names: string[]): string {
  if (names.length === 1) return `يستخدم ${iso(names[0]!)} هذا الكمبيوتر الآن`;
  if (names.length === 2) return `يستخدم ${iso(names[0]!)} و${iso(names[1]!)} هذا الكمبيوتر الآن`;
  return `يستخدم ${names.length} ${names.length % 100 >= 3 && names.length % 100 <= 10 ? 'وكلاء' : 'وكيلا'} هذا الكمبيوتر الآن`;
}
function english(names: string[]): string {
  if (names.length === 1) return `${iso(names[0]!)} is using this computer`;
  if (names.length === 2) return `${iso(names[0]!)} and ${iso(names[1]!)} are using this computer`;
  return `${names.length} agents are using this computer`;
}

export function pcSignWords(names: string[], lang: WindowLanguage = windowLanguage()): PcSignWords {
  return lang === 'ar' ? { dir: 'rtl', lang, line: arabic(names), stop: 'إيقاف' } : { dir: 'ltr', lang, line: english(names), stop: 'Stop' };
}
