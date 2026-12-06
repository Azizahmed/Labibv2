/**
 * The Office manager's audit log: one JSON line for every office call, allowed or refused, with the arguments as the
 * manager would be allowed to see them (key-looking words hidden, long text cut). It is written by the host in the main
 * process, so no agent can leave a call out of it. `<the computer's own folder>/labib-office-audit.jsonl`: one log for the
 * person's one manager, whichever workspace is open, and each line says which one it was.
 */
import { appendFileSync, chmodSync, existsSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { gunzipSync, gzipSync } from 'node:zlib';
import { officeStateDir } from './manager';
import { clip, redact } from './redact';
import type { OfficeCore } from './core';

export const AUDIT_FILE = 'labib-office-audit.jsonl';
/** Rotate the audit log once it reaches 5 MB, keeping at most 10 gzipped archives (`.1.gz` … `.10.gz`). */
export const AUDIT_MAX_BYTES = 5 * 1024 * 1024;
export const AUDIT_MAX_ROTATED = 10;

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

/**
 * Rotate `file` atomically to `<file>.1.gz` … `<file>.<maxFiles>.gz` (mode 0600) once it exceeds `maxBytes`,
 * dropping anything beyond `maxFiles`.
 */
export function rotateAuditFile(file: string, maxBytes = AUDIT_MAX_BYTES, maxFiles = AUDIT_MAX_ROTATED): boolean {
  if (!existsSync(file)) return false;
  let size = 0;
  try { size = statSync(file).size; } catch { return false; }
  if (size <= maxBytes) return false;
  // Drop oldest archive past cap, then shift .<n>.gz -> .<n+1>.gz from oldest down
  try { rmSync(`${file}.${maxFiles}.gz`, { force: true }); } catch { /* ignore */ }
  for (let i = maxFiles - 1; i >= 1; i--) {
    const src = `${file}.${i}.gz`;
    if (existsSync(src)) renameSync(src, `${file}.${i + 1}.gz`);
  }
  const gz = gzipSync(readFileSync(file));
  const tmp = `${file}.1.gz.${process.pid}.tmp`;
  writeFileSync(tmp, gz, { mode: 0o600 });
  renameSync(tmp, `${file}.1.gz`);
  try { chmodSync(`${file}.1.gz`, 0o600); } catch { /* not every fs keeps modes */ }
  rmSync(file, { force: true });
  return true;
}

/** Read lines from the active audit file and (optionally) rotated `.gz` archives, oldest first. */
export function readAudit(file: string, { includeRotated = false, maxFiles = AUDIT_MAX_ROTATED } = {}): AuditLine[] {
  const parse = (text: string): AuditLine[] => text.split('\n').filter(Boolean).flatMap((l) => {
    try { return [JSON.parse(l) as AuditLine]; } catch { return []; }
  });
  const out: AuditLine[] = [];
  if (includeRotated) {
    for (let i = maxFiles; i >= 1; i--) {
      const gz = `${file}.${i}.gz`;
      if (!existsSync(gz)) continue;
      try { out.push(...parse(gunzipSync(readFileSync(gz)).toString('utf8'))); } catch { /* ignore */ }
    }
  }
  if (existsSync(file)) {
    try { out.push(...parse(readFileSync(file, 'utf8'))); } catch { /* ignore */ }
  }
  return out;
}

export function writeAudit(core: OfficeCore, line: AuditLine): void {
  core.log.info(`office ${line.tool} by ${line.botId}${line.workspace ? ` in ${line.workspace}` : ''}: ${line.outcome}`);
  try {
    const file = join(officeStateDir(core), AUDIT_FILE);
    rotateAuditFile(file);
    appendFileSync(file, `${JSON.stringify(line)}\n`, { mode: 0o600 });
  } catch (e) {
    core.log.warn('the office audit could not be written', e instanceof Error ? e.message : String(e));
  }
}
