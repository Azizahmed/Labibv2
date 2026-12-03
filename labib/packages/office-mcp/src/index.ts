/**
 * @labib/office-mcp: the Office manager (docs/PLAN.md, phase 4; docs/contracts/office-manager.md).
 *  - the host the main process runs (`createOfficeHost`): the built-in bot, each tool, the audit.
 * The core's side is small and marked `// LABIB:` (docs/UPSTREAM.md): `agent.office` refuses every bot but the manager.
 */
export * from './spec';
export { createOfficeHost, defaultCatalogueDir, defaultServerPath, type OfficeHostApi, type OfficeHostOptions } from './host';
export { ensureManager, MANAGER_FILE, MANAGER_NAME, managerInstructions, officeLang, officeStateDir, SET_ASIDE_SUFFIX } from './manager';
export { AUDIT_FILE, type AuditLine } from './audit';
export { fileView, type OfficeWorkspaceItem, type OfficeWorkspaces, type ReadView } from './workspaces';
export { redact, fence, DATA_NOTE, SECRET_HIDDEN } from './redact';
export { SETTING_KEYS } from './settings';
export type { OfficeCore, CallerContext } from './core';
