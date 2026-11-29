/**
 * @labib/learning: a bot learns from how its conversations go, on its own, visibly and reversibly.
 *  - signals.ts: corrections, stated preferences, unhappy reactions, rewordings, recoveries, repeats (English, Arabic)
 *  - limits.ts: quiet before reflecting, a cool-down per chat, a daily budget
 *  - reflect.ts: the short prompt, its reply as lessons, the dedupe against the memory
 *  - secrets.ts: nothing secret is ever learned
 *  - runner.ts: one prompt on the bot's agent in a session of its own, no tools
 *  - host.ts: the main process's side (`CoreDeps.learning`), `learning.*`
 */
export { createLearningHost, defaultLearn, learnedPart, viewOf, REFLECT_TIMEOUT_MS, type LearningCore, type LearningHostApi, type LearningOptions } from './host';
export { DEFAULT_LIMITS, Pending, dayOf, emptyBudget, mayReflect, recordReflection, type BudgetState, type Limits, type Verdict } from './limits';
export { LESSONS_MAX, LESSON_MAX, MARK, alreadyKnown, keepLessons, lessonText, memoryEntries, parseReflection, reflectionPrompt, skillBody, windowText, type Lesson, type ReflectionInput } from './reflect';
export { SECRET_MARK, hasSecret, hideSecrets, secretIn } from './secrets';
export { SIGNAL_KINDS, SIGNAL_WORDS, isNegativeReaction, repeatOf, sameRequest, textSignals, turnSignals, type MessageView, type Signal, type SignalKind } from './signals';
export { cheapModel, sidePrompt, type SideAnswer, type SideCore, type SideRequest } from './runner';
export { LEARNING_FILE, LearningStore, type LearnedItem, type LearningData } from './store';
export { containment, fold, similarity, words } from './text';
