/**
 * LABIB: the cloud computer's screen in the window's language (labib.ft.scr.*): the Computer tab's card
 * (`screenCard`), the full viewer's Watching / Take control pill (chat-core `controlPill`, `controlNote`) and its lines.
 * English is theirs word for word (but the control notes); a reason the computer or the link gave (an error) is shown as it came.
 */
import { getLocale, t, type ControlPill } from '@appubot/chat-core';
import { iso } from '@labib/ui/appWords';
import type { ScreenCard } from './screenView';

const CARD_TITLES: Record<string, string> = {
  'Can’t reach it': 'labib.ft.scr.cantReach',
  'Can’t reach its screen': 'labib.ft.scr.cantReachScreen',
  Live: 'labib.ft.scr.live',
  Paused: 'labib.ft.scr.paused',
  'Reconnecting…': 'labib.ft.scr.reconnecting',
  'Waking up…': 'labib.ft.scr.waking',
  'Connecting…': 'labib.ft.scr.connecting',
  Asleep: 'labib.ft.scr.asleep',
};

const LINES: Record<string, string> = {
  'It didn’t answer. Try again in a moment.': 'labib.ft.scr.noAnswer',
  'Its screen didn’t open.': 'labib.ft.scr.didntOpen',
  'Paused after a while without you, so it can sleep.': 'labib.ft.scr.pausedLine',
  'Wake it to watch its screen.': 'labib.ft.scr.asleepLine',
};

/** one of the screen's own lines in Arabic; anything else (a reason it was given) as it came */
export function screenLineWords(line: string, lang: string = getLocale()): string {
  if (lang !== 'ar') return line;
  const key = LINES[line];
  return key ? t(key) : line;
}

/** `screenCard`'s title and line in the window's language */
export function screenCardWords(card: ScreenCard, lang: string = getLocale()): ScreenCard {
  if (lang !== 'ar') return card;
  const key = CARD_TITLES[card.title];
  return { ...card, title: key ? t(key) : card.title, ...(card.line ? { line: screenLineWords(card.line, lang) } : {}) };
}

/** chat-core `controlPill` in the window's language (the person's name set apart) */
export function controlPillWords(pill: ControlPill, other: string | undefined, lang: string = getLocale()): ControlPill {
  if (lang !== 'ar') return pill;
  const label =
    pill.mode === 'mine'
      ? pill.countdown !== undefined ? t('labib.ft.scr.givingBack', { s: String(pill.countdown) }) : t('labib.ft.scr.inControl')
      : pill.mode === 'other' ? t('labib.ft.scr.hasControl', { name: iso(other ?? '', lang) }) : t('labib.ft.scr.watching');
  const action = pill.action
    ? { ...pill.action, label: t(pill.action.kind === 'keep' ? 'labib.ft.scr.keepControl' : pill.action.kind === 'give' ? 'labib.ft.scr.giveBack' : 'labib.ft.scr.takeControl') }
    : null;
  return { ...pill, label, action };
}

/**
 * chat-core `controlNote` in the window's language. LABIB: our own words in both languages: theirs say the bots wait
 * while a person has control, and agents don't use apps on the cloud computer's screen (2027-01-01).
 */
export function controlNoteWords(pill: ControlPill, en: string | null): string | null {
  if (en === null) return null;
  if (pill.mode === 'mine') return t(pill.countdown !== undefined ? 'labib.ft.scr.noteIdle' : 'labib.ft.scr.noteMine');
  return t('labib.ft.scr.noteOther');
}
