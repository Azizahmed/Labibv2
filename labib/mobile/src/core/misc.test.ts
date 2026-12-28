import { describe, expect, test, vi } from 'vitest';
import { GatewayError } from '@appubot/client';
import { connLabel, errorKey, isConnected, isTransient, pairingDetail, routeLabel } from './conn';
import { createStore } from './observable';
import { DEFAULT_SETTINGS, parseSettings, serializeSettings } from './settings';
import { missingKeys } from './i18n';
import { en } from './strings';

describe('conn', () => {
  test('every state and route has words, in the app’s strings', () => {
    const keys = [
      connLabel({ phase: 'none' }), connLabel({ phase: 'finding' }), connLabel({ phase: 'connecting', route: 'wifi' }), connLabel({ phase: 'connected', route: 'relay', protocolVersion: 2 }),
      connLabel({ phase: 'reconnecting', route: null }), connLabel({ phase: 'offline', code: 'unreachable' }), connLabel({ phase: 'unauthorized' }),
      connLabel({ phase: 'incompatible', update: 'client' }), connLabel({ phase: 'incompatible', update: 'server' }), connLabel({ phase: 'incompatible', update: null }),
      ...(['wifi', 'tailscale', 'local', 'relay', 'plain'] as const).map(routeLabel),
    ];
    for (const k of keys) expect(en, k).toHaveProperty([k]);
    expect(isConnected({ phase: 'connected', route: 'wifi', protocolVersion: 2 })).toBe(true);
    expect(isConnected({ phase: 'finding' })).toBe(false);
  });
  test('an error gets its own words by code, else the general ones; those words exist', () => {
    expect(errorKey(new GatewayError('no_host', 'x'))).toBe('err.no_host');
    expect(errorKey(new GatewayError('bad_code', 'x'))).toBe('err.bad_code');
    expect(errorKey(new GatewayError('limit', 'x'))).toBe('err.limit');
    // money and archiving are the computer's own window's: the phone says so plainly
    expect(errorKey(new GatewayError('desktop_only', 'x'))).toBe('err.desktop_only');
    expect(en['err.desktop_only']).toBe('Do this from your computer.');
    expect(errorKey(new GatewayError('something_new', 'x'))).toBe('err.generic');
    expect(errorKey(new Error('plain'))).toBe('err.generic');
    for (const c of ['no_host', 'busy', 'connect_failed', 'unreachable', 'bad_code', 'pair_failed', 'timeout', 'incompatible', 'sign_in_required', 'not_connected', 'closed', 'disconnected', 'limit', 'desktop_only']) {
      expect(en, c).toHaveProperty([errorKey(new GatewayError(c, ''))]);
    }
  });
  test('a refused pairing shows the computer’s own reason; the client’s bare status and other errors show none', () => {
    expect(pairingDetail(new GatewayError('bad_code', 'The pairing code expired. Start pairing again on your computer.'))).toBe('The pairing code expired. Start pairing again on your computer.');
    expect(pairingDetail(new GatewayError('pair_failed', 'Your Labib computer already has 3 devices paired, the most it allows.'))).toContain('already has 3 devices');
    expect(pairingDetail(new GatewayError('pair_failed', 'Pairing failed (502)'))).toBeUndefined();
    expect(pairingDetail(new GatewayError('connect_failed', 'Couldn’t reach your computer'))).toBeUndefined();
    expect(pairingDetail(new Error('plain'))).toBeUndefined();
    expect(pairingDetail(new GatewayError('pair_failed', 'x'.repeat(500)))).toHaveLength(200);
  });
  test('a failed call that may be sent again is the line’s fault, not the computer’s', () => {
    expect(isTransient(new GatewayError('disconnected', ''))).toBe(true);
    expect(isTransient(new GatewayError('timeout', ''))).toBe(true);
    expect(isTransient(new GatewayError('bad_request', ''))).toBe(false);
    expect(isTransient(new Error('x'))).toBe(false);
  });
});

describe('createStore', () => {
  test('listeners hear of a change, not of the same value', () => {
    const s = createStore({ n: 1 });
    const hear = vi.fn();
    const off = s.subscribe(hear);
    s.set((v) => v);
    expect(hear).not.toHaveBeenCalled();
    s.set((v) => ({ n: v.n + 1 }));
    expect(hear).toHaveBeenCalledTimes(1);
    expect(s.get()).toEqual({ n: 2 });
    off();
    s.set(() => ({ n: 9 }));
    expect(hear).toHaveBeenCalledTimes(1);
  });
  test('a listener may unsubscribe while being told', () => {
    const s = createStore(0);
    const calls: string[] = [];
    const offA = s.subscribe(() => { calls.push('a'); offA(); });
    s.subscribe(() => calls.push('b'));
    s.set(() => 1);
    s.set(() => 2);
    expect(calls).toEqual(['a', 'b', 'b']);
  });
});

describe('settings', () => {
  test('round trip, and defaults for anything missing or wrong', () => {
    const s = { lang: 'ar' as const, theme: 'dark' as const, push: { on: false, previews: false, kinds: ['done' as const] } };
    expect(parseSettings(serializeSettings(s))).toEqual(s);
    expect(parseSettings(null)).toEqual(DEFAULT_SETTINGS);
    expect(parseSettings('{{')).toEqual(DEFAULT_SETTINGS);
    expect(parseSettings('{"lang":"fr","push":{"on":"yes","kinds":["done","bogus"]}}')).toEqual({ lang: 'auto', theme: 'light', push: { on: true, previews: true, kinds: ['done'] } });
  });
  test('light by default; settings from when there was a second look open in light, unless light or dark was chosen', () => {
    expect(DEFAULT_SETTINGS.theme).toBe('light');
    expect(parseSettings('{"theme":"auto","look":"labib"}').theme).toBe('light');
    expect(parseSettings('{"theme":"dark","look":"labib"}').theme).toBe('dark');
    expect(parseSettings('{"theme":"dark","look":"default"}').theme).toBe('dark');
    expect(parseSettings('{"theme":"dark","look":"labib"}')).not.toHaveProperty('look');
  });
  test('like the phone, chosen now, stays', () => {
    const chosen = { ...parseSettings('{"theme":"auto","look":"labib"}'), theme: 'auto' as const };
    expect(parseSettings(serializeSettings(chosen)).theme).toBe('auto');
  });
  test('the strings are complete (also checked in i18n.test.ts)', () => {
    expect(missingKeys('ar')).toEqual([]);
  });
});
