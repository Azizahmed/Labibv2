import { describe, expect, it } from 'vitest';
import { choiceFromSite } from './siteChoice';

describe('the pricing page’s own choice', () => {
  it('opens the business plans for the people counted there', () => {
    expect(choiceFromSite('?plans=business&people=8&billing=yearly')).toEqual({ kind: 'work', members: 8, interval: 'yearly' });
    expect(choiceFromSite('?plans=individual&people=8')).toEqual({ kind: 'personal' });
  });
  it('takes nothing else', () => {
    expect(choiceFromSite('')).toBeNull();
    expect(choiceFromSite('?plans=work')).toBeNull();
    expect(choiceFromSite('?plans=business&people=-3')).toEqual({ kind: 'work' });
    expect(choiceFromSite('?plans=business&people=abc')).toEqual({ kind: 'work' });
  });
});
