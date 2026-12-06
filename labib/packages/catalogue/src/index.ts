/**
 * @labib/catalogue: Labib's catalogue (skills, starter agents and teams, in English and Arabic), its `@@@` reader,
 * the mapping to AppuBot's gateway, the "Hire a team" and new-agent pages' state, and the agent builder's draft. Pure:
 * no Node APIs. Read a folder with `@labib/catalogue/node`.
 */
export * from './types';
export * as limits from './limits';
export { CatalogueFormatError } from './errors';
export { parseEntry, parseIndex, idOk, pathOk, checkSkillContent } from './parse';
export { parseFaceLine, writeFaceLine, checkFace, faceToStyle, styleToFace, FaceLineError, DEFAULT_FACE, FACE_COLOURS, CHARACTER_LOOKS, type FaceStyle } from './face';
export { loadCatalogue, titleOf, descriptionOf, langFor, skillById, TOTAL_MAX, type Catalogue } from './catalogue';
export { composeSoul, mostlyArabic, sectionsIn, type SoulSeed } from './soul';
export { foldForSearch, hideKnownSecrets, looksSecret, sha256Hex } from './text';
export * from './mapping';
export { runHire, HireFailed, type GatewayCall, type HireMethod, type HirePlanInput, type Hired } from './run';
export * from './hire';
export { skillUsers, type SkillUser } from './uses';
export { parseWhen, writeWhen, cronOf, whenOfCron, lastDue, parseApp, writeApp, WhenLineError, type AppNeed } from './plan';
export { BUILT_FENCE, readBuilt, draftFromBuilt, builderInstructions, type BuiltAgent } from './builder';
