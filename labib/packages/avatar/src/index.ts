/**
 * @labib/avatar: Labib's agent faces. A TypeScript port of the labib-avatar Rust crate (itself a port of the owner's
 * Fluffy Avatars kit from AgenticOS, Apache 2.0; see NOTICE), held to the Rust output by fixtures.
 *
 * - catalog: characters, shapes, expressions, colours, states.
 * - style: a saved style and its rules (`parseStyle`, `lenient`).
 *   `portraitFor`: the character an agent has before anybody picks one. `wornStyle`: an older face as one of the twenty.
 * - derive: the kit's own derived face (the fixtures').
 * - render: the face as SVG markup (`styleSvg`); portrait: the owner's characters, their pictures in portraitArt.
 * - live: which state a face shows, from what the app knows.
 * - pick: curated faces and "Surprise me".
 * - line: a face on one catalogue line.
 * - studio: what the studio's pickers do to a draft.
 * - adapter: `avatarForBot`, the face an AppuBot bot wears.
 * - telegram: the bot's Telegram profile picture.
 * - core: all of the above without React (`@labib/avatar/core`, what the main process and the protocol import).
 * - LabibAvatar: the React element (it imports avatar.css, the motion).
 */
export * from './core';
export { LabibAvatar, type LabibAvatarProps } from './LabibAvatar';
