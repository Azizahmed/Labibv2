/**
 * Stands in for zod in this project alone, which doesn't install it (tsconfig.json `paths`). The licences page reads the
 * list of speech models in packages/protocol/src/voiceModels.ts, and that file also declares, with zod, which ids are valid.
 * Nothing on the site checks an id, so here a declaration is its type and nothing more. A new kind of declaration there
 * fails the site's type check: add it here.
 */
interface Declared<T> { min(n: number): Declared<T>; max(n: number): Declared<T>; readonly is?: T }
const declared: Declared<never> = { min: () => declared, max: () => declared };

export const z = {
  enum: <const T extends readonly string[]>(_ids: T) => declared as Declared<T[number]>,
  string: () => declared as Declared<string>,
};
export declare namespace z {
  type Of<S> = S extends Declared<infer T> ? T : never;
  export { type Of as infer };
}
