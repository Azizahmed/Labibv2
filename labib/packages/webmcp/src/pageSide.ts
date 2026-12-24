/** The parts of this package that run in or beside a page, without the host (labib/extension's background uses these alone). */
export { pageTools, type OutlineItem, type PageRead, type PageOp, type OpAnswer, type SecretKind, type ElementLook } from './outline';
export { runAction, type PageDriver, type PageAction, type ActOutcome } from './act';
export { parseKey, sendsByKey, type KeyPress } from './keys';
export { redactUrl, isSecretName } from './redact';
export { readTools, type PageTool } from './registry';
export { siteOf } from './permissions';
export type { CallOutcome } from './host';
