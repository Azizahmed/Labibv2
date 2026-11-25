import { describe, expect, test } from 'vitest';
import { PAIRED_COMPUTERS_MAX, type PairResponse, type PairUrlInfo } from '@appubot/protocol';
import {
  EMPTY_COMPUTERS, activeComputer, addComputer, canAdd, computerFrom, noteRoute, parseComputersFile, removeComputer, renameComputer, serializeComputersFile, setActive, tokenKey,
  type Computer,
} from './computers';

const KEY_A = 'A'.repeat(43);
const KEY_B = 'B'.repeat(43);
const info = (over: Partial<PairUrlInfo> = {}): PairUrlInfo => ({ hosts: ['192.168.1.5'], port: 7890, code: '123456', hostName: 'Studio', connectKey: KEY_A, connectId: 'abcdefghijklmnopqrstuvwxyz', ...over });
const res = (over: Partial<PairResponse> = {}): PairResponse => ({ token: 'secret', deviceId: 'dev1', role: 'full', hostName: 'Aziz’s Mac', serverVersion: '1', ...over });
const make = (id: string, over: Partial<PairUrlInfo> = {}, r: Partial<PairResponse> = {}): Computer => computerFrom(info(over), res({ deviceId: `dev-${id}`, ...r }), id, 1000);

describe('computerFrom', () => {
  test('keeps how to reach the computer and who this phone is on it, never the token', () => {
    const c = make('pc1');
    expect(c).toEqual({ id: 'pc1', name: 'Aziz’s Mac', hosts: ['192.168.1.5'], port: 7890, connectId: 'abcdefghijklmnopqrstuvwxyz', connectKey: KEY_A, deviceId: 'dev-pc1', role: 'full', pairedAt: 1000 });
    expect(JSON.stringify(c)).not.toContain('secret');
    expect(tokenKey('pc1')).toBe('labib.token.pc1');
  });
  test('without a key there is nothing pinned', () => {
    const c = make('pc1', { connectKey: undefined, connectId: undefined });
    expect('connectKey' in c).toBe(false);
    expect('connectId' in c).toBe(false);
  });
});

describe('the list', () => {
  test('adding makes the new one active; pairing the same computer again takes its place', () => {
    let f = addComputer(EMPTY_COMPUTERS, make('a')).file;
    expect(f.activeId).toBe('a');
    f = addComputer(f, make('b', { connectKey: KEY_B, hosts: ['10.0.0.2'], connectId: 'bbbbbbbbbbbbbbbbbbbbbbbbbb' })).file;
    expect(f.computers.map((c) => c.id)).toEqual(['a', 'b']);
    expect(f.activeId).toBe('b');
    const again = addComputer(f, make('a2'));
    expect(again.replacedId).toBe('a');
    expect(again.file.computers.map((c) => c.id)).toEqual(['a2', 'b']);
    expect(again.file.activeId).toBe('a2');
  });

  test(`no more than ${PAIRED_COMPUTERS_MAX} computers, unless it is one already here`, () => {
    let f = EMPTY_COMPUTERS;
    for (let i = 0; i < PAIRED_COMPUTERS_MAX; i++) f = addComputer(f, make(`c${i}`, { connectKey: String.fromCharCode(67 + i).repeat(43), connectId: undefined, hosts: [`10.0.0.${i}`] })).file;
    const extra = make('extra', { connectKey: 'Z'.repeat(43), connectId: undefined, hosts: ['10.9.9.9'] });
    expect(canAdd(f, extra)).toBe(false);
    expect(addComputer(f, extra).file).toBe(f);
    expect(canAdd(f, f.computers[0]!)).toBe(true);
  });

  test('removing the active one moves to another; the last one leaves none', () => {
    let f = addComputer(addComputer(EMPTY_COMPUTERS, make('a')).file, make('b', { connectKey: KEY_B, connectId: undefined, hosts: ['10.0.0.2'] })).file;
    f = removeComputer(f, 'b');
    expect(f.activeId).toBe('a');
    f = removeComputer(f, 'a');
    expect(f).toEqual({ version: 1, computers: [], activeId: null });
    expect(activeComputer(f)).toBeNull();
  });

  test('switching and renaming', () => {
    let f = addComputer(addComputer(EMPTY_COMPUTERS, make('a')).file, make('b', { connectKey: KEY_B, connectId: undefined, hosts: ['10.0.0.2'] })).file;
    f = setActive(f, 'a');
    expect(activeComputer(f)?.id).toBe('a');
    expect(setActive(f, 'nope')).toBe(f);
    expect(renameComputer(f, 'a', '  Office  ').computers[0]!.name).toBe('Office');
    expect(renameComputer(f, 'a', '   ')).toBe(f);
  });

  test('the address that answered is kept, and new addresses join without repeats', () => {
    const f = addComputer(EMPTY_COMPUTERS, make('a')).file;
    const g = noteRoute(f, 'a', { lastHost: '192.168.1.5', fresh: [{ host: '192.168.1.5', kind: 'lan' }, { host: '100.64.0.9', kind: 'tailscale' }] });
    expect(g.computers[0]!.lastHost).toBe('192.168.1.5');
    expect(g.computers[0]!.hosts.sort()).toEqual(['100.64.0.9', '192.168.1.5']);
  });
});

describe('saved and read back', () => {
  test('round trip', () => {
    const f = addComputer(EMPTY_COMPUTERS, make('a')).file;
    expect(parseComputersFile(serializeComputersFile(f))).toEqual(f);
  });
  test('anything that does not hold together is dropped, not trusted', () => {
    expect(parseComputersFile(null)).toEqual(EMPTY_COMPUTERS);
    expect(parseComputersFile('not json')).toEqual(EMPTY_COMPUTERS);
    expect(parseComputersFile('{"computers":"x"}')).toEqual(EMPTY_COMPUTERS);
    const f = parseComputersFile(JSON.stringify({ version: 1, activeId: 'gone', computers: [{ id: 'a', name: 'A', deviceId: 'd', port: 1, hosts: ['h', 5], role: 'root' }, { id: 7 }, null] }));
    expect(f.computers).toHaveLength(1);
    expect(f.computers[0]).toMatchObject({ id: 'a', hosts: ['h'], role: 'full' });
    expect(f.activeId).toBe('a');
  });
});
