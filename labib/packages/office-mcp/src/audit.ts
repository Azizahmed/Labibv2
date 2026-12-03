/**
 * The Office manager's audit log: one JSON line for every office call, allowed or refused, with the arguments as the
 * manager would be allowed to see them (key-looking words hidden, long text cut). It is written by the host in the main
 * process, so no agent can leave a call out of it. `<the computer's own folder>/labib-office-audit.jsonl`: one log for the
 * person's one manager, whichever workspace is open, and each line says which one it was.
 */
import { appendFileSync } from 'node:fs';
import { join } from 'node:path';
import { officeStateDir } from './manager';
import { clip, redact } from './redact';
import type { OfficeCore } from './core';

export const AUDIT_FILE = 'labib-office-audit.jsonl';

export interface AuditLine {
  at: string;
  botId: string;
  threadId: string;
  /** the workspace open when the call ran (absent where the computer has no workspaces: the headless computer, tests) */
  workspace?: string;
  /** another workspace the call named (`workspace`): read there, or refused for not being open */
  target?: string;
  tool: string;
  /** `ok`, `refused: office_only`, `error: <why>`, or `refused: <why>` for a call the host would not run */
  outcome: string;
  args?: string;
}

export interface AuditWhere { workspace?: string; target?: string }

/**
 * One line of the audit. `known`: the secrets the computer knows (the Vault's values, agents' keys, tokens), hidden by
 * value wherever they appear; the arguments and the outcome (an error's words can quote what a call carried) both go
 * through the same redaction.
 */
export function auditLine(a: { botId: string; threadId: string }, tool: string, outcome: string, args?: unknown, where: AuditWhere = {}, known: readonly string[] = []): AuditLine {
  let shown: string | undefined;
  if (args !== undefined) {
    try { shown = clip(redact(JSON.stringify(args), known), 400); } catch { shown = undefined; }
  }
  return {
    at: new Date().toISOString(), botId: a.botId, threadId: a.threadId,
    ...(where.workspace ? { workspace: clip(where.workspace, 64) } : {}),
    ...(where.target && where.target !== where.workspace ? { target: clip(where.target, 64) } : {}),
    tool: clip(tool, 64), outcome: clip(redact(outcome, known), 300), ...(shown ? { args: shown } : {}),
  };
}

export function writeAudit(core: OfficeCore, line: AuditLine): void {
  core.log.info(`office ${line.tool} by ${line.botId}${line.workspace ? ` in ${line.workspace}` : ''}: ${line.outcome}`);
  try {
    appendFileSync(join(officeStateDir(core), AUDIT_FILE), `${JSON.stringify(line)}\n`, { mode: 0o600 });
  } catch (e) {
    core.log.warn('the office audit could not be written', e instanceof Error ? e.message : String(e));
  }
}
