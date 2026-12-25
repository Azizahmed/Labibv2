/**
 * What the backend and the core say themselves, in the window's language (strings in ./strings.ts). They send English
 * text (a cloud computer's `progress` and `message`) or a refusal with a `code`; in Arabic each known one is said by
 * its key, and English is returned exactly as it came. test/serverWords.test.ts reads the backend's own source, so a
 * line the backend adds fails there until it has Arabic.
 */
import { getLocale, t } from '@appubot/chat-core';
import { refusalWords } from '@labib/outward';
import { iso } from '../onboarding';
import { SERVER_WORDS_EN } from './strings';

/** the backend's English line -> its key, for the lines it writes into a computer (`progress`, `message`) */
const LINES: ReadonlyMap<string, string> = new Map(
  Object.entries(SERVER_WORDS_EN).filter(([k]) => /^labib\.server\.(progress|message)\./.test(k)).map(([k, v]) => [v, k]),
);

/**
 * codes said by their code whatever the message: the backend's state refusals and a lost connection mean one thing.
 * `unauthorized` and `internal` are said only when the message is the backend's default: the core sends those codes
 * with its own particular messages too, which say more than a general line would.
 */
const ONLY_DEFAULT = new Set(['unauthorized', 'internal']);

/**
 * A cloud computer's progress or failure line as the backend wrote it ("Creating your computer"), in the window's
 * language; one it doesn't know yet gets `fallback` in Arabic (the phase's own line), never English in an Arabic window.
 */
export function serverLineWords(line: string, fallback: string, lang: string = getLocale()): string {
  if (lang !== 'ar') return line;
  const key = LINES.get(line.replace(/…$/, '').trim());
  return key ? t(key) : fallback;
}

/**
 * The body of an error notice: the refusal's `message` in English, said by its `code` in Arabic when Labib knows it
 * (the backend's `CloudErrorCode`, the core's connection and sign-in codes), or by its own words when the core's
 * refusal is one Labib knows; else the message as it came.
 */
export function errorWords(code: string | undefined, message: string, lang: string = getLocale()): string {
  if (lang !== 'ar') return message;
  // a refusal of the core's own that says more than its code (the network hold's full pool and the cloud computer's
  // agents at once are both `busy`): said by its own words (@labib/outward refusals.ts)
  const own = refusalWords(message, 'ar');
  if (own !== message) return own;
  if (!code) return message;
  // one that says more than "still being set up" (the computer is being moved), and a plan change's payment
  const line = code === 'not_ready' || code === 'conflict' ? LINES.get(message) : undefined;
  if (line) return t(line);
  const key = `labib.server.error.${code}`;
  if (!(key in SERVER_WORDS_EN)) return message;
  if (ONLY_DEFAULT.has(code) && message !== SERVER_WORDS_EN[key]) return message;
  return t(key);
}

/** lines with something put in them, as patterns: `{param}` stands for a number, a version or a reason */
const patterns = (prefix: string): readonly { key: string; re: RegExp; params: string[] }[] => Object.entries(SERVER_WORDS_EN)
  .filter(([k]) => k.startsWith(prefix))
  .map(([key, en]) => {
    const params = [...en.matchAll(/\{(\w+)\}/g)].map((m) => m[1]!);
    const re = new RegExp(`^${en.split(/\{\w+\}/).map((part) => part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('(.+?)')}$`);
    return { key, re, params };
  });

/** the core's Plan limits lines */
const LIMITS = patterns('labib.server.limits.');
/** what the backend writes about a repair (labib/server computers.ts) */
const REPAIRS = patterns('labib.server.repair.');

function patternWords(line: string, list: typeof LIMITS): string | undefined {
  for (const { key, re, params } of list) {
    const m = re.exec(line.trim());
    if (m) return t(key, Object.fromEntries(params.map((p, i) => [p, iso(m[i + 1]!, 'ar')])));
  }
  return undefined;
}

/**
 * A repair's note, or how it ended, as the backend wrote it (kept in its database as English, old ones too), in the
 * window's language. Undefined for a line Labib doesn't know.
 */
export function repairLineWords(line: string, lang: string = getLocale()): string | undefined {
  if (lang !== 'ar') return line;
  // without the technical reason: "… is used (fetch failed).", "It didn’t finish: fetch failed. Nothing was deleted…"
  return patternWords(line.replace(/ \([^]*\)\.$/, '.').replace(/^(It didn’t finish): [^]*?\. (?=Nothing was deleted)/, '$1. '), REPAIRS);
}

/**
 * A Plan limits line the core wrote into an agent's limits (`ProviderLimits.message`: "Your own providers: no plan
 * limits"), in the window's language. The core sends English; in Arabic each line it knows is said by its key, its
 * numbers and versions kept whole. A line it doesn't know (an error's own text) is returned as it came.
 */
export function limitsLineWords(line: string, lang: string = getLocale()): string {
  return lang === 'ar' ? patternWords(line, LIMITS) ?? line : line;
}
