/**
 * A bot's Telegram profile picture: its Labib face as an SVG (the main process draws it to a JPEG, `CoreDeps.svgToJpeg`),
 * and the key that says when the picture would look different, so it is pushed once and again only after a change.
 * No React here: the main process imports it (through `@labib/avatar/core`).
 */
import { avatarForBot, type BotFaceInput } from './adapter';
import { writeLine } from './line';
import { styleSvg } from './render';

/** Bump when the drawing changes (the key then differs, and every Telegram bot gets the new picture once). */
const PHOTO_VERSION = 'lb2';

export interface TelegramPhoto {
  /** changes exactly when the picture would look different */
  key: string;
  /** the face, `px` pixels across, its background filling the square (Telegram crops a profile picture to a circle) */
  svg: string;
}

/** The picture for a bot, `px` pixels across. */
export function telegramPhoto(bot: BotFaceInput, px: number): TelegramPhoto {
  const face = avatarForBot(bot);
  const svg = styleSvg(face, { id: 'tg', state: 'idle', framed: true }).replace('width="100%" height="100%"', `width="${px}" height="${px}"`);
  return { key: `${PHOTO_VERSION}:${writeLine(face)}`, svg };
}
