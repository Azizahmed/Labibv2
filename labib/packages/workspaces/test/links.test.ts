import { describe, expect, it } from 'vitest';
import { parseJoinLink } from '../src';

describe('a team’s join link (labib://cloud/join?code=…)', () => {
  it('gives its code, as the join page writes it or as a person might', () => {
    expect(parseJoinLink('labib://cloud/join?code=K7QF-M2XR')).toBe('K7QF-M2XR');
    expect(parseJoinLink('labib://cloud/join?code=k7qfm2xr')).toBe('K7QF-M2XR');
    expect(parseJoinLink('labib:///cloud/join/?code=K7QF-M2XR')).toBe('K7QF-M2XR');
    expect(parseJoinLink('LABIB://Cloud/Join?code=K7QF-M2XR')).toBe('K7QF-M2XR');
  });

  it('is null for every other link, and for a code that isn’t one', () => {
    for (const url of [
      'labib://cloud/invite?token=abc', 'labib://cloud/signed-in?code=K7QF-M2XR&state=x', 'labib://pair?c=K7QF-M2XR',
      'https://labib.bot/j/K7QF-M2XR', 'appubot://cloud/join?code=K7QF-M2XR', 'labib://cloud/join', 'labib://cloud/join?code=',
      'labib://cloud/join?code=K7QF', 'labib://cloud/join?code=https://evil.example/j/K7QF-M2XR', 'not a url',
    ]) expect(parseJoinLink(url), url).toBeNull();
  });
});
