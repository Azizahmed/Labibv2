/**
 * The owner's time zone and locale (`ControlLocaleRequestSchema`, protocol cloud.ts): the cloud computer runs in UTC until
 * the backend tells it (`/control/bootstrap`, `/control/locale`, each heartbeat's answer), then its clock, the routines'
 * times and the language its agents write in follow the person. The programs the agents run stay in English for an Arabic
 * speaker: in ar_SA they print Arabic-Indic digits and dates, which would end up in the person's files.
 * Kept in the computer's system folder so a restart keeps them.
 */
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { writeFileAtomic } from '../../desktop/src/main/core/store';

export interface LocaleSetting { timeZone: string; locale: string }
export interface LocaleAnswer extends LocaleSetting { posixLocale: string }

export class LocaleError extends Error {}

/** "ar-SA" -> "ar_SA.UTF-8"; a bare language gets its usual region ("ar" -> "ar_SA", "en" -> "en_US") */
export function posixLocale(tag: string): string {
  const REGION: Record<string, string> = { ar: 'SA', en: 'US', fr: 'FR', de: 'DE', es: 'ES', hi: 'IN', ur: 'PK', tr: 'TR' };
  const [lang, ...rest] = tag.split('-');
  const region = rest.find((p) => /^[A-Za-z]{2}$/.test(p))?.toUpperCase() ?? REGION[(lang ?? 'en').toLowerCase()] ?? 'US';
  return `${(lang ?? 'en').toLowerCase()}_${region}.UTF-8`;
}

/** what the agents' programs run in: the person's own locale, but English where that is Arabic (see the top) */
const programTag = (tag: string): string => (/^ar\b/i.test(tag) ? 'en-US' : tag);

function validZone(zone: string): boolean {
  try { new Intl.DateTimeFormat('en', { timeZone: zone }); return true; } catch { return false; }
}

export class LocaleState {
  private cur: LocaleSetting;
  private file: string;
  /** called when the language changed */
  onLanguage?: () => void;

  /** `defaults`: the zone and locale a computer starts with (UTC, English: programs keep their usual messages until the owner's own locale arrives) */
  constructor(dir: string, private env: NodeJS.ProcessEnv = process.env, defaults: LocaleSetting = { timeZone: 'UTC', locale: 'en-US' }) {
    this.file = join(dir, 'cloud-locale.json');
    this.cur = defaults;
    try {
      if (existsSync(this.file)) {
        const raw = JSON.parse(readFileSync(this.file, 'utf8')) as Partial<LocaleSetting>;
        this.cur = { timeZone: raw.timeZone && validZone(raw.timeZone) ? raw.timeZone : defaults.timeZone, locale: raw.locale ?? defaults.locale };
      }
    } catch { /* a damaged file is the defaults */ }
  }

  get(): LocaleSetting { return { ...this.cur }; }

  answer(): LocaleAnswer { return { ...this.cur, posixLocale: posixLocale(programTag(this.cur.locale)) }; }

  /** takes what the backend sent (either part), keeps it, and makes this process and what it starts follow it */
  set(patch: Partial<LocaleSetting>): LocaleAnswer {
    if (patch.timeZone !== undefined && !validZone(patch.timeZone)) throw new LocaleError(`unknown time zone: ${patch.timeZone}`);
    if (patch.locale !== undefined) {
      try { Intl.getCanonicalLocales(patch.locale); } catch { throw new LocaleError(`unknown locale: ${patch.locale}`); }
    }
    const was = this.cur.locale;
    this.cur = { timeZone: patch.timeZone ?? this.cur.timeZone, locale: patch.locale ?? this.cur.locale };
    try { writeFileAtomic(this.file, JSON.stringify(this.cur), 0o600); } catch { /* the next change tries again */ }
    this.apply();
    if (this.cur.locale !== was) this.onLanguage?.();
    return this.answer();
  }

  /** Node re-reads TZ when it is assigned; programs the agents start inherit both */
  apply(): void {
    const env = this.env;
    env.TZ = this.cur.timeZone;
    const tag = programTag(this.cur.locale);
    env.LANG = posixLocale(tag);
    env.LANGUAGE = tag.replace('-', '_');
  }
}
