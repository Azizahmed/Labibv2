/** Where Labib works (docs/HOME-DESIGN.md), as the phone goes by it: which computer it talks to and which line it shows. */
import { describe, expect, test } from 'vitest';
import type { Computer, ComputersFile } from './computers';
import { parseComputersFile, serializeComputersFile } from './computers';
import { cloudToUse, endedOf, homeNote, needsCloudPairing, noteEnded, noteHome, otherHomeCopy, type HomeFacts } from './home';
import { standIn } from './oneLabib';

const pc = (id: string, over: Partial<Computer> = {}): Computer => ({ id, name: id, hosts: ['192.168.1.5'], port: 7890, deviceId: `d-${id}`, role: 'full', pairedAt: 1, ...over });
const sky = (over: Partial<Computer> = {}): Computer => pc('sky', { hosts: ['sky.c.labib.bot'], port: 443, labib: 'L1', ...over });
const mac = (over: Partial<Computer> = {}): Computer => pc('mac', { labib: 'L1', ...over });
const file = (activeId: string, ...computers: Computer[]): ComputersFile => ({ version: 1, computers, activeId });
const facts = (f: ComputersFile, over: Partial<HomeFacts> = {}): HomeFacts => ({ file: f, id: f.activeId!, day: (ts) => `day ${ts}`, ...over });
const key = (f: ComputersFile, over: Partial<HomeFacts> = {}) => homeNote(facts(f, over))?.key;

const inCloud = { where: 'cloud' as const, here: false };
const onThis = { where: 'computer' as const, here: true };

describe('what a computer says of the home', () => {
  test('is kept with the computer, survives a restart, and goes when it says no more', () => {
    const f = noteHome(file('mac', mac()), 'mac', inCloud);
    expect(parseComputersFile(serializeComputersFile(f)).computers[0]).toMatchObject({ home: 'cloud' });
    expect(noteHome(f, 'mac', inCloud)).toBe(f);
    expect(noteHome(f, 'mac', onThis).computers[0]!.home).toBe('here');
    expect(noteHome(f, 'mac', { where: 'computer', here: false, name: 'Office' }).computers[0]).toMatchObject({ home: 'other', homeName: 'Office' });
    expect('home' in noteHome(f, 'mac', undefined).computers[0]!).toBe(false);
  });
  test('the home computer holding still for a move (not here, and no name) is not another computer', () => {
    const f = noteHome(file('mac', mac()), 'mac', onThis);
    expect(noteHome(f, 'mac', { where: 'computer', here: false })).toBe(f);
  });
  test('is never taken from a cloud computer', () => {
    const f = file('sky', sky());
    expect(noteHome(f, 'sky', inCloud)).toBe(f);
  });
  test('a plan that ended is kept for every copy, until it is paid again', () => {
    const f = noteEnded(file('mac', mac({ home: 'cloud' }), sky()), 'sky', true, 500);
    expect(endedOf(f, 'mac')).toEqual({ until: 500 });
    expect(noteEnded(f, 'mac', true)).toBe(f);
    expect(parseComputersFile(serializeComputersFile(f)).computers[1]).toMatchObject({ ended: true, until: 500 });
    expect(endedOf(noteEnded(f, 'mac', false), 'sky')).toBeUndefined();
    // back in the cloud after it was on the computer: paid again
    expect(endedOf(noteHome(noteHome(f, 'mac', onThis), 'mac', inCloud), 'sky')).toBeUndefined();
  });
});

describe('which computer the phone uses', () => {
  test('home in the cloud: the cloud copy, not while a move is under way or after the plan ended', () => {
    const f = file('mac', mac({ home: 'cloud' }), sky());
    expect(cloudToUse(f, 'mac')?.id).toBe('sky');
    expect(cloudToUse(f, 'mac', { to: 'computer', step: 'copying' })).toBeUndefined();
    expect(cloudToUse(noteEnded(f, 'sky', true), 'mac')).toBeUndefined();
    expect(cloudToUse(file('mac', mac(), sky()), 'mac')).toBeUndefined();
    expect(cloudToUse(file('mac', mac({ home: 'here' }), sky()), 'mac')).toBeUndefined();
  });
  test('home in the cloud and no cloud copy paired: pair one', () => {
    expect(needsCloudPairing(file('mac', mac({ home: 'cloud' })), 'mac')).toBe(true);
    expect(needsCloudPairing(file('mac', mac({ home: 'cloud' }), sky()), 'mac')).toBe(false);
    expect(needsCloudPairing(file('mac', mac({ home: 'cloud' })), 'mac', { to: 'computer', step: 'waiting' })).toBe(false);
    expect(needsCloudPairing(file('mac', mac({ home: 'cloud', ended: true })), 'mac')).toBe(false);
    expect(needsCloudPairing(file('mac', mac()), 'mac')).toBe(false);
  });
  test('home on the computer: the cloud never stands in for it; with no home, as before', () => {
    expect(standIn(file('mac', mac({ home: 'here' }), sky()), 'mac')).toBeUndefined();
    expect(standIn(file('mac', mac({ home: 'other' }), sky()), 'mac')).toBeUndefined();
    expect(standIn(file('mac', mac({ home: 'cloud' }), sky()), 'mac')?.id).toBe('sky');
    expect(standIn(file('mac', mac(), sky()), 'mac')?.id).toBe('sky');
  });
  test('home on another computer: that one, when this phone has it', () => {
    const f = file('mac', mac({ home: 'other', homeName: 'office' }), mac({ id: 'office', name: 'office' }));
    expect(otherHomeCopy(f, 'mac')?.id).toBe('office');
    expect(otherHomeCopy(file('mac', mac({ home: 'other', homeName: 'office' })), 'mac')).toBeUndefined();
  });
});

describe('which line shows', () => {
  test('no home: nothing, whatever the connection does', () => {
    for (const unreached of [false, true]) {
      expect(key(file('mac', mac(), sky()), { unreached })).toBeUndefined();
      expect(key(file('sky', mac(), sky()), { unreached, runs: { where: 'computer', here: false } })).toBeUndefined();
    }
  });

  test('home in the cloud: the one card, with a code to scan, and nothing can be sent', () => {
    const f = file('mac', mac({ home: 'cloud' }));
    for (const unreached of [false, true]) expect(homeNote(facts(f, { unreached }))).toMatchObject({ key: 'home.cloud', scan: true, blocks: true });
    expect(homeNote(facts(f, { linking: 'manual' }))).toMatchObject({ key: 'home.cloud', scan: true });
    expect(homeNote(facts(f, { linking: 'failed' }))).toMatchObject({ key: 'home.cloud', scan: true, retry: true });
    expect(homeNote(facts(f, { linking: 'signin' }))).toMatchObject({ key: 'home.cloud.signin', retry: true, blocks: true });
    expect(homeNote(facts(f, { linking: 'full' }))).toMatchObject({ key: 'home.cloud.full', retry: true });
    expect(homeNote(facts(f, { linking: 'asking' }))).toMatchObject({ key: 'home.connecting', busy: true, blocks: true });
  });

  test('home in the cloud with the cloud paired: connecting, or the copy to read when it does not answer', () => {
    const f = file('mac', mac({ home: 'cloud' }), sky());
    expect(homeNote(facts(f))).toMatchObject({ key: 'home.connecting', blocks: true });
    expect(homeNote(facts(f, { cloudAway: true, copyAt: 7 }))).toMatchObject({ key: 'home.away.copy', params: { date: 'day 7' }, blocks: true, retry: true });
    expect(key(f, { cloudAway: true })).toBe('home.away');
    expect(key(file('sky', mac({ home: 'cloud' }), sky()))).toBeUndefined();
  });

  test('home on the computer: unreachable says agents work while it is on, never that something broke', () => {
    const f = file('mac', mac({ home: 'here' }));
    expect(key(f)).toBeUndefined();
    expect(homeNote(facts(f, { unreached: true }))).toMatchObject({ key: 'home.free', params: { name: 'mac' }, blocks: true, retry: true });
    // on the cloud computer, which runs nothing then
    const onSky = file('sky', mac({ home: 'here' }), sky());
    expect(key(onSky, { runs: { where: 'computer', here: false } })).toBe('home.free');
    expect(key(onSky, { unreached: true })).toBe('home.free');
    expect(key(onSky, { runs: { where: 'cloud', here: true } })).toBeUndefined();
  });

  test('home on another computer: says which', () => {
    const f = file('mac', mac({ home: 'other', homeName: 'Office' }));
    expect(homeNote(facts(f))).toMatchObject({ key: 'home.other', params: { name: 'Office' }, blocks: true, scan: true });
    expect(key(file('mac', mac({ home: 'other' })))).toBe('home.other.unnamed');
  });

  test('a plan ended, before the move back: safe until the date, and how it comes back', () => {
    const own = noteEnded(file('sky', mac({ home: 'cloud' }), sky()), 'sky', true, 9);
    expect(homeNote(facts(own))).toMatchObject({ key: 'home.ended.own', params: { date: 'day 9' }, blocks: true });
    expect(key({ ...own, activeId: 'mac' }, { unreached: true })).toBe('home.ended.own');
    // the date isn't known: the 60 days are
    expect(homeNote(facts(noteEnded(file('sky', mac({ home: 'cloud' }), sky()), 'sky', true)))).toMatchObject({ key: 'home.ended.own.days', params: { days: 60 } });
    // only a phone: how to get it
    const phone = noteEnded(file('sky', sky()), 'sky', true, 9);
    expect(key(phone)).toBe('home.ended.phone');
    expect(key(noteEnded(file('sky', sky()), 'sky', true))).toBe('home.ended.phone.days');
    // moved back already: the computer works
    expect(key(noteHome({ ...own, activeId: 'mac' }, 'mac', onThis))).toBeUndefined();
  });

  test('a move under way is one quiet line and blocks nothing that works', () => {
    const up = file('mac', mac());
    expect(homeNote(facts(up, { move: { to: 'cloud', step: 'copying', part: 0.42 } }))).toEqual({ key: 'home.move.cloud.part', params: { percent: 42 }, quiet: true, blocks: false });
    expect(key(up, { move: { to: 'cloud', step: 'waiting' } })).toBe('home.move.cloud');
    expect(key(up, { move: { to: 'cloud', step: 'room' } })).toBe('home.move.cloud.room');
    const back = file('mac', mac({ home: 'cloud' }));
    expect(homeNote(facts(back, { move: { to: 'computer', step: 'checking' } }))).toMatchObject({ key: 'home.move.computer', quiet: true, blocks: true });
    expect(key(back, { move: { to: 'computer', step: 'room' } })).toBe('home.move.computer.room');
    expect(key(noteEnded(back, 'mac', true), { move: { to: 'computer', step: 'copying' } })).toBe('home.ended.moving');
    // the person has to say which computer: the computer's window asks, the phone says where Labib works
    expect(key(file('mac', mac({ home: 'other', homeName: 'Office' })), { move: { to: 'computer', step: 'ask' } })).toBe('home.other');
  });
});
