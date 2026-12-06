import { existsSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { gunzipSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { rotateShareAudit } from '../src/host';

describe('share audit log rotation', () => {
  it('rotates audit.jsonl past threshold to 0600 .gz archives and caps at 10', () => {
    const dir = mkdtempSync(join(tmpdir(), 'share-audit-rot-'));
    try {
      const file = join(dir, 'audit.jsonl');
      expect(rotateShareAudit(file, 100, 10)).toBe(false);
      writeFileSync(file, '{"event":"small"}\n', { mode: 0o600 });
      expect(rotateShareAudit(file, 100, 10)).toBe(false);

      for (let i = 1; i <= 12; i++) {
        writeFileSync(file, `${JSON.stringify({ event: 'shared', seq: i, pad: 'p'.repeat(150) })}\n`, { mode: 0o600 });
        expect(rotateShareAudit(file, 100, 10)).toBe(true);
      }

      expect(existsSync(`${file}.1.gz`)).toBe(true);
      expect(existsSync(`${file}.10.gz`)).toBe(true);
      expect(existsSync(`${file}.11.gz`)).toBe(false);
      expect(statSync(`${file}.1.gz`).mode & 0o777).toBe(0o600);
      expect(gunzipSync(readFileSync(`${file}.1.gz`)).toString('utf8')).toContain('"seq":12');
      expect(gunzipSync(readFileSync(`${file}.10.gz`)).toString('utf8')).toContain('"seq":3');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
