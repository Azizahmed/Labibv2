import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { APP, SITE, SITE_ROOT, WEB_ROOT, X_ACCOUNT, xFollowUrl } from './site';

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

describe('Labib on X', () => {
  it('offers no X link while none is set, so setup skips its Follow step', () => {
    expect(X_ACCOUNT.url).toBe('');
    expect(xFollowUrl()).toBe('');
  });
  it('offers only an https link on x.com or twitter.com', () => {
    expect(xFollowUrl('https://x.com/labib_example')).toBe('https://x.com/labib_example');
    expect(xFollowUrl(' https://www.twitter.com/labib_example ')).toBe('https://www.twitter.com/labib_example');
    for (const bad of ['', '   ', 'x.com/labib_example', 'http://x.com/labib_example', 'https://x.com/', 'https://example.com/labib', 'javascript:alert(1)']) {
      expect(xFollowUrl(bad)).toBe('');
    }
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

describe('isComputerHost', () => {
  it('knows Labib’s computers, and never AppuBot’s', async () => {
    const { isComputerHost } = await import('./site');
    expect(isComputerHost('ab12cd34ef.c.labib.bot')).toBe(true);
    expect(isComputerHost('AB12.C.Labib.Bot.')).toBe(true);
    expect(isComputerHost('3000-sbx-1a2b3c.sandbox.cranl.net')).toBe(true);
    for (const h of ['ab12cd34ef.agent37.app', 'c.labib.bot', 'c.labib.bot.evil.com', 'evilc.labib.bot', 'sandbox.cranl.net', 'run.labib.bot']) expect(isComputerHost(h), h).toBe(false);
  });
});

describe('a page of the website', () => {
  it('is at the root in Arabic and under /en/ in English', async () => {
    const { sitePage } = await import('./site');
    expect(sitePage('ar')).toBe('https://labib.bot/');
    expect(sitePage('en')).toBe('https://labib.bot/en/');
    expect(sitePage('ar', 'download')).toBe('https://labib.bot/download/');
    expect(sitePage('en', 'legal/terms')).toBe('https://labib.bot/en/legal/terms/');
    expect(sitePage(undefined, 'pricing')).toBe('https://labib.bot/pricing/'); // the site's own language while none is known
  });
});

describe('the window’s content security policy', () => {
  it('lets the window reach Labib’s computers and none of AppuBot’s', async () => {
    const { COMPUTERS_ROOT, CRANL_SANDBOX_ROOT } = await import('./site');
    const html = readFileSync(fileURLToPath(new URL('../../../../apps/desktop/src/renderer/index.html', import.meta.url)), 'utf8');
    const csp = html.match(/Content-Security-Policy" content="([^"]+)"/)?.[1] ?? '';
    expect(csp).not.toContain('agent37');
    for (const root of [COMPUTERS_ROOT, CRANL_SANDBOX_ROOT]) {
      expect(csp).toContain(`wss://*.${root}`);
      expect(csp).toContain(`https://*.${root}`);
    }
  });
});
