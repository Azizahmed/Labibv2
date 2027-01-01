/** LABIB: a company's computer has one screen, its admins': an employee's device neither sees it nor drives it */
import { describe, expect, it } from 'vitest';
import type { MethodName } from '@appubot/protocol';
import { refusalWords } from '@labib/outward';
import { checkRole } from './handlers';
import { seesEvent } from './memberAccess';

const SCREEN: MethodName[] = ['computer.screenshot', 'computer.act', 'computer.batch', 'computer.watch', 'computer.liveAck', 'computer.liveKey', 'computer.control', 'computer.liveInput', 'computer.setLiveView', 'teach.input'];

describe('the shared screen of a company’s computer', () => {
  it('is refused to an employee’s window and phone, and open to an admin and to a person on their own computer', () => {
    for (const m of SCREEN) {
      expect(() => checkRole(m, {}, { role: 'full', deviceId: 'd', member: 'mem_1' } as never), m).toThrow(/admins can open its shared/);
      expect(() => checkRole(m, {}, { role: 'owner', deviceId: 'd', member: 'mem_2' } as never), m).not.toThrow();
      expect(() => checkRole(m, {}, { role: 'full', deviceId: 'phone' } as never), m).not.toThrow();
    }
    expect(() => checkRole('computer.watch', {}, { role: 'limited', deviceId: 'd', member: 'mem_1' } as never)).toThrow(/admins can open its shared/);
    expect(() => checkRole('computer.status', {}, { role: 'full', deviceId: 'd', member: 'mem_1' } as never)).not.toThrow();
    expect(() => checkRole('teach.start', {}, { role: 'full', deviceId: 'd', member: 'mem_1' } as never)).not.toThrow();
  });

  it('says so in Arabic too', () => {
    let said = '';
    try { checkRole('computer.watch', {}, { role: 'full', deviceId: 'd', member: 'mem_1' } as never); } catch (e) { said = (e as Error).message; }
    expect(refusalWords(said, 'ar')).toBe('لا يفتح شاشة كمبيوتر الشركة إلا مشرفوها.');
  });

  it('keeps a picture no chat asked for from everyone but an admin', () => {
    const ctx = { s: { threads: { get: () => undefined }, bots: { get: () => undefined } } } as never;
    expect(seesEvent(ctx, 'computer.frame', {}, { role: 'full', member: 'mem_1' })).toBe(false);
    expect(seesEvent(ctx, 'computer.frame', {}, { role: 'owner', member: 'mem_2' })).toBe(true);
    expect(seesEvent(ctx, 'computer.frame', {}, { role: 'full' })).toBe(true);
  });
});
