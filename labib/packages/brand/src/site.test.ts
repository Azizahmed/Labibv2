import { describe, expect, it } from 'vitest';
import { APP, SITE, SITE_ROOT } from './site';

describe('site', () => {
  it('derives every address from the one root', () => {
    for (const url of Object.values(SITE)) expect(url).toContain(SITE_ROOT);
  });
  it('never points at AppuBot', () => {
    expect(JSON.stringify({ SITE, APP }).toLowerCase()).not.toContain('appubot');
  });
});
