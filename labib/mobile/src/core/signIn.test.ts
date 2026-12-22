import { describe, expect, test } from 'vitest';
import { signInView, timeLeft } from './signIn';
import { applyEvent, emptyData, type SignInItem } from './store';

const item = (over: Partial<SignInItem> = {}): SignInItem => ({ id: 'r1', kind: 'sign-in', code: '012345', device: { name: 'Chrome on Windows', platform: 'web', browser: 'Chrome 146', os: 'Windows 11' }, createdAt: 1, expiresAt: 100_000, ...over });

describe('a browser asking to sign in', () => {
  test('shows from the computer’s event, and goes once it was answered or ended', () => {
    const d = applyEvent(emptyData(), 'signin.changed', { items: [item()] });
    expect(d.signIns.map((r) => r.id)).toEqual(['r1']);
    expect(applyEvent(d, 'signin.changed', { items: [] }).signIns).toEqual([]);
  });
  test('names the browser and keeps the code’s first zero', () => {
    expect(signInView(item())).toEqual({ title: 'signIn.title', body: 'signIn.body', device: 'Chrome on Windows', code: '012 345', detail: 'Chrome 146 · Windows 11' });
    expect(signInView(item({ kind: 'connect' })).title).toBe('signIn.titleConnect');
  });
  test('counts down to nothing', () => {
    expect(timeLeft(125_000, 0)).toBe('2:05');
    expect(timeLeft(1, 0)).toBe('0:01');
    expect(timeLeft(0, 5)).toBe('');
  });
});
