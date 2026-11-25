/**
 * The Office manager's audit log: one JSON line for every office call, allowed or refused, with the arguments as the
 * manager would be allowed to see them (key-looking words hidden, long text cut). It is written by the host in the main
 * process, so no agent can leave a call out of it. `<data folder>/labib-office-audit.jsonl`.
 */
import { appendFileSync } from 'node:fs';
import { join } from 'node:path';
import { clip, redact } from './redact';
import type { OfficeCore } from './core';

export const AUDIT_FILE = 'labib-office-audit.jsonl';

export interface AuditLine {
  at: string;
  botId: string;
  threadId: string;
  tool: string;
  /** `ok`, `refused: office_only`, `error: <why>`, or `refused: <why>` for a call the host would not run */
  outcome: string;
  args?: string;
}

export function auditLine(a: { botId: string; threadId: string }, tool: string, outcome: string, args?: unknown): AuditLine {
  let shown: string | undefined;
  if (args !== undefined) {
    try { shown = clip(redact(JSON.stringify(args)), 400); } catch { shown = undefined; }
  }
  return { at: new Date().toISOString(), botId: a.botId, threadId: a.threadId, tool: clip(tool, 64), outcome: clip(outcome, 300), ...(shown ? { args: shown } : {}) };
}

export function writeAudit(core: OfficeCore, line: AuditLine): void {
  core.log.info(`office ${line.tool} by ${line.botId}: ${line.outcome}`);
  try {
    appendFileSync(join(core.paths.dataDir, AUDIT_FILE), `${JSON.stringify(line)}\n`, { mode: 0o600 });
  } catch (e) {
    core.log.warn('the office audit could not be written', e instanceof Error ? e.message : String(e));
  }
}
