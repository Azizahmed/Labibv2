/**
 * LABIB: what transferPlan.ts says in English, in the interface's language, for Settings › Transfer and the cloud
 * computer's welcome (features/cloud/CloudWelcome.tsx) alike. English is transferPlan's own words, unchanged; in
 * Arabic each is said by its `labib.app.cw.*` / `labib.app.tr.*` key, names and sizes kept whole.
 */
import { bytes, getLocale } from '@appubot/chat-core';
import type { ExportableBot } from '@appubot/protocol';
import { iso, listWords } from '@labib/ui/appWords';
import { machinePhrase } from '@labib/ui/onboarding';
import { t, tn } from '../../lib/i18n';
import { MACHINE } from '../../lib/platform';
import { computerPhrase } from '../cloud/thisComputer';
import { STEP_WORDS, groupPlanText, summaryText, trimmedText, type BotPick, type GroupPlanItem, type ItemState, type ItemStep, type PlanItem } from './transferPlan';

export type Counted = 'skill' | 'file' | 'routine' | 'chat' | 'bot' | 'group' | 'sharedSkill' | 'thread' | 'message' | 'folder';
/** "3 skills" / «3 مهارات» */
export const plural = (n: number, kind: Counted): string => tn(`labib.app.count.${kind}`, n);
/** "47 KB", kept in its own order in right to left */
export const size = (n: number): string => iso(bytes(n) || '0 B');

const ar = (): boolean => getLocale() === 'ar';
const thisMachine = (): string => machinePhrase('this', MACHINE);
/** transferPlan's `mb`: "203 MB", "1.2 GB" */
const mbOf = (n: number): string => (n >= 1024 ** 3 ? `${(n / 1024 ** 3).toFixed(1)} GB` : `${Math.max(1, Math.round(n / 1024 ** 2))} MB`);

/** why a part of a bot stays behind for its size (transferPlan `trimmedText`); `target`: the computer, as said here */
export function trimmedWords(item: ExportableBot, pick: BotPick, limit: number, target: string): string | null {
  if (!ar()) return trimmedText(item, pick, limit, { target, machine: MACHINE });
  const off = (pick.trimmed ?? []).filter((p) => !pick.include[p]);
  if (!off.length) return null;
  const words = off.map((p) => t(p === 'chats' ? 'labib.app.cw.chatHistory' : 'labib.app.cw.filesSize', { size: iso(mbOf(item[p].bytes)) }));
  const what = words.length === 1 ? words[0]! : t('labib.app.cw.and', { a: words[0]!, b: words[1]! });
  const key = off.length === 1 && off[0] === 'chats' ? 'labib.app.cw.trimmed' : 'labib.app.cw.trimmedMany';
  return t(key, { what, this: thisMachine(), name: iso(item.bot.name), target, size: iso(mbOf(limit)) });
}

/** a group the run can't make (transferPlan's `held`) */
export function heldWords(text: string): string {
  if (!ar()) return text;
  if (text === 'It has no bots to bring.') return t('labib.app.cw.noBots');
  const m = /^None of its bots will be there: bring (.+) with it\.$/.exec(text);
  return m ? t('labib.app.cw.noneThere', { names: listWords(m[1]!.split(/, | or /), 'or') }) : text;
}

/** a reason the run can't start yet (transferPlan's `problems`) */
export function problemWords(text: string): string {
  if (!ar()) return text;
  if (text === 'Skills live in bots there: pick a bot to bring, or give them to the bots already there.') return t('labib.app.cw.skillsNeedBot');
  const m = /^(.+) is too big to send at once \((.+), (.+) at most\): leave out its (\w+)\.$/.exec(text);
  return m ? t('labib.app.cw.tooBig', { name: iso(m[1]!), size: iso(m[2]!), limit: iso(m[3]!), part: t(`labib.app.cw.part.${m[4]}`) }) : text;
}

/** the end of a run (transferPlan `summaryText`: "3 bots came over, 1 skipped") */
export function summaryWords(items: PlanItem[], states: Record<string, ItemState | undefined>): string {
  if (!ar()) return summaryText(items, states);
  let came = 0, skipped = 0, failed = 0, groups = 0, skillsDone = false;
  for (const i of items) {
    const st = states[i.key];
    if (i.kind === 'skills') { skillsDone = st?.status === 'done'; if (st?.status === 'failed') failed++; continue; }
    if (i.kind === 'group') { if (st?.status === 'done') groups++; else if (st?.status === 'failed') failed++; continue; }
    if (st?.status === 'done') came++;
    else if (st?.status === 'skipped') skipped++;
    else if (st?.status === 'failed') failed++;
  }
  const parts = [groups ? t('labib.app.cw.cameOverGroups', { bots: plural(came, 'bot'), groups: plural(groups, 'group') }) : tn('labib.app.cw.cameOver', came)];
  if (skillsDone) parts.push(t('labib.app.cw.skillsAdded'));
  if (skipped) parts.push(t('labib.app.cw.skippedN', { n: skipped }));
  if (failed) parts.push(t('labib.app.cw.failedN', { n: failed }));
  return parts.join('، ');
}

/** what a group brings, before it runs (transferPlan `groupPlanText`); `target`: the computer, as said here */
export function groupPlanWords(item: GroupPlanItem, target: string): string {
  if (!ar()) return groupPlanText(item, target);
  const lead = item.members.find((m) => m.macBotId === item.leadMacId);
  const names = listWords(item.members.map((m) => m.name));
  const key = lead ? (item.setup ? 'withLeadModel' : 'withLead') : item.setup ? 'withModel' : 'with';
  const parts = [t(`labib.app.tr.${key}`, { names, lead: lead ? iso(lead.name) : '' })];
  parts.push(item.room ? t('labib.app.tr.roomComes') : t('labib.app.tr.roomStays', { target }));
  if (item.missing.length) parts.push(t(item.missing.length === 1 ? 'labib.app.tr.missingOne' : 'labib.app.tr.missingMany', { names: listWords(item.missing) }));
  return parts.join(' ');
}

/** a step of a run (transferPlan `STEP_WORDS`) */
export function stepWords(step: ItemStep): string {
  return ar() ? t(`labib.app.tr.step.${step}`) : STEP_WORDS[step];
}

/** the computer on screen in a sentence of Labib's strings: `target` mid-sentence, `Target` at its start */
export function placeWords(c: { name: string; cap: string; remote: boolean; of: string }): { target: string; Target: string } {
  const target = computerPhrase(c);
  return { target, Target: ar() ? target : c.cap };
}
