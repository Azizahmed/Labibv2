/**
 * Fix your computer (Update, Recover, Reset) in the interface's language. AppuBot says it in chat-core `cloudRepair.ts`,
 * English only and shared with the phone, so English goes through it unchanged and Arabic is said here from the repair
 * itself (its kind, its state, its saved copy): never by reading chat-core's English back. What the backend writes in
 * its own words (a repair's `message`, its `notes`) is said in Arabic by `serverWords` (test/serverWords.test.ts reads the
 * backend's source, so a line it adds needs its Arabic); one not known there is kept and set apart.
 */
import {
  FIX_DESCRIPTION, FIX_TITLE, REPAIR_OPTIONS, UNREACHABLE_FIX_HINT, backupLabel, clockHours, getLocale, repairCard, repairSteps,
  resetWarning, t, upToDateText, updateLine, type FixOffer, type RepairCard, type RepairOption,
} from '@appubot/chat-core';
import type { CloudBackup, CloudRepair, CloudRepairKind } from '@appubot/protocol';
import { ACCOUNT_PAGES_AR, ACCOUNT_PAGES_EN } from './strings';
import { repairLineWords } from '../serverWords';
import { dateWords, iso } from './words';

const isAr = (): boolean => getLocale() === 'ar';
const AR = 'ar-SA-u-nu-latn';

/** the section's title and line, and the unreachable pane's hint */
export const fixTitleWords = (): string => (isAr() ? t('labib.fix.title') : FIX_TITLE);
export const fixDescriptionWords = (): string => (isAr() ? t('labib.fix.desc') : FIX_DESCRIPTION);
export const unreachableHintWords = (): string => (isAr() ? t('labib.fix.unreachable') : UNREACHABLE_FIX_HINT);

/** Update, Recover or Reset: its button, summary, when to use it, what it keeps and its note */
export function repairOptionWords(kind: CloudRepairKind): RepairOption {
  const en = REPAIR_OPTIONS[kind];
  if (!isAr()) return en;
  const k = (part: string) => t(`labib.fix.${kind}.${part}`);
  return {
    ...en, title: k('title'), confirm: k('confirm'), summary: k('summary'), when: k('when'), note: k('note'),
    keeps: en.keeps.map((_, i) => k(`keep${i + 1}`)),
  };
}

/** the confirmation's title ("Update your Labib computer?") and line */
export function repairAskWords(kind: CloudRepairKind, version: number | undefined): { title: string; line: string } {
  const summary = repairOptionWords(kind).summary;
  const withVersion = kind === 'update' && version !== undefined;
  if (!isAr()) {
    const title = kind === 'update' ? 'Update your Labib computer?' : kind === 'recover' ? 'Recover your Labib computer?' : 'Reset your Labib computer?';
    return { title, line: `${summary}${withVersion ? ` It’s on version ${version} now.` : ''} It takes a few minutes; your bots are paused meanwhile and you can keep using this app.` };
  }
  return { title: t(`labib.fix.ask.${kind}`), line: withVersion ? t('labib.fix.askLineV', { summary, v: iso(String(version)) }) : t('labib.fix.askLine', { summary }) };
}

/** a saved copy's day and time: "Last night, 02:10", "Today, 09:30", "3 Dec, 02:10" */
function whenWords(createdAt: number, now: number): string {
  const d = new Date(createdAt), n = new Date(now);
  const day = (x: Date) => `${x.getFullYear()}-${x.getMonth()}-${x.getDate()}`;
  const yesterday = new Date(now - 86_400_000);
  const time = iso(d.toLocaleTimeString(AR, { hour: 'numeric', minute: '2-digit', ...clockHours() }));
  // the same reading as chat-core's `backupWhen`: a small-hours copy is "last night" once the morning has come
  if (day(d) === day(n)) return t(d.getHours() < 5 && n.getHours() >= 5 ? 'labib.fix.when.lastNight' : 'labib.fix.when.today', { time });
  if (day(d) === day(yesterday)) return t(d.getHours() >= 18 ? 'labib.fix.when.lastNight' : 'labib.fix.when.yesterday', { time });
  return t('labib.fix.when.date', { date: dateWords(createdAt, now), time });
}

/** a saved copy in Reset's list */
export function backupLabelWords(b: Pick<CloudBackup, 'kind' | 'createdAt'>, now = Date.now()): { title: string; detail: string } {
  if (!isAr()) return backupLabel(b, now);
  return { title: whenWords(b.createdAt, now), detail: t(b.kind === 'nightly' ? 'labib.fix.nightly' : 'labib.fix.onDemand') };
}

/** Reset's warning, naming the copy */
export function resetWarningWords(b: Pick<CloudBackup, 'createdAt'>, now = Date.now()): string {
  return isAr() ? t('labib.fix.resetWarning', { when: whenWords(b.createdAt, now) }) : resetWarning(b, now);
}

/** "Up to date · version 14" */
export function upToDateWords(version?: number): string {
  if (!isAr()) return upToDateText(version);
  return version !== undefined ? t('labib.fix.upToDateV', { v: iso(String(version)) }) : t('labib.fix.upToDate');
}

/** the Update row's line */
export function updateLineWords(o: Pick<FixOffer, 'upToDate' | 'latestVersion'>, version?: number): string {
  if (!isAr()) return updateLine(o, version);
  const u = repairOptionWords('update');
  if (o.upToDate) return u.summary;
  return o.latestVersion !== undefined && version !== undefined && version !== o.latestVersion
    ? t('labib.fix.versionTo', { from: iso(String(version)), to: iso(String(o.latestVersion)), when: u.when })
    : `${u.summary} ${u.when}`;
}

/** why the buttons are off ("One fix at a time…", "Only the team’s admins…") */
export function fixNoteWords(o: Pick<FixOffer, 'note' | 'running' | 'canFix'>): string | undefined {
  if (!isAr() || !o.note) return o.note;
  return t(o.running ? 'labib.fix.oneAtATime' : 'labib.fix.adminsOnly');
}

/**
 * A repair's notes in the window's language. The backend writes the one about a server with no room (its
 * `NO_ROOM_NOTE`) in the account's language, or in both while it doesn't know it: here it is said once.
 */
function noteWords(notes: readonly string[]): string[] {
  const noRoom = new Set([ACCOUNT_PAGES_EN['labib.fix.noRoom'], ACCOUNT_PAGES_AR['labib.fix.noRoom']]);
  return [...new Set(notes.map((n) => (noRoom.has(n) ? t('labib.fix.noRoom') : repairLineWords(n) ?? iso(n))))];
}

/** how the backend says a repair is done (labib/server computers.ts): in Arabic the app's own line says more */
const DONE_LINES: ReadonlySet<string> = new Set(['Done.', 'Your computer is on the newest version.']);

function resultWords(r: CloudRepair, now: number): string {
  if (r.state === 'failed') return r.message ? t('labib.fix.failedWhy', { why: repairLineWords(r.message)?.replace(/\.$/, '') ?? iso(r.message.replace(/\.$/, '')) }) : t('labib.fix.failedResult');
  if (r.state !== 'done') return '';
  if (r.message && !DONE_LINES.has(r.message)) return repairLineWords(r.message) ?? iso(r.message);
  if (r.kind === 'update') return r.toVersion ? t('labib.fix.updatedTo', { v: iso(String(r.toVersion)) }) : t('labib.fix.updatedNewest');
  const when = r.backup ? whenWords(r.backup.createdAt, now) : '';
  if (r.kind === 'reset') return t('labib.fix.resetTo', { when });
  return when ? t('labib.fix.rebuiltFrom', { when }) : t('labib.fix.rebuilt');
}

/** a repair's progress card: the headline, the step, the saved copy, the result and what's left */
export function repairCardWords(r: CloudRepair, now = Date.now()): RepairCard {
  const en = repairCard(r, now);
  if (!isAr()) return { ...en, notes: noteWords(en.notes) };
  const steps = repairSteps(r.kind);
  const i = steps.indexOf(r.state);
  const headline = r.state === 'done' ? t(`labib.fix.done.${r.kind}`) : r.state === 'failed' ? t(`labib.fix.failed.${r.kind}`) : t(`labib.fix.running.${r.kind}`);
  const step = en.tone === 'running'
    ? [t(`labib.fix.state.${r.state}`), i < 0 ? '' : t('labib.fix.step', { n: i + 1, total: steps.length })].filter(Boolean).join(' · ')
    : '';
  return {
    ...en, headline, step,
    backupLine: r.backup && r.kind !== 'update' ? t('labib.fix.backupLine', { when: whenWords(r.backup.createdAt, now) }) : '',
    notes: noteWords(en.notes),
    result: resultWords(r, now),
    after: en.after ? t('labib.fix.afterReset') : '',
  };
}
