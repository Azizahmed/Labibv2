/**
 * LABIB: what OpenCode has stored a sign-in for, read from its own files: `credential` in `opencode.db` (2.x), before it
 * the names in `auth.json`. Its `auth list` starts a server to answer, so it can be slow or say nothing; this is the
 * same fact on disk. Only the providers' names and the account's email (masked) are read, never a token or key.
 */
import { existsSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import type { DatabaseSync } from 'node:sqlite';
import { loadSqlite, openAgentDb, returnSideFiles } from './agentDb';

export interface OpenCodeStored {
  /** the plans signed in to, as OpenCode's own list names them */
  names: string[];
  /** the OpenCode account's email, not masked yet */
  email?: string;
}

const NAMES: Readonly<Record<string, string>> = {
  opencode: 'OpenCode', 'opencode-go': 'OpenCode Go', openai: 'OpenAI', 'github-copilot': 'GitHub Copilot', xai: 'xAI', anthropic: 'Anthropic',
};
const nameOf = (id: string): string => NAMES[id] ?? id.replace(/[-_]+/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());

/** OpenCode's data folder for a process with this environment (2.6.7: `$XDG_DATA_HOME/opencode`, on every system) */
export const openCodeDataDir = (env: NodeJS.ProcessEnv): string =>
  join(env.XDG_DATA_HOME || join((process.platform === 'win32' ? env.USERPROFILE : env.HOME) || homedir(), '.local', 'share'), 'opencode');

/** What is stored there; undefined when it can't be told (a locked or unreadable file). */
export function readOpenCodeStore(env: NodeJS.ProcessEnv): OpenCodeStored | undefined {
  const dir = openCodeDataDir(env);
  const file = env.OPENCODE_DB || 'opencode.db';
  const path = resolve(dir, file);
  if (file !== ':memory:' && existsSync(path)) {
    if (!loadSqlite()) return { names: [] }; // no SQLite here: OpenCode's own list decides
    let db: DatabaseSync | undefined;
    try {
      db = openAgentDb(path, { readOnly: true, timeout: 500 });
      if (db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'credential'").get()) {
        // an MCP server's sign-in is kept here too (`mcp_…`)
        const rows = db.prepare(`SELECT integration_id AS id, CASE WHEN json_valid(value) THEN json_extract(value, '$.metadata.email') END AS email
          FROM credential WHERE substr(integration_id, 1, 4) <> 'mcp_' ORDER BY active DESC, time_created DESC`).all();
        const email = rows.find((r) => r.id === 'opencode' && typeof r.email === 'string')?.email;
        return { names: [...new Set(rows.map((r) => nameOf(String(r.id))))], ...(typeof email === 'string' ? { email } : {}) };
      }
    } catch {
      return undefined;
    } finally {
      try { db?.close(); } catch { /* closed */ }
      returnSideFiles(path);
    }
  }
  const legacy = join(dir, 'auth.json');
  if (!existsSync(legacy)) return { names: [] };
  try {
    return { names: Object.keys(JSON.parse(readFileSync(legacy, 'utf8')) as object).map(nameOf) };
  } catch {
    return undefined;
  }
}
