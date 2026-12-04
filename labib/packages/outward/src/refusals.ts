/**
 * What the core says when it won't start a bot's work, in English and Arabic. The core writes the English (a turn's
 * error, an RPC refusal's message), and both windows and the phone show it as it came, so in Arabic each line it knows is
 * said by its key, its number kept whole. The network hold's pool (apps/headless netHold.ts) takes its English from
 * here; the cloud computer's limit on bots at once is the core's own (apps/desktop chat.ts), and
 * test/refusals.test.ts reads that source so the two stay the same words.
 */
export type RefusalLang = 'en' | 'ar';

/** every session group of the cloud computer still has a program running (`NetPoolFull`) */
const NET_POOL_FULL = {
  en: 'Your cloud computer has {n} agent sessions with programs still running. Stop a bot’s background work, or wait for it to finish, and try again.',
  ar: 'بلغ كمبيوترك السحابي حدّه من جلسات الوكلاء، وهو {n}، وكلها ما زالت برامجها تعمل. أوقف عمل أحد الوكلاء في الخلفية أو انتظر حتى ينتهي، ثم حاول مجددًا.',
};

export const REFUSALS = {
  netPoolFull: NET_POOL_FULL,
  // apps/desktop/src/main/core/services/chat.ts, the cloud computer's bots at once
  cloudBotsCap: {
    en: 'Your cloud computer is already running {n} bots at once. Wait for one to finish, or stop it, and try again.',
    ar: 'يشغّل كمبيوترك السحابي الآن أقصى ما يتّسع له من الوكلاء معًا، وهو {n}. انتظر حتى ينتهي أحدها أو أوقفه، ثم حاول مجددًا.',
  },
  // the same file: a Labib computer whose plan stopped it
  computerPaused: { en: 'This Labib computer is paused', ar: 'كمبيوتر لبيب هذا متوقّف مؤقتًا.' },
} as const satisfies Record<string, { en: string; ar: string }>;

export type RefusalKey = keyof typeof REFUSALS;

const fill = (text: string, params: Record<string, string | number>): string =>
  text.replace(/\{(\w+)\}/g, (m, k: string) => (k in params ? String(params[k]) : m));

/** A refusal in English, as the core writes it. */
export function refusalText(key: RefusalKey, params: Record<string, string | number> = {}): string {
  return fill(REFUSALS[key].en, params);
}

/** first-strong isolates around a number or a name, so it keeps its own order inside Arabic */
const isolate = (s: string): string => `\u2068${s}\u2069`;

const PATTERNS = (Object.keys(REFUSALS) as RefusalKey[]).map((key) => {
  const en = REFUSALS[key].en;
  const names = [...en.matchAll(/\{(\w+)\}/g)].map((m) => m[1]!);
  // the apostrophe as either the typographic one or a straight one, and a full stop the core may leave off
  const parts = en.replace(/\.$/, '').split(/\{\w+\}/).map((p) => p.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/[’']/g, "['’]"));
  return { key, names, re: new RegExp(`^${parts.join('(.+?)')}\\.?$`) };
});

/**
 * The core's refusal `message` in `lang`: in Arabic, a line it knows is said in Arabic with its numbers kept whole;
 * anything else (an agent's own words) is returned as it came, as it is in English.
 */
export function refusalWords(message: string, lang: RefusalLang): string {
  if (lang !== 'ar') return message;
  const text = message.trim();
  for (const { key, names, re } of PATTERNS) {
    const m = re.exec(text);
    if (m) return fill(REFUSALS[key].ar, Object.fromEntries(names.map((n, i) => [n, isolate(m[i + 1]!)])));
  }
  return message;
}
