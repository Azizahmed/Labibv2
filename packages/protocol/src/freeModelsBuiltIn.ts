/**
 * LABIB: OpenCode's free models a chat starts on while the owner's choice (`setFreeModelChoices`) hasn't been read: best
 * first. `node scripts/free-models.mjs` writes the owner's latest choice here before a release, so keep one id a line.
 *
 * 2026-12-28: Muse Ember 1.1 Free, in place of Big Pickle (the owner: "very weak"), then DeepSeek V4.1 Flash, seen
 * answering through Labib since 2026-11-17. Big Pickle stays last: it has been there the longest.
 */
export const FREE_MODELS_PREFERRED: readonly string[] = [
  'opencode/muse-ember-1.1-free',
  'opencode/deepseek-v4.1-flash-free',
  'opencode/big-pickle',
];
