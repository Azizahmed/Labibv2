/**
 * @labib/ui: Labib's pieces of the desktop window.
 *
 * - BotAvatar: the face a bot wears (apps/desktop's `components/ui/BotAvatar.tsx` re-exports it).
 * - FacePicker: the look picker (studio operations and "Surprise me").
 * - Hire a team: the gallery, the new-agent page and their host (`openHire`, `mountHire`).
 * - i18n: Labib's English and Arabic strings for `t()`.
 *
 * The sidebar's button imports `openHire` from `@labib/ui/hire` (the store alone), so the pages and the catalogue they
 * carry stay out of the window's first chunk.
 */
export { BotAvatar, activityOf, faceOf, type BotFace, type BotPresence, type FaceInput } from './BotAvatar';
export { FacePicker, pickShapeFor, wearsCharacter, wearsShape, type FacePickerProps } from './FacePicker';
export { closeHire, defaultEngine, getHireUi, openHire, showHirePage, subscribeHire, usableProviders, type HireBridge, type HirePage, type HireUi, type ProviderChoice } from './hireStore';
export { failureText, hireAgent, hireTeam, NoEngine } from './hireActions';
export { searchTeams, styleOfFace, teamCards, type MemberCard, type TeamCard } from './teams';
export { AR, EN, installTranslations } from './i18n';
export { mountHire } from './HireHost';
