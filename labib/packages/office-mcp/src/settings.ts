/**
 * The plain preferences the Office manager may suggest (the Rust `setting_allow`, for AppuBot's settings). An allow
 * list, not a block list: a key that is not here cannot be suggested. Nothing about safety, keys, addresses, the phone
 * link, power or the gateway is here, and the test `office.settings.test.ts` keeps it so.
 */
import type { Provider, Settings } from '@appubot/protocol';

export interface SettingDef {
  describe: string;
  /** the current value, as words */
  current(s: Settings): string;
  /** the value as the person will read it and as the settings take it; throws a sentence for a value that is not one */
  parse(value: unknown, ctx: { providers: readonly Provider[] }): { shown: string; patch: Partial<Settings> };
}

const asText = (v: unknown): string => (typeof v === 'string' ? v.trim() : String(v));

function oneOf<T extends string>(v: unknown, options: readonly T[], what: string): T {
  const t = asText(v).toLowerCase();
  const hit = options.find((o) => o === t);
  if (!hit) throw new Error(`${what} is one of: ${options.join(', ')}.`);
  return hit;
}

function asBool(v: unknown, what: string): boolean {
  if (typeof v === 'boolean') return v;
  const t = asText(v).toLowerCase();
  if (['true', 'on', 'yes', '1'].includes(t)) return true;
  if (['false', 'off', 'no', '0'].includes(t)) return false;
  throw new Error(`${what} is on or off.`);
}

export const SETTING_KEYS = {
  default_engine: {
    describe: 'The engine (agent) new bots run on: one of the installed engines, by id.',
    current: (s) => s.defaultProviderId,
    parse: (v, { providers }) => {
      const id = asText(v);
      const p = providers.find((x) => x.id === id);
      if (!p) throw new Error(`No engine "${id}". Engines: ${providers.map((x) => x.id).join(', ') || '(none)'}.`);
      if (!p.enabled) throw new Error(`${p.name} is switched off: turning an engine on is the person's own switch in Settings.`);
      return { shown: `${p.name} (${p.id})`, patch: { defaultProviderId: p.id } };
    },
  },
  default_model: {
    describe: "The model new bots start with on the default engine; empty is the engine's own default.",
    current: (s) => s.defaultModelId || "(the engine's own)",
    parse: (v) => {
      const m = asText(v);
      if (m.length > 200 || /\s/.test(m)) throw new Error('A model id has no spaces and is under 200 characters.');
      return { shown: m || "(the engine's own)", patch: { defaultModelId: m } };
    },
  },
  default_effort: {
    describe: 'The reasoning effort new bots start with (for example low, medium, high).',
    current: (s) => s.defaultEffort,
    parse: (v) => {
      const e = asText(v).toLowerCase();
      if (!/^[a-z][a-z0-9_-]{0,39}$/.test(e)) throw new Error('An effort is one word, such as low, medium or high.');
      return { shown: e, patch: { defaultEffort: e } };
    },
  },
  theme: {
    describe: 'The look of the window: system, light or dark.',
    current: (s) => s.theme,
    parse: (v) => {
      const t = oneOf(v, ['system', 'light', 'dark'] as const, 'The theme');
      return { shown: t, patch: { theme: t } };
    },
  },
  chat_view: {
    describe: "What a chat shows of an agent's turn: answers (its replies only) or everything (its reasoning and steps too).",
    current: (s) => s.chatView,
    parse: (v) => {
      const t = oneOf(v, ['answers', 'everything'] as const, 'The chat view');
      return { shown: t, patch: { chatView: t } };
    },
  },
  notifications_desktop: {
    describe: 'Notifications on this computer: on or off.',
    current: (s) => (s.notifications.desktop ? 'on' : 'off'),
    parse: (v) => {
      const on = asBool(v, 'Desktop notifications');
      return { shown: on ? 'on' : 'off', patch: { notifications: { desktop: on } } as Partial<Settings> };
    },
  },
  notifications_mobile: {
    describe: "Notifications on the person's phone: on or off.",
    current: (s) => (s.notifications.mobile ? 'on' : 'off'),
    parse: (v) => {
      const on = asBool(v, 'Phone notifications');
      return { shown: on ? 'on' : 'off', patch: { notifications: { mobile: on } } as Partial<Settings> };
    },
  },
  voice_language: {
    describe: 'The language speech is heard in: auto, or a code such as ar or en.',
    current: (s) => s.voice.language,
    parse: (v) => {
      const l = asText(v).toLowerCase();
      if (!/^(auto|[a-z]{2,3}(-[a-z0-9]{2,8})?)$/.test(l)) throw new Error('A voice language is "auto" or a code such as ar or en.');
      return { shown: l, patch: { voice: { language: l } } as Partial<Settings> };
    },
  },
} as const satisfies Record<string, SettingDef>;

export type SettingKey = keyof typeof SETTING_KEYS;
export const isSettingKey = (k: string): k is SettingKey => Object.prototype.hasOwnProperty.call(SETTING_KEYS, k);
