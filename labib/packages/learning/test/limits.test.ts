import { describe, expect, it } from 'vitest';
import { DEFAULT_LIMITS, Pending, emptyBudget, mayReflect, recordReflection } from '../src/limits';
import type { Signal } from '../src/signals';

const sig = (kind: Signal['kind'], messageId = 'm1'): Signal => ({ kind, messageId, at: 0, evidence: '' });
const MIN = 60_000;
const HOUR = 60 * MIN;
// a fixed local noon, so a few hours on stay the same day
const T0 = new Date(2026, 10, 29, 9, 0, 0).getTime();

describe('waiting for the chat to go quiet', () => {
  it('is due only after the quiet time, and every new turn or message pushes it back', () => {
    const p = new Pending({ ...DEFAULT_LIMITS, quietMs: 3 * MIN });
    p.note('t1', 'b1', [sig('correction')], T0);
    expect(p.due(T0 + 2 * MIN)).toEqual([]);
    p.touch('t1', T0 + 2 * MIN);
    expect(p.due(T0 + 4 * MIN)).toEqual([]);
    expect(p.due(T0 + 5 * MIN)).toEqual(['t1']);
    expect(p.nextAt()).toBe(T0 + 5 * MIN);
  });

  it('keeps each signal once, and a chat without one never waits', () => {
    const p = new Pending();
    p.note('t1', 'b1', [], T0);
    expect(p.has('t1')).toBe(false);
    p.note('t1', 'b1', [sig('correction'), sig('correction')], T0);
    p.note('t1', 'b1', [sig('correction'), sig('preference', 'm2')], T0);
    expect(p.take('t1')!.signals.map((s) => s.kind)).toEqual(['correction', 'preference']);
    expect(p.nextAt()).toBeUndefined();
  });

  it('forgets a deleted bot\'s chats', () => {
    const p = new Pending();
    p.note('t1', 'b1', [sig('correction')], T0);
    p.note('t2', 'b2', [sig('correction')], T0);
    p.dropBot('b1');
    expect(p.due(Infinity)).toEqual(['t2']);
  });
});

describe('the budget', () => {
  const limits = { ...DEFAULT_LIMITS, threadCooldownMs: 4 * HOUR, botPerDay: 2, perDay: 3 };

  it('lets a chat reflect at most once per cool-down, and says when it may again', () => {
    let b = emptyBudget();
    expect(mayReflect(b, 't1', 'b1', T0, limits)).toEqual({ ok: true });
    b = recordReflection(b, 't1', 'b1', T0, T0);
    expect(mayReflect(b, 't1', 'b1', T0 + HOUR, limits)).toEqual({ ok: false, reason: 'cooldown', retryAt: T0 + 4 * HOUR });
    expect(mayReflect(b, 't1', 'b1', T0 + 4 * HOUR, limits)).toEqual({ ok: true });
    // another chat is not held by this one's cool-down
    expect(mayReflect(b, 't2', 'b1', T0 + HOUR, limits)).toEqual({ ok: true });
  });

  it('holds each bot, and every bot together, to a daily count that starts again the next day', () => {
    let b = emptyBudget();
    b = recordReflection(b, 't1', 'b1', T0, T0);
    b = recordReflection(b, 't2', 'b1', T0 + MIN, T0);
    expect(mayReflect(b, 't3', 'b1', T0 + 2 * MIN, limits)).toEqual({ ok: false, reason: 'bot_daily' });
    b = recordReflection(b, 't4', 'b2', T0 + 3 * MIN, T0);
    expect(mayReflect(b, 't5', 'b3', T0 + 4 * MIN, limits)).toEqual({ ok: false, reason: 'daily' });
    expect(mayReflect(b, 't3', 'b1', T0 + 24 * HOUR, limits)).toEqual({ ok: true });
  });
});
