import { describe, expect, it } from 'vitest';
import { APP, SITE, SITE_ROOT, WEB_ROOT } from './site';

describe('site', () => {
  it('derives every address from its root', () => {
    expect(SITE.api).toBe(`https://run.${SITE_ROOT}`);
    expect(SITE.relay).toBe(`wss://relay.${SITE_ROOT}`);
    expect(SITE.web).toBe(`https://${WEB_ROOT}`);
  });
  it('never points at AppuBot', () => {
    expect(JSON.stringify({ SITE, APP }).toLowerCase()).not.toContain('appubot');
  });
});
