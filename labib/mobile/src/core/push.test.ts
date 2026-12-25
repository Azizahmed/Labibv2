import { describe, expect, test } from 'vitest';
import { PUSH_SINCE_PROTOCOL, PushRegistrationSchema } from '@appubot/protocol';
import type { Computer } from './computers';
import { isOnScreen, parsePushData, pushRegistration, pushTarget, supportsPush } from './push';
import { DEFAULT_SETTINGS } from './settings';

const computer = (id: string, deviceId: string): Computer => ({ id, name: id, hosts: [], port: 7890, deviceId, role: 'full', pairedAt: 1 });
const data = (over: Record<string, unknown> = {}) => ({ nid: 'n1', kind: 'done', deviceId: 'dev-a', botId: 'b1', threadId: 't1', ...over });

describe('registering', () => {
  test('what devices.setPush takes, valid by the protocol’s own schema', () => {
    const reg = pushRegistration('fcm-token', 'android', DEFAULT_SETTINGS.push);
    expect(PushRegistrationSchema.safeParse(reg).success).toBe(true);
    expect(reg).toEqual({ token: 'fcm-token', platform: 'android', previews: true, kinds: ['done', 'needs-you', 'failed'] });
  });
  test('says the phone’s language, so the computer words its notices in it', () => {
    const reg = pushRegistration('t', 'ios', DEFAULT_SETTINGS.push, 'ar');
    expect(reg.lang).toBe('ar');
    expect(PushRegistrationSchema.parse(reg).lang).toBe('ar');
    expect(pushRegistration('t', 'ios', DEFAULT_SETTINGS.push)).not.toHaveProperty('lang');
  });
  test('no kinds chosen means all of them, never none', () => {
    expect(pushRegistration('t', 'ios', { on: true, previews: false, kinds: [] }).kinds).toHaveLength(3);
  });
  test('only a computer on protocol 2 or later has it', () => {
    expect(supportsPush(PUSH_SINCE_PROTOCOL)).toBe(true);
    expect(supportsPush(PUSH_SINCE_PROTOCOL - 1)).toBe(false);
  });
});

describe('a notification while the app is open', () => {
  test('is hidden only for the chat on screen, on the computer on screen, and never when the bot needs the person', () => {
    const shown = { deviceId: 'dev-a', threadId: 't1' };
    expect(isOnScreen(data(), shown)).toBe(true);
    expect(isOnScreen(data({ kind: 'needs-you' }), shown)).toBe(false);
    expect(isOnScreen(data({ threadId: 't2' }), shown)).toBe(false);
    expect(isOnScreen(data({ deviceId: 'dev-b' }), shown)).toBe(false);
    expect(isOnScreen(data({ threadId: undefined }), { deviceId: 'dev-a', threadId: null })).toBe(false);
    expect(isOnScreen({ hello: 1 }, shown)).toBe(false);
  });
});

describe('a tap on a notification', () => {
  const computers = [computer('pc1', 'dev-a'), computer('pc2', 'dev-b')];
  test('the computer is the one whose pairing the notice names; a finished bot opens its chat', () => {
    expect(pushTarget(data(), computers)).toEqual({ computerId: 'pc1', href: '/bot/b1?thread=t1' });
    expect(pushTarget(data({ deviceId: 'dev-b', threadId: undefined }), computers)).toEqual({ computerId: 'pc2', href: '/bot/b1' });
  });
  test('something waiting on the person opens Approvals', () => {
    expect(pushTarget(data({ kind: 'needs-you' }), computers)).toEqual({ computerId: 'pc1', href: '/approvals' });
  });
  test('ids are made safe for a route', () => {
    expect(pushTarget(data({ botId: 'a/b', threadId: 'x y' }), computers)?.href).toBe('/bot/a%2Fb?thread=x%20y');
  });
  test('a notice from a computer this phone isn’t paired with, or any other kind of notification, is not ours', () => {
    expect(pushTarget(data({ deviceId: 'stranger' }), computers)).toBeNull();
    expect(pushTarget({ promo: true }, computers)).toBeNull();
    expect(pushTarget(null, computers)).toBeNull();
    expect(parsePushData(data({ kind: 'weird' }))).toBeNull();
  });
});
