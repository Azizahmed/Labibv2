// LABIB: whole file (العربية 6): Settings' and the Vault's words in the interface's language. The strings are
// `labib.set.*` in @labib/ui words/settings.ts; what chat-core and protocol hand these pages in English (a voice model's
// line, a password file's summary, an import's notes, the credits) is said here: English exactly as it came, Arabic by
// its key, and anything Labib doesn't know yet left as it is.
import { Fragment, type ReactNode } from 'react';
import { getLocale, voiceModelSize, type ImportBot, type LoginPlanRow, type PasswordFile } from '@appubot/chat-core';
import { voiceModelName, wrongWords, type SpeechVoiceInfo, type VoiceModelInfo, type VoiceModelStatus } from '@appubot/protocol';
import { navTitleWords, iso } from '@labib/ui/appWords';
import { t, tn } from '../../lib/i18n';
import { MACHINE, THIS_MACHINE } from '../../lib/platform';
import { computerPhrase, thisMachineWords, type ThisComputer } from '../cloud/thisComputer';

export { iso };

const ar = (): boolean => getLocale() === 'ar';
const S = 'labib.set.';

/** `t('labib.set.<key>')` */
export const st = (key: string, params?: Record<string, string | number>): string => t(S + key, params);
/** `tn('labib.set.<key>', n)`, the number written as English writes it (1,234) */
export const stn = (key: string, n: number, params?: Record<string, string | number>): string => tn(S + key, n, { count: n.toLocaleString('en-US'), ...params });

/** A string with parts that are elements (a code, a link): `{name}` filled by `nodes`, the rest by `params`. */
export function rich(key: string, nodes: Record<string, ReactNode>, params?: Record<string, string | number>): ReactNode {
  return st(key, params).split(/\{(\w+)\}/g).map((part, i) => (i % 2 ? <Fragment key={i}>{nodes[part] ?? `{${part}}`}</Fragment> : part));
}

/** "this Mac" and "Mac" for `{thisMachine}` / `{machine}`: هذا الجهاز and الجهاز in Arabic, as Labib's pages say it */
export function here(): { thisMachine: string; machine: string } {
  return ar() ? { thisMachine: thisMachineWords('ar'), machine: 'الجهاز' } : { thisMachine: THIS_MACHINE, machine: MACHINE };
}

/** The computer on screen at the start of a sentence: "This Mac", "Your Labib computer"; Arabic's own phrase */
export const computerCap = (c: ThisComputer): string => (ar() ? computerPhrase(c) : c.cap);
/** The computer on screen mid-sentence */
export const computerName = (c: ThisComputer): string => (ar() ? computerPhrase(c) : c.name);

/** "This Mac" as a badge or the start of a sentence */
export const thisMachineCap = (): string => (ar() ? thisMachineWords('ar') : `This ${MACHINE}`);

/** a value kept whole in an Arabic line (a size, an address, a name) */
export const keep = (s: string): string => iso(s);

/**
 * A settings title as the page shows it: the ones the search knows by `navTitleWords`, the others by
 * `labib.set.title.<slug>`; the English stays the anchor either way.
 */
export function titleWords(title: string): string {
  const said = navTitleWords(title);
  if (said !== title || !ar()) return said;
  const key = `${S}title.${title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '')}`;
  const own = t(key);
  return own === key ? title : own;
}

/** a date as the interface writes it, Latin digits in Arabic */
export const dateWords = (d: Date, opts: Intl.DateTimeFormatOptions): string => d.toLocaleString(ar() ? 'ar-SA-u-nu-latn' : undefined, opts);

/** A key said in Arabic, or English as it came where Labib has none */
function known(key: string, english: string): string {
  if (!ar()) return english;
  const said = t(S + key);
  return said === S + key ? english : said;
}

/* ---------- Voice: chat-core's and protocol's English about the models ---------- */

/** a model's name: its Arabic one where it has one (Nabra) */
export const voiceNameWords = (info: Pick<VoiceModelInfo, 'name' | 'nameAr'>): string => voiceModelName(info as VoiceModelInfo, getLocale());

/** "Recommended" and the other tags */
export const voiceTagWords = (tag: string): string => known(`voice.tag.${tag}`, tag);

/** what a model is for */
export const voiceAboutWords = (info: Pick<VoiceModelInfo, 'id' | 'about'>): string => known(`voice.about.${info.id}`, info.about);

/** which languages it speaks: "English", "14 languages" */
export function voiceSpeaksWords(speaks: string): string {
  if (!ar()) return speaks;
  const n = /^(\d+) languages$/.exec(speaks);
  if (n) return stn('voice.langs', Number(n[1]));
  if (speaks === 'About 100 languages') return st('voice.about100');
  return known(`voice.lang.${speaks}`, speaks);
}

/** how long the text takes: "Under 1 s", "2 s" */
function waitWords(wait: string): string {
  if (!ar()) return wait;
  if (wait === 'Under 1 s') return st('voice.wait.under1');
  const s = /^(\d+(?:\.\d+)?) s$/.exec(wait);
  return s ? st('voice.wait.s', { n: s[1]! }) : wait;
}

/** The muted line under a model (chat-core `voiceModelFacts`): "Under 1 s · 1 in 15 words wrong · 14 languages · 2.9 GB" */
export function voiceFactsWords(info: VoiceModelInfo, bytes = info.bytes): string {
  const parts: string[] = [];
  if (info.kind === 'stt') {
    if (info.wait) parts.push(waitWords(info.wait));
    if (info.wer) parts.push(ar() ? st('voice.wrong', { n: /^1 in (\d+)/.exec(wrongWords(info.wer))?.[1] ?? '' }) : wrongWords(info.wer));
  }
  if (info.speaks) parts.push(voiceSpeaksWords(info.speaks));
  if (info.kind === 'tts' && info.voices?.length) parts.push(ar() ? stn('voice.voices', info.voices.length) : info.voices.length === 1 ? '1 voice' : `${info.voices.length} voices`);
  parts.push(keep(voiceModelSize(bytes)));
  return parts.join(' · ');
}

/** a voice in the picker: "Female 1", "Heart (American, female)" */
export function voiceOptionWords(v: Pick<SpeechVoiceInfo, 'name' | 'about'>): string {
  let name = v.name;
  if (ar()) {
    const who = /^(Female|Male) (\d+)$/.exec(v.name);
    name = who ? st(`voice.who.${who[1]}`, { n: who[2]! }) : known(`voice.who.${v.name}`, v.name);
  }
  const about = v.about ? known(`voice.accent.${v.about}`, v.about) : '';
  return about ? `${name} (${about})` : name;
}

/** "Speech · Parakeet v3" in Settings › Voice › Storage */
export const storedWords = (m: Pick<VoiceModelStatus, 'kind' | 'name'> & { info?: VoiceModelInfo }): string =>
  st(m.kind === 'stt' ? 'voice.stored.stt' : 'voice.stored.tts', { name: keep(m.info ? voiceNameWords(m.info) : m.name) });

/* ---------- Import passwords: chat-core passwordCsv's English ---------- */

/** "12 logins" */
export const loginsWords = (n: number): string => stn('pw.logins', n);

/** a password file's refusal (chat-core `PasswordFileError`) */
export function passwordErrorWords(message: string): string {
  if (!ar()) return message;
  if (message.startsWith('This doesn’t look like a passwords file')) return st('pw.notPasswords');
  const rows = /^This file has ([\d,]+) rows, more than Labib brings in at once \(([\d,]+)\)\.$/.exec(message);
  return rows ? st('pw.tooManyRows', { rows: rows[1]!, max: rows[2]! }) : message;
}

/** "120 logins · 3 already in the Vault · 2 rows without a password left out" (chat-core `passwordFileSummary`) */
export function passwordSummaryWords(file: PasswordFile, plan: readonly LoginPlanRow[]): string {
  const there = plan.filter((r) => r.existing).length;
  const n = (x: number) => x.toLocaleString('en-US');
  return [
    loginsWords(file.logins.length),
    there ? st('pw.there', { count: n(there) }) : '',
    file.empty ? stn('pw.empty', file.empty) : '',
    file.repeated ? st('pw.repeated', { count: n(file.repeated) }) : '',
  ].filter(Boolean).join(' · ');
}

/* ---------- Import: chat-core botImport's English ---------- */

const IMPORT_ERRORS: [string, string][] = [
  ['This doesn’t look like an answer to the import prompt', 'imp.noJson'],
  ['The file is empty.', 'imp.emptyFile'],
  ['That file is too large to be an answer', 'imp.tooLarge'],
  ['There are no bots in this file.', 'imp.noBots'],
];

/** an import file's refusal (chat-core `ImportError`) */
export function importErrorWords(message: string): string {
  if (!ar()) return message;
  const hit = IMPORT_ERRORS.find(([en]) => message.startsWith(en));
  return hit ? st(hit[1]) : message;
}

/** a note on what an import left out (chat-core `parseImport`'s notes), names kept whole */
export function importNoteWords(note: string): string {
  if (!ar()) return note;
  let m: RegExpExecArray | null;
  if ((m = /^Bot (\d+) has no name, so it was left out\.$/.exec(note))) return st('imp.note.noName', { n: m[1]! });
  if ((m = /^(.+): its instructions were longer than ([\d,]+) characters and were cut there\.$/.exec(note))) return st('imp.note.cut', { name: keep(m[1]!), max: m[2]! });
  if ((m = /^(.+): only the first (\d+) of (\d+) memories were kept\.$/.exec(note))) return st('imp.note.memories', { name: keep(m[1]!), max: m[2]!, count: m[3]! });
  if ((m = /^(.+): the routine “(.+)” has no schedule Labib could read(?: \(“(.+)”\))?, so it was left out\. You can add it by hand\.$/.exec(note))) {
    return st('imp.note.noSchedule', { name: keep(m[1]!), routine: m[2]!, when: m[3] ? ` («${m[3]}»)` : '' });
  }
  if ((m = /^(.+): only the first (\d+) routines were kept\.$/.exec(note))) return st('imp.note.routines', { name: keep(m[1]!), max: m[2]! });
  if ((m = /^(.+): only the first (\d+) skills were kept\.$/.exec(note))) return st('imp.note.skills', { name: keep(m[1]!), max: m[2]! });
  if ((m = /^Only the first (\d+) of (\d+) bots were read\.$/.exec(note))) return st('imp.note.bots', { max: m[1]!, count: m[2]! });
  return note;
}

/** "3 memories · 1 routine · 2 skills" (chat-core `importSummary`) */
export function importSummaryWords(bot: Pick<ImportBot, 'memory' | 'routines' | 'skills'>): string {
  return [['imp.memories', bot.memory.length], ['imp.routines', bot.routines.length], ['imp.skills', bot.skills.length]]
    .filter(([, n]) => (n as number) > 0).map(([k, n]) => stn(k as string, n as number)).join(' · ');
}

/* ---------- Credits: chat-core credits' English ---------- */

/** a group's title and line (chat-core `creditGroups`) */
export function creditGroupWords<G extends { kind: string; title: string; line: string }>(g: G): G {
  return ar() ? { ...g, title: st(`credits.group.${g.kind}`), line: st(`credits.line.${g.kind}`) } : g;
}

/** what a credit is used for */
export function creditUsedWords(c: { name: string; used: string }): string {
  if (!ar()) return c.used;
  if (c.used === 'Hears what you say.') return st('credits.hears');
  if (c.used === 'Reads replies aloud.') return st('credits.reads');
  return known(`credits.used.${c.name}`, c.used);
}
