/** The phone's own settings (not the computer's): the language, light or dark, the theme, and what notifications this phone asks for. */
import { PUSH_KINDS, type PushKind } from '@appubot/protocol';
import { isLangSetting, type LangSetting } from './i18n';
import { DEFAULT_LOOK, isLook, isThemeSetting, type Look, type ThemeSetting } from './theme';

export interface PhoneSettings {
  lang: LangSetting;
  /** light, dark, or like the phone */
  theme: ThemeSetting;
  /** the app's own look or the Labib theme (finding #71) */
  look: Look;
  push: {
    /** the person switched notifications on (the OS permission is separate) */
    on: boolean;
    /** the notice carries what the bot said (off: only "<bot> finished") */
    previews: boolean;
    kinds: PushKind[];
  };
}

export const DEFAULT_SETTINGS: PhoneSettings = { lang: 'auto', theme: 'auto', look: DEFAULT_LOOK, push: { on: true, previews: true, kinds: [...PUSH_KINDS] } };

export function parseSettings(raw: string | null): PhoneSettings {
  if (!raw) return DEFAULT_SETTINGS;
  let data: Partial<PhoneSettings> & { push?: Partial<PhoneSettings['push']> };
  try { data = JSON.parse(raw) as typeof data; } catch { return DEFAULT_SETTINGS; }
  const kinds = Array.isArray(data.push?.kinds) ? data.push!.kinds!.filter((k): k is PushKind => (PUSH_KINDS as readonly string[]).includes(k)) : DEFAULT_SETTINGS.push.kinds;
  return {
    lang: isLangSetting(data.lang) ? data.lang : DEFAULT_SETTINGS.lang,
    theme: isThemeSetting(data.theme) ? data.theme : DEFAULT_SETTINGS.theme,
    look: isLook(data.look) ? data.look : DEFAULT_SETTINGS.look,
    push: {
      on: typeof data.push?.on === 'boolean' ? data.push.on : DEFAULT_SETTINGS.push.on,
      previews: typeof data.push?.previews === 'boolean' ? data.push.previews : DEFAULT_SETTINGS.push.previews,
      kinds,
    },
  };
}

export const serializeSettings = (s: PhoneSettings): string => JSON.stringify(s);
