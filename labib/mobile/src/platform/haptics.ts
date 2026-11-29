/**
 * The phone's small taps under a finger, where they help: a tick on a task, a choice picked, a send, an approval
 * answered, something that failed. Never a must: a phone without them (or with them off) just stays still.
 */
import * as Haptics from 'expo-haptics';

const quiet = (p: Promise<void>) => { p.catch(() => undefined); };

export const haptics = {
  /** a light tap: a tick, a chip, a toggle */
  tick: () => quiet(Haptics.selectionAsync()),
  /** a firmer one: send, a button that acts */
  press: () => quiet(Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light)),
  /** it worked (paired, allowed, sent a form) */
  success: () => quiet(Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success)),
  /** it didn't */
  error: () => quiet(Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error)),
};
