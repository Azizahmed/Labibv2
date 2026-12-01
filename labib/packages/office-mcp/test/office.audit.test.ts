/**
 * The audit keeps no secret (Jadawel 1171 #62): the computer's known secrets (the Vault's values, agents' keys) are
 * hidden by value, not only key-shaped text, and a call's outcome goes through the same redaction as its arguments.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AUDIT_FILE } from '../src';
import { auditLine } from '../src/audit';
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
});
