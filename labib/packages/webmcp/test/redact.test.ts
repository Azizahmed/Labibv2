/* eslint-disable @typescript-eslint/no-explicit-any */
import { describe, expect, it } from 'vitest';
import { createWebMcpHost, type CallerContext, type WebCore } from '../src/host';
import { isSecretName, redactUrl } from '../src/redact';
import { FakeBrowser, type FakeSite } from './fakePage';

describe('redactUrl', () => {
  it('replaces the values of parameters whose names look secret, and keeps the rest as it was', () => {
    expect(redactUrl('https://a.example/reset?pw=hunter2&lang=ar')).toBe('https://a.example/reset?pw=…&lang=ar');
    expect(redactUrl('https://a.example/x?q=shoes&access_token=sk-test-0000&page=2')).toBe('https://a.example/x?q=shoes&access_token=…&page=2');
    expect(redactUrl('https://a.example/cb?code=abc123&state=xyz')).toBe('https://a.example/cb?code=…&state=xyz');
    expect(redactUrl('https://a.example/?Password=1&PWD=2&passcode=3&secret=4&client_secret=5&apiKey=6&OTP=7')).toBe('https://a.example/?Password=…&PWD=…&passcode=…&secret=…&client_secret=…&apiKey=…&OTP=…');
    expect(redactUrl('https://a.example/?authuser=0&auth_token=x&sessionid=y&sig=z&signature=w&id_token=v')).toBe('https://a.example/?authuser=…&auth_token=…&sessionid=…&sig=…&signature=…&id_token=…');
  });

  it('keeps names that only look secret, empty values and addresses without a query', () => {
    expect(redactUrl('https://shop.example/search?keyword=tea&author=sara&q=1')).toBe('https://shop.example/search?keyword=tea&author=sara&q=1');
    expect(redactUrl('https://a.example/?token=&flag')).toBe('https://a.example/?token=&flag');
    expect(redactUrl('https://a.example/path/')).toBe('https://a.example/path/');
    expect(redactUrl('')).toBe('');
    expect(isSecretName('country_code')).toBe(false);
    expect(isSecretName('code')).toBe(true);
    expect(isSecretName('x%5Ftoken')).toBe(true);
  });

  it('redacts a JWT whatever its name, and a password in the address itself', () => {
    const jwt = 'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTYifQ.c2lnbmF0dXJlLXRlc3Q';
    expect(redactUrl(`https://a.example/?next=1&t=${jwt}`)).toBe('https://a.example/?next=1&t=…');
    expect(redactUrl('https://sara:hunter2@a.example/x?y=1')).toBe('https://sara:…@a.example/x?y=1');
  });

  it('reads a fragment the same way, and redacts one that looks like a token', () => {
    expect(redactUrl('https://a.example/cb#access_token=abc&token_type=bearer&expires_in=3600')).toBe('https://a.example/cb#access_token=…&token_type=…&expires_in=3600');
    expect(redactUrl('https://a.example/#/reset?token=abc&step=2')).toBe('https://a.example/#/reset?token=…&step=2');
    expect(redactUrl('https://a.example/#Zx9aB3kQ7mN2pL5rT8vW1yC4')).toBe('https://a.example/#…');
    expect(redactUrl('https://a.example/#0123456789abcdef0123456789abcdef')).toBe('https://a.example/#…');
    // places on the page and routes stay
    expect(redactUrl('https://docs.example/guide#getting-started-with-version-2')).toBe('https://docs.example/guide#getting-started-with-version-2');
    expect(redactUrl('https://mail.example/#/inbox/1234567890123456789')).toBe('https://mail.example/#/inbox/1234567890123456789');
    expect(redactUrl('https://a.example/#top')).toBe('https://a.example/#top');
  });
});

describe('every address the host hands a bot', () => {
  const page: FakeSite = (win) => {
    win.navigator.modelContext.provideContext({ tools: [{ name: 'ping', description: 'Ping', execute: () => 'pong' }] });
    return { title: 'Reset' };
  };
  const SECRET_URL = 'https://login.example/reset?token=sk-test-0000&lang=ar#access_token=sk-test-1111';
  const NEXT_URL = 'https://login.example/done?session=sk-test-2222';

  function setup() {
    const core: WebCore = {
      deps: { systemLanguage: () => 'en-US' },
      log: { info: () => undefined, warn: () => undefined },
      s: {
        agentBridge: { ask: async () => ({ answer: 'Allow' }) },
        bots: { get: () => ({ name: 'Sara' }) },
        threads: { get: () => ({ botId: 'b1' }) },
      },
      bus: { emit: () => undefined },
    };
    const browser = new FakeBrowser({ [SECRET_URL]: page, [NEXT_URL]: page });
    browser.html[SECRET_URL] = `<title>Reset</title><body><a href="https://login.example/confirm?otp=sk-test-3333&x=1">Confirm</a>
<button id="go">Go</button></body>`;
    const host = createWebMcpHost(core, browser, { coalesceMs: 1 });
    return { host, browser };
  }
  const chat: CallerContext = { threadId: 't1', botId: 'b1' };
  const noSecret = (text: string) => expect(text).not.toMatch(/sk-test-\d{4}/);

  it('web_open, web_tools, web_read and an action answer show the address without its secrets', async () => {
    const { host, browser } = setup();
    const open = await host.call(chat, 'web_open', { url: SECRET_URL });
    expect(open.text).toContain('https://login.example/reset?token=…&lang=ar#access_token=…');
    noSecret(open.text);
    noSecret((await host.call(chat, 'web_tools', {})).text);
    noSecret((await host.call(chat, 'web_tools', { tab_id: '1' })).text);
    const read = await host.call(chat, 'web_read', { tab_id: '1' });
    expect(read.text).toContain('→ https://login.example/confirm?otp=…&x=1');
    noSecret(read.text);
    // the click takes the page to another address that carries a session
    const realAct = browser.act.bind(browser);
    browser.act = async (...args) => { const r = await realAct(...args); await browser.open(NEXT_URL, { tabId: '1' }); return r; };
    const ref = /\[(e\d+)\] button "Go"/.exec(read.text)![1]!;
    const click = await host.call(chat, 'web_click', { tab_id: '1', ref });
    expect(click.text).toContain('https://login.example/done?session=…');
    noSecret(click.text);
  });

  it('the panel (web.tabs) shows the address as it is, to the owner', async () => {
    const { host } = setup();
    await host.call(chat, 'web_open', { url: SECRET_URL });
    expect(host.tabs('b1').tabs[0]!.url).toBe(SECRET_URL);
  });
});
