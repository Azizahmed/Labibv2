import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { APP, SITE, SITE_ROOT, WEB_ROOT } from './site';

describe('site', () => {
  it('derives every address from its root', () => {
    expect(SITE.api).toBe(`https://run.${SITE_ROOT}`);
    expect(SITE.relay).toBe(`wss://relay.${SITE_ROOT}`);
    expect(SITE.web).toBe(`https://${WEB_ROOT}`);
    expect(SITE.support).toBe(`support@${SITE_ROOT}`);
  });
  it('never points at AppuBot', () => {
    expect(JSON.stringify({ SITE, APP }).toLowerCase()).not.toContain('appubot');
  });
});

describe('the rebrand script', () => {
  // labib/scripts/rebrand.mjs writes these addresses into AppuBot's files; it runs as plain Node and can't import this
  // package, so it keeps copies that must stay equal to SITE
  const script = readFileSync(fileURLToPath(new URL('../../../scripts/rebrand.mjs', import.meta.url)), 'utf8');
  const constant = (name: string) => script.match(new RegExp(`const ${name} = '([^']+)'`))?.[1];
  it('writes the same addresses as SITE', () => {
    expect(constant('API_HOST')).toBe(new URL(SITE.api).host);
    expect(constant('RELAY_HOST')).toBe(new URL(SITE.relay).host);
    expect(constant('SUPPORT')).toBe(SITE.support);
    expect(constant('SITE')).toBe(WEB_ROOT);
  });
});
