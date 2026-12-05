/** The Marketplace's Agents and Skills sections: the model (pure) and the bundled catalogue they read. */
export * from './model';
export { bundledCatalogue } from '../catalogueData';
export type { FaceLine, Lang } from '@labib/catalogue';
export type { SkillUser } from '@labib/catalogue';
/** A routine's schedule and an app's name in the person's words, as the hire page's library cards say them. */
export { appLabel, whenText } from '../library/words';
