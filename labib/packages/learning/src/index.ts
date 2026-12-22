/**
 * @labib/learning: a bot learns from how its conversations go, on its own, visibly and reversibly.
 *  - signals.ts: corrections, stated preferences, unhappy reactions, rewordings, recoveries, repeats (English, Arabic)
 *  - limits.ts: quiet before reflecting, a cool-down per chat, a daily budget
 *  - corrections.ts: how often the bot is corrected, counted from the chats themselves
 *  - reflect.ts: the short prompt, its reply as lessons, the dedupe against the memory
 *  - secrets.ts: nothing secret is ever learned
 *  - runner.ts: one prompt on the bot's agent in a session of its own, no tools
 *  - store.ts: the switches and the lessons (`learning.json`): kept, waiting for the person's yes, or turned down
 *  - host.ts: the main process's side (`CoreDeps.learning`), `learning.*`
 */
export { createLearningHost, defaultLearn, learnedPart, viewOf, REFLECT_TIMEOUT_MS, type LearningCore, type LearningHostApi, type LearningOptions } from './host';
export { WEEKS, WEEK_MS, byWeek, countRequests, type CorrectionWeek, type CountedMessage, type CountedRequest } from './corrections';
export { DEFAULT_LIMITS, Pending, dayOf, emptyBudget, mayReflect, recordReflection, type BudgetState, type Limits, type Verdict } from './limits';
export { LESSONS_MAX, LESSON_MAX, MARK, QUOTE_MAX, alreadyKnown, keepLessons, lessonText, memoryEntries, parseReflection, reflectionPrompt, skillBody, trueQuote, windowText, type Lesson, type ReflectionInput } from './reflect';
export { SECRET_MARK, hasSecret, hideSecrets, secretIn, secretInSteps } from './secrets';
export { SIGNAL_KINDS, SIGNAL_WORDS, isCorrection, isNegativeReaction, repeatOf, sameRequest, textSignals, turnSignals, type MessageView, type Signal, type SignalKind } from './signals';
export { cheapModel, sidePrompt, type SideAnswer, type SideCore, type SideRequest } from './runner';
export { LEARNING_FILE, LearningStore, type LearnedItem, type LearningData, type SkillText } from './store';
export { containment, fold, similarity, words } from './text';
