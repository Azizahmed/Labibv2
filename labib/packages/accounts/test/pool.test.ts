/**
 * The pool's rule against fixed limit snapshots: stay below 90%, else the earliest reset among those below it, else
 * the one back first; an account passed over after a limit error; the line the chat gets, in English and Arabic.
 */
import { describe, expect, it } from 'vitest';
import type { LimitWindow, ProviderLimits } from '@appubot/protocol';
import { pickAccount, type PoolAccount } from '../src/pool';
import { switchLine, windowWord } from '../src/text';
import { applyTuning, oneHourCache, tuningEnv } from '../src/tuning';

const NOW = 1_800_000_000_000;
const H = 3_600_000;
const win = (id: string, used: number, resetsInH: number | undefined, minutes = 300): LimitWindow => ({
  id, label: minutes === 300 ? '5-hour' : 'Week', minutes, usedPercent: used, scope: { kind: 'all' },
  ...(resetsInH !== undefined ? { resetsAt: NOW + resetsInH * H } : {}),
});
const limits = (providerId: string, windows: LimitWindow[], extra: Partial<ProviderLimits> = {}): ProviderLimits => ({ providerId, status: 'ok', windows, updatedAt: NOW, source: 'claude', ...extra });
const acc = (id: string, windows: LimitWindow[], o: Partial<PoolAccount> = {}): PoolAccount => ({ id, available: true, limits: limits(id, windows), ...o });

describe('pickAccount', () => {
  it('stays on the current account while it is below 90% of every window', () => {
    const list = [acc('a', [win('5h', 89, 1), win('wk', 40, 50, 10080)]), acc('b', [win('5h', 0, 0.5)])];
    expect(pickAccount(list, 'a', NOW)).toEqual({ id: 'a' });
  });

  it('moves to the account with the earliest reset among those below 90%, naming the window that was full', () => {
    const full = win('5h', 92, 1);
    const list = [acc('a', [full]), acc('b', [win('5h', 10, 4)]), acc('c', [win('5h', 60, 2)]), acc('d', [win('5h', 95, 0.2)])];
    expect(pickAccount(list, 'a', NOW)).toEqual({ id: 'c', reason: 'limit', window: full });
  });

  it('counts a weekly window as much as the 5-hour one', () => {
    const week = win('wk', 91, 30, 10080);
    const list = [acc('a', [win('5h', 5, 1), week]), acc('b', [win('5h', 5, 3)])];
    expect(pickAccount(list, 'a', NOW)).toMatchObject({ id: 'b', reason: 'limit', window: week });
  });

  it('takes the one back first when every account is at or above 90%, and keeps the current one when that is it', () => {
    const list = [acc('a', [win('5h', 97, 3)]), acc('b', [win('5h', 99, 1)]), acc('c', [win('5h', 90, 2)])];
    expect(pickAccount(list, 'a', NOW)).toMatchObject({ id: 'b', reason: 'limit' });
    expect(pickAccount(list, 'b', NOW)).toEqual({ id: 'b' });
  });

  it('treats a window whose reset has passed as empty', () => {
    const list = [acc('a', [win('5h', 100, -0.1)]), acc('b', [win('5h', 0, 1)])];
    expect(pickAccount(list, 'a', NOW)).toEqual({ id: 'a' });
  });

  it('passes over an account skipped after a limit error until its reset, and says why it left', () => {
    const list = [acc('a', [win('5h', 10, 1)], { skippedUntil: NOW + H }), acc('b', [win('5h', 50, 2)])];
    expect(pickAccount(list, 'a', NOW)).toEqual({ id: 'b', reason: 'error' });
    expect(pickAccount(list, 'a', NOW + 2 * H)).toEqual({ id: 'a' });
  });

  it('leaves a signed-out account, and with nothing usable stays where it is', () => {
    const list = [acc('a', [win('5h', 10, 1)], { available: false }), acc('b', [])];
    expect(pickAccount(list, 'a', NOW)).toEqual({ id: 'b', reason: 'unavailable' });
    expect(pickAccount([acc('a', [], { available: false })], 'a', NOW)).toEqual({ id: 'a' });
  });

  it('only counts the windows that cover the turn’s model', () => {
    const opus: LimitWindow = { ...win('7d_opus', 99, 40, 10080), scope: { kind: 'family', families: ['opus'] } };
    const list = [acc('a', [win('5h', 10, 1), opus]), acc('b', [win('5h', 10, 2)])];
    expect(pickAccount(list, 'a', NOW, { id: 'claude-sonnet-5-5', name: 'Sonnet 5.5' })).toEqual({ id: 'a' });
    expect(pickAccount(list, 'a', NOW, { id: 'claude-opus-5-5', name: 'Opus 5.5' })).toMatchObject({ id: 'b', reason: 'limit' });
  });

  it('treats a reached spend limit as full', () => {
    const list = [{ ...acc('a', [win('5h', 1, 1)]), limits: limits('a', [win('5h', 1, 1)], { spendLimitReached: true }) }, acc('b', [win('5h', 1, 2)])];
    expect(pickAccount(list, 'a', NOW).id).toBe('b');
  });
});

describe('the switch line', () => {
  it('reads in English and in Arabic', () => {
    const w = win('five_hour', 95, 1);
    expect(switchLine('en', { to: 'Account 2', from: 'Account 1', reason: 'limit', window: w })).toBe('Switched to Account 2: Account 1 reached its 5-hour limit');
    expect(switchLine('ar', { to: 'الحساب 2', from: 'الحساب 1', reason: 'limit', window: w })).toBe('انتقلت المحادثة إلى الحساب 2 لأن الحساب 1 وصل إلى حد الساعات الخمس');
    expect(switchLine('en', { to: 'Work', from: 'Account 1', reason: 'error' })).toBe('Switched to Work: Account 1 hit its usage limit');
    expect(switchLine('ar', { to: 'Work', from: 'الحساب 1', reason: 'unavailable' })).toBe('انتقلت المحادثة إلى Work لأن الحساب 1 غير مسجّل الدخول');
    expect(windowWord('en', win('wk', 1, 1, 10080))).toBe('weekly');
    expect(windowWord('ar', undefined)).toBe('الاستخدام');
  });
});

describe('Claude Code’s settings', () => {
  it('become the documented environment variables, and a null takes one back to the default', () => {
    expect(tuningEnv({})).toEqual({});
    expect(tuningEnv({ promptCacheTtl: '1h', autoCompact: false, autoCompactWindow: 400_000, compactBeforeExpiry: true })).toEqual({
      CLAUDE_CODE_PROMPT_CACHE_TTL: '1h', DISABLE_AUTO_COMPACT: '1', CLAUDE_CODE_AUTO_COMPACT_WINDOW: '400000',
    });
    expect(tuningEnv({ autoCompact: true })).toEqual({});
    expect(applyTuning({ promptCacheTtl: '1h', autoCompact: false }, { promptCacheTtl: null, autoCompactWindow: 200_000 })).toEqual({ autoCompact: false, autoCompactWindow: 200_000 });
  });

  it('know when a chat is on the one-hour cache', () => {
    const plan = limits('a', [win('5h', 10, 1)]);
    expect(oneHourCache({}, plan)).toBe(true);
    expect(oneHourCache({}, { ...plan, extra: { enabled: true, inUse: true } })).toBe(false);
    expect(oneHourCache({}, { ...plan, status: 'unavailable', windows: [] })).toBe(false);
    expect(oneHourCache({ promptCacheTtl: '5m' }, plan)).toBe(false);
    expect(oneHourCache({ promptCacheTtl: '1h' }, undefined)).toBe(true);
  });
});
