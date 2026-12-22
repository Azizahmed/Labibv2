/**
 * What the desktop calls the paid computer. The hosted machine is "your AppuBot computer" in sentences; short UI names
 * it "Sarthak’s Cloud Computer" and a team's "Acme Cloud Computer" with a cloud icon (chat-core `computerDisplayName`,
 * both apps and the backend; the owner's call, 2026-11-06), beside this Mac by its own name ("Sarthak’s MacBook Pro",
 * lib/macName.ts), described in sentences as "Acme's AppuBot computer". Internal code names (`cloud*`,
 * `cloudAccount.*`) stay. The desktop's own words live here; the ones both apps show are in chat-core's `cloud.ts`.
 */
import { CLOUD_ENDED_KEEP_DAYS, CLOUD_KEEP_DAYS, t } from '@appubot/chat-core';
// LABIB: the sentences below in the interface's language, dates and day counts through Labib's words
import { dateWords, keepDaysWords, teamComputerWords } from '@labib/ui/accountPages';

export const COMPUTER_NAME = 'Labib computer';
export const YOUR_COMPUTER = `your ${COMPUTER_NAME}`;
/** "Your AppuBot computer" at the start of a sentence */
export const YOUR_COMPUTER_CAP = `Your ${COMPUTER_NAME}`;

/** "Acme’s AppuBot computer" */
export function teamComputerLong(teamName: string | undefined): string {
  return teamComputerWords(teamName); // LABIB: in the interface's language
}

/**
 * a payment on hold: the stopped computer is kept a day, then deleted (`until`: that day, when the backend said it).
 * LABIB: `back`: Labib has a home (docs/HOME-DESIGN.md), so the agents come back to their computer and nothing is lost
 */
export function onHoldText(until?: number, now = Date.now(), back = false): string {
  if (back) return until ? t('labib.acct.home.onHold', { date: dateWords(until, now) }) : t('labib.acct.home.onHoldFor', { days: keepDaysWords(CLOUD_KEEP_DAYS) }); // LABIB
  // LABIB: in the interface's language
  return until ? t('labib.acct.onHold.until', { date: dateWords(until, now) }) : t('labib.acct.onHold.for', { days: keepDaysWords(CLOUD_KEEP_DAYS) });
}

/** the plan has ended: "Your Pro plan has ended…" (the plan's name when known); the stopped computer is kept a day, then deleted */
export function exportOnlyText(planName?: string, until?: number, now = Date.now(), back = false): string {
  // LABIB: in the interface's language
  const lead = planName ? t('labib.acct.ended.lead', { plan: planName }) : t('labib.acct.ended.leadNoName');
  if (back) return `${lead} ${until ? t('labib.acct.home.ended', { date: dateWords(until, now) }) : t('labib.acct.home.endedFor', { days: keepDaysWords(CLOUD_ENDED_KEEP_DAYS) })}`; // LABIB
  return `${lead} ${until ? t('labib.acct.ended.until', { date: dateWords(until, now) }) : t('labib.acct.ended.for', { days: keepDaysWords(CLOUD_ENDED_KEEP_DAYS) })}`;
}

export const SOLD_OUT_TEXT = `New ${COMPUTER_NAME}s are sold out for now. We’re adding room: check back soon.`;
