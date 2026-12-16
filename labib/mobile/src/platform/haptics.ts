/**
 * Haptics / vibration disabled app-wide per user preference: all taps stay quiet with zero vibration.
 */
const noop = () => {};

export const haptics = {
  tick: noop,
  press: noop,
  success: noop,
  error: noop,
};
