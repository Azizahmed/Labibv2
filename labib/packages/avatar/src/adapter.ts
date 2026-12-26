/**
 * AppuBot's bots carry a `color` and a `shape` of their own; Labib's faces replace them. This is the one place that
 * says which face a bot wears: its saved style, else the one derived from its id, so a bot without a Labib style
 * (any bot made before Labib) still gets a face, and one that suits its name (gender.ts).
 */
import { parseHex } from './colour';
import { suitName } from './gender';
import { isPortrait } from './catalog';
import { lenient, parseStyle, portraitFor, type AvatarStyle } from './style';

/**
 * AppuBot's schema default for a bot's `color` (`BotSchema`): what a stored bot carries when nobody chose a colour. It is
 * AppuBot's orange, not a choice, so it is never turned into a background (every unchosen bot would stand on orange).
 */
export const APPUBOT_DEFAULT_COLOUR = '#ee7944';

export interface BotFaceInput {
  /** The bot's id: it is made once, when the bot is, so the derived face stays the same. */
  id: string;
  /** The bot's name: a derived face is a man's for a man's name and a woman's for a woman's. A face somebody saved is left alone. */
  name?: string | undefined;
  /**
   * The bot's AppuBot colour (`#rrggbb`). Given, a derived character stands on the background nearest to it; without it,
   * on its own. Anything that is not `#rrggbb` is ignored, and so is AppuBot's default orange ({@link APPUBOT_DEFAULT_COLOUR}).
   */
  color?: string | null;
  /** The saved Labib style (an {@link AvatarStyle} or the wire form with `eye_size`), as read from the store. */
  avatarStyle?: unknown;
}

/**
 * A saved style as an agent called `name` wears it: one of the characters stays exactly as it was picked; an older look,
 * which nobody picked a person for, becomes a character that suits the name. Null when the style can't be read.
 */
export function savedFace(saved: unknown, name: string | undefined): AvatarStyle | null {
  const face = lenient(saved);
  if (!face) return null;
  const before = parseStyle(saved);
  return before.ok && isPortrait(before.style.character) ? face : suitName(face, name);
}

/** The face a bot wears: its saved style when it keeps the rules, else derived from its id (and colour, if any). */
export function avatarForBot(bot: BotFaceInput): AvatarStyle {
  const saved = bot.avatarStyle == null ? null : savedFace(bot.avatarStyle, bot.name);
  if (saved) return saved;
  const chosen = typeof bot.color === 'string' ? bot.color.trim() : '';
  const rgb = chosen !== '' && chosen.toLowerCase() !== APPUBOT_DEFAULT_COLOUR ? parseHex(chosen) : null;
  return suitName(portraitFor(bot.id, rgb), bot.name);
}
