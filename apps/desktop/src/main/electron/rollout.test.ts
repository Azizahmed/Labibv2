/** LABIB: a new version for a part of the people first (scripts/rollout.mjs), as electron-updater reads it. */
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const dir = mkdtempSync(join(tmpdir(), 'labib-rollout-'));
const script = join(__dirname, '../../../scripts/rollout.mjs');
const win = join(dir, 'latest.yml'), mac = join(dir, 'latest-mac.yml');
const file = (version: string) => `version: ${version}\nfiles:\n  - url: Labib-x64.exe\n    sha512: abc==\n    size: 12\npath: Labib-x64.exe\nsha512: abc==\nreleaseDate: '2027-01-01T00:00:00.000Z'\n`;
const run = (...args: string[]) => spawnSync(process.execPath, [script, ...args], { encoding: 'utf8' });
const share = (f: string) => /^stagingPercentage: (.*)$/m.exec(readFileSync(f, 'utf8'))?.[1];

beforeEach(() => { writeFileSync(win, file('2027.101.1')); writeFileSync(mac, file('2027.101.1').replaceAll('\n', '\r\n')); });
afterAll(() => rmSync(dir, { recursive: true, force: true }));

describe('a gradual release', () => {
  it('sets the share, changes it, and takes it out for everybody, with the rest of the file as it was', () => {
    expect(run('10', win, mac).status).toBe(0);
    expect([share(win), share(mac)]).toEqual(['10', '10']);
    expect(run('50', win).status).toBe(0);
    expect(readFileSync(win, 'utf8')).toBe(`${file('2027.101.1')}stagingPercentage: 50\n`);
    expect(run('0', win).stdout).toContain('nobody else');
    expect(share(win)).toBe('0');
    expect(run('100', win, mac).stdout).toContain('everybody');
    expect([readFileSync(win, 'utf8'), readFileSync(mac, 'utf8')]).toEqual([file('2027.101.1'), file('2027.101.1')]);
  });

  it('refuses a wrong share, another kind of file and two versions, changing nothing', () => {
    for (const bad of ['101', '-1', 'ten', '1.5', '']) expect(run(bad, win).status, bad).toBe(1);
    expect(run('10').status).toBe(1);
    const other = join(dir, 'notes.yml');
    writeFileSync(other, 'hello: there\n');
    expect(run('10', win, other).status).toBe(1);
    writeFileSync(mac, file('2027.101.2'));
    expect(run('10', win, mac).stderr).toContain('2027.101.2');
    expect(readFileSync(win, 'utf8')).toBe(file('2027.101.1'));
  });
});
