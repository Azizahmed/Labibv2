/**
 * Everything of @labib/avatar that needs no React and no CSS: what the main process (the Telegram picture) and the
 * protocol (a saved style's rules) import. `@labib/avatar` adds the React element on top of this.
 */
export * from './catalog';
export * from './style';
export { hash, colourForSlot, nearestSlot, derivedStyle } from './derive';
export {
  body, bodyDefs, bodyPath, clampEyeSize, eyeFilter, eyeMarkup, eyeShape, eyes, faceEyes, fluffySvg, resolveStyle, safeId,
  stateColour, stateFace, styleSvg, overlay,
  type Body, type Eye, type EyeShape, type FluffyOptions, type ResolvedAvatar,
} from './render';
export { desaturate, hex, parseHex, shade } from './colour';
export { LIVE_IDLE, live, type Activity, type Live, type TurnPhase } from './live';
export { CURATED, DARK_GRAY, DEFAULT_FACE, KIT_DEFAULT_FACE, PAGE_SWATCHES, curatedStyles, surprise, surpriseRandom, swatchOf, withColour, withShape } from './pick';
export { parseFaceLine, parseLine, writeFaceLine, writeLine, type LineResult } from './line';
export * as studio from './studio';
export { APPUBOT_DEFAULT_COLOUR, avatarForBot, savedFace, type BotFaceInput } from './adapter';
export { portraitSvg } from './portrait';
export { telegramPhoto, type TelegramPhoto } from './telegram';
export { followName, genderOfName, genderOfPortrait, portraitsFor, suitName, type AgentGender } from './gender';
export { BACKDROP_WORDS, PORTRAIT_WORDS } from './words';
