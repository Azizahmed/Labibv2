/**
 * @labib/avatar: Labib's agent faces. A TypeScript port of the labib-avatar Rust crate (itself a port of the owner's
 * Fluffy Avatars kit from AgenticOS, Apache 2.0; see NOTICE), held to the Rust output by fixtures.
 *
 * - catalog: characters, shapes, expressions, colours, states.
 * - style: a saved style and its rules (`parseStyle`, `lenient`).
 * - derive: the face an agent has before anybody picks one (`derivedStyle`).
 * - render: the face as SVG markup (`fluffySvg`, `styleSvg`).
 * - live: which state a face shows, from what the app knows.
 * - pick: curated faces and "Surprise me".
 * - line: a face on one catalogue line.
 * - studio: what the studio's pickers do to a draft.
 * - adapter: `avatarForBot`, the face an AppuBot bot wears.
 * - LabibAvatar: the React element (it imports avatar.css, the motion).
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
export { CURATED, DARK_GRAY, DEFAULT_FACE, PAGE_SWATCHES, curatedStyles, surprise, surpriseRandom, swatchOf, withColour, withShape } from './pick';
export { parseFaceLine, parseLine, writeFaceLine, writeLine, type LineResult } from './line';
export * as studio from './studio';
export { avatarForBot, type BotFaceInput } from './adapter';
export { LabibAvatar, type LabibAvatarProps } from './LabibAvatar';
