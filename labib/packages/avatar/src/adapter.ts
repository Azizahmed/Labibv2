/**
 * AppuBot's bots carry a `color` and a `shape` of their own; Labib's faces replace them. This is the one place that
 * says which face a bot wears: its saved style, else the one derived from its id, so a bot without a Labib style
 * (any bot made before Labib) still gets a face.
 */
import { parseHex } from './colour';
import { derivedStyle, nearestSlot } from './derive';
import { lenient, type AvatarStyle } from './style';

export interface BotFaceInput {
  /** The bot's id: it is made once, when the bot is, so the derived face never changes with a rename. */
  id: string;
  /**
   * The bot's AppuBot colour (`#rrggbb`). Given, a derived face is a shape in the hue nearest to it (the plan's
   * "convert the old values through derive"); omit it to let the id alone choose, which also gives the named
   * characters. Anything that is not `#rrggbb` is ignored.
   */
  color?: string | null;
  /** The saved Labib style (an {@link AvatarStyle} or the wire form with `eye_size`), as read from the store. */
  avatarStyle?: unknown;
}

/** The face a bot wears: its saved style when it keeps the rules, else derived from its id (and colour, if any). */
export function avatarForBot(bot: BotFaceInput): AvatarStyle {
  const saved = bot.avatarStyle == null ? null : lenient(bot.avatarStyle);
  if (saved) return saved;
  const rgb = typeof bot.color === 'string' ? parseHex(bot.color.trim()) : null;
  return derivedStyle(bot.id, rgb === null ? null : nearestSlot(rgb));
}
