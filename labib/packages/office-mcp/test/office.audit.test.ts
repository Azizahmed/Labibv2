/**
 * The audit keeps no secret (Jadawel 1171 #62): the computer's known secrets (the Vault's values, agents' keys) are
 * hidden by value, not only key-shaped text, and a call's outcome goes through the same redaction as its arguments.
 */
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { gunzipSync } from 'node:zlib';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AUDIT_FILE } from '../src';
import { auditLine, readAudit, rotateAuditFile } from '../src/audit';
import { startOffice, type Office } from './harness';

/** a Vault value with no key's shape: only the by-value net can catch it */
const VAULT_VALUE = 'correct-horse-battery-staple-test-0000';
let o: Office;

beforeAll(async () => { o = await startOffice({ secrets: () => [VAULT_VALUE] }); });
afterAll(async () => { await o.stop(); });

describe('the Office manager’s audit', () => {
  it('hides a known secret in the arguments and in the outcome', async () => {
    const r = await o.core.services.office!.call(o.manager, 'office_conversations', { bot: `someone ${VAULT_VALUE}` });
    expect(r.isError).toBe(true);
    const line = o.audit().at(-1)!;
    expect(line.tool).toBe('office_conversations');
    expect(line.outcome).toMatch(/^error: /);
    const file = readFileSync(join(o.root, 'data', AUDIT_FILE), 'utf8');
    expect(file).not.toContain(VAULT_VALUE);
    expect(line.args).toContain('<redacted>');
  });

  it('hides key-shaped text in the outcome too', () => {
    const line = auditLine({ botId: 'b', threadId: 't' }, 'office_message', 'error: the reply quoted sk-test-0000-FAKE-KEY-NOT-REAL-0000', { text: 'hi' });
    expect(line.outcome).not.toContain('sk-test-0000-FAKE-KEY-NOT-REAL-0000');
    expect(line.outcome).toContain('<hidden: looks like a key>');
  });

  it('rotates audit log to gzipped 0600 archives when over cap and retains at most 10', () => {
    const dir = mkdtempSync(join(tmpdir(), 'office-audit-rot-'));
    try {
      const file = join(dir, AUDIT_FILE);
      for (let round = 1; round <= 12; round++) {
        const line = auditLine({ botId: 'b', threadId: `t${round}` }, 'office_test', 'ok', { pad: 'x'.repeat(200) });
        writeFileSync(file, `${JSON.stringify(line)}\n`, { mode: 0o600 });
        expect(rotateAuditFile(file, 100, 10)).toBe(true);
      }
      // Latest write stays in active file
      const finalLine = auditLine({ botId: 'b', threadId: 't_final' }, 'office_test', 'ok');
      writeFileSync(file, `${JSON.stringify(finalLine)}\n`, { mode: 0o600 });

      expect(existsSync(`${file}.1.gz`)).toBe(true);
      expect(existsSync(`${file}.10.gz`)).toBe(true);
      expect(existsSync(`${file}.11.gz`)).toBe(false);
      expect(statSync(`${file}.1.gz`).mode & 0o777).toBe(0o600);
      expect(gunzipSync(readFileSync(`${file}.1.gz`)).toString('utf8')).toContain('t12');
      expect(gunzipSync(readFileSync(`${file}.10.gz`)).toString('utf8')).toContain('t3');

      const all = readAudit(file, { includeRotated: true });
      expect(all.map((l) => l.threadId)).toEqual(['t3', 't4', 't5', 't6', 't7', 't8', 't9', 't10', 't11', 't12', 't_final']);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
