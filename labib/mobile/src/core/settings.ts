/** The phone's own settings (not the computer's): the language, light or dark, and what notifications this phone asks for. */
import { PUSH_KINDS, type PushKind } from '@appubot/protocol';
import { isLangSetting, type LangSetting } from './i18n';
import { isThemeSetting, type ThemeSetting } from './theme';

export interface PhoneSettings {
  lang: LangSetting;
  /** light, dark, or like the phone */
  theme: ThemeSetting;
  push: {
    /** the person switched notifications on (the OS permission is separate) */
    on: boolean;
    /** the notice carries what the bot said (off: only "<bot> finished") */
    previews: boolean;
    kinds: PushKind[];
  };
}

export const DEFAULT_SETTINGS: PhoneSettings = { lang: 'auto', theme: 'light', push: { on: true, previews: true, kinds: [...PUSH_KINDS] } };

export function parseSettings(raw: string | null): PhoneSettings {
  if (!raw) return DEFAULT_SETTINGS;
  let data: Partial<PhoneSettings> & { look?: unknown; push?: Partial<PhoneSettings['push']> };
  try { data = JSON.parse(raw) as typeof data; } catch { return DEFAULT_SETTINGS; }
  const kinds = Array.isArray(data.push?.kinds) ? data.push!.kinds!.filter((k): k is PushKind => (PUSH_KINDS as readonly string[]).includes(k)) : DEFAULT_SETTINGS.push.kinds;
  // settings kept with a `look` are from before light was the default (the owner, 2026-12-28), when everyone had `auto`
  // without choosing it: those open in light; a light or dark that was chosen stays
  const unchosen = data.look !== undefined && data.theme === 'auto';
  return {
    lang: isLangSetting(data.lang) ? data.lang : DEFAULT_SETTINGS.lang,
    theme: isThemeSetting(data.theme) && !unchosen ? data.theme : DEFAULT_SETTINGS.theme,
    push: {
      on: typeof data.push?.on === 'boolean' ? data.push.on : DEFAULT_SETTINGS.push.on,
      previews: typeof data.push?.previews === 'boolean' ? data.push.previews : DEFAULT_SETTINGS.push.previews,
      kinds,
    },
  };
}

export const serializeSettings = (s: PhoneSettings): string => JSON.stringify(s);
