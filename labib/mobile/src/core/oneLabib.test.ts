import { describe, expect, test } from 'vitest';
import type { Computer, ComputersFile } from './computers';
import { activeComputer, parseComputersFile, removeComputer, serializeComputersFile } from './computers';
import { entriesOf, entryOf, hasCloud, homeOf, noteLabib, ownName, shownName, standIn } from './oneLabib';

const pc = (id: string, over: Partial<Computer> = {}): Computer => ({ id, name: id, hosts: ['192.168.1.5'], port: 7890, deviceId: `d-${id}`, role: 'full', pairedAt: 1, ...over });
const cloud = (id: string, over: Partial<Computer> = {}): Computer => pc(id, { hosts: [`${id}.c.labib.bot`], port: 443, ...over });
const file = (activeId: string, ...computers: Computer[]): ComputersFile => ({ version: 1, computers, activeId });

const one = file('mac', cloud('sky', { labib: 'L1' }), pc('office'), pc('mac', { labib: 'L1' }), cloud('team', { labib: 'T' }));

describe('the list', () => {
  test('shows the copies of one Labib as one, the person’s own computer first; every other computer by itself', () => {
    expect(entriesOf(one).map((e) => [e.one, e.computers.map((c) => c.id)])).toEqual([[true, ['mac', 'sky']], [false, ['office']], [false, ['team']]]);
    expect(entryOf(one, 'sky')!.computers.map((c) => c.id)).toEqual(['mac', 'sky']);
    expect(entryOf(one, 'gone')).toBeUndefined();
  });
  test('names it Labib, and a computer by its own name', () => {
    expect(shownName(one, 'Labib')).toBe('Labib');
    expect(shownName({ ...one, activeId: 'sky' }, 'لبيب')).toBe('لبيب');
    expect(shownName({ ...one, activeId: 'office' }, 'Labib')).toBe('office');
    expect(shownName({ version: 1, computers: [], activeId: null }, 'Labib')).toBe('');
    expect(ownName({ ...one, activeId: 'sky' })).toBe('mac');
  });
  test('two computers that name no Labib are never taken for one', () => {
    expect(entriesOf(file('a', pc('a'), pc('b'))).map((e) => e.one)).toEqual([false, false]);
  });
});

describe('which one the phone talks to', () => {
  test('the cloud computer stands in for the person’s own, never the other way round, nor for another Labib', () => {
    expect(standIn(one, 'mac')?.id).toBe('sky');
    expect(standIn(one, 'sky')).toBeUndefined();
    expect(standIn(one, 'office')).toBeUndefined();
    expect(standIn(file('mac', pc('mac', { labib: 'L1' }), cloud('sky', { labib: 'L2' })), 'mac')).toBeUndefined();
  });
  test('back to the person’s computer while it runs, the one named when there are several', () => {
    const two = file('sky', cloud('sky', { labib: 'L1' }), pc('mac', { labib: 'L1' }), pc('home', { labib: 'L1' }));
    expect(homeOf(two, 'sky', { where: 'computer', here: false, name: 'home' })?.id).toBe('home');
    expect(homeOf(two, 'sky', { where: 'computer', here: false, name: 'renamed' })?.id).toBe('mac');
    expect(homeOf(two, 'sky', { where: 'cloud', here: true })).toBeUndefined();
    expect(homeOf(two, 'sky', null)?.id).toBe('mac');
    expect(homeOf(two, 'mac', { where: 'computer', here: false, name: 'home' })).toBeUndefined();
  });
  test('unpairing one copy leaves the phone on the other', () => {
    const f = removeComputer({ ...one, computers: [pc('first'), ...one.computers] }, 'mac');
    expect(activeComputer(f)?.id).toBe('sky');
  });
});

describe('what a computer says of its Labib', () => {
  test('is kept, survives a restart, and goes when it says no more', () => {
    const f = noteLabib(file('mac', pc('mac')), 'mac', 'L1');
    expect(parseComputersFile(serializeComputersFile(f)).computers[0]).toEqual(pc('mac', { labib: 'L1' }));
    expect(noteLabib(f, 'mac', 'L1')).toBe(f);
    expect('labib' in noteLabib(f, 'mac', undefined).computers[0]!).toBe(false);
    expect(noteLabib(f, 'gone', 'L1')).toBe(f);
  });
  test('says whether there is a cloud computer to offer', () => {
    expect([hasCloud(pc('a')), hasCloud(pc('a', { labib: 'L1' })), hasCloud(cloud('c')), hasCloud(null)]).toEqual([false, true, true, false]);
  });
});
