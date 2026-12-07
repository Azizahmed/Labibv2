// LABIB: the computer picker's dot on the rail (the owner, wave 2 item 8). It was a blue dot always there, put in only
// so the round button read as a switch (2026-11-27); it said nothing about the computer. It is now the computer's
// status: green while the computer on screen is running and this window is connected to it, gray otherwise. The
// "it's a switch" hint moved into words, in the button's hover label under the status.
import { t } from '@appubot/chat-core';

/** The dot's state: `on` (green) only while connected to the computer on screen. */
export type ComputerDot = 'on' | 'off';

/**
 * From the window's connection to the computer on screen (`useStore.conn`: this computer's core, or the cloud
 * computer's while it is on screen). A cloud computer that is asleep, waking, on hold or out of reach is not
 * connected, so it is `off`.
 */
export const computerDot = (conn: string): ComputerDot => (conn === 'connected' ? 'on' : 'off');

/** The words for the dot: whether the computer is running and connected, and that the button switches computers. */
export function computerDotWords(dot: ComputerDot): { state: string; hint: string } {
  return { state: t(dot === 'on' ? 'labib.app.computer.on' : 'labib.app.computer.off'), hint: t('labib.app.computer.switchHint') };
}

/** The dot's colour: the app's green while `on`, a quiet gray otherwise. */
export const DOT_CLASS: Record<ComputerDot, string> = { on: 'bg-success', off: 'bg-muted' };
