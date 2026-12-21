/**
 * LABIB: a room's hop limit as the store reads it. A `hopsMax` nobody chose (a catalogue team's own `hops`, saved before
 * the default was 3 per member) is dropped, so the room follows its members; one set on purpose (`hopsChosen`) stays.
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { groupHopsMax } from '@appubot/protocol';
import { Store } from './store';

let dir: string;
beforeEach(() => { dir = mkdtempSync(join(tmpdir(), 'labib-store-hops-')); });
afterEach(() => rmSync(dir, { recursive: true, force: true }));

const room = (id: string, extra: Record<string, unknown>) => ({ id, name: id, botIds: ['b1', 'b2', 'b3'], createdAt: 1, updatedAt: 1, ...extra });

describe('a room’s hop limit saved by an earlier version', () => {
  it('drops a catalogue team’s own limit and keeps one the person set', () => {
    writeFileSync(join(dir, 'groups.json'), JSON.stringify([
      room('grp_hired', { hopsMax: 3 }),
      room('grp_set', { hopsMax: 20, hopsChosen: true }),
      room('grp_plain', {}),
    ]));
    const groups = new Store(dir).groups.get();
    const by = (id: string) => groups.find((g) => g.id === id)!;
    expect(by('grp_hired').hopsMax).toBeUndefined();
    expect(groupHopsMax(by('grp_hired'))).toBe(9);
    expect(by('grp_set').hopsMax).toBe(20);
    expect(groupHopsMax(by('grp_set'))).toBe(20);
    expect(groupHopsMax(by('grp_plain'))).toBe(9);
  });
});
