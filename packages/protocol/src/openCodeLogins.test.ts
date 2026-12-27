import { describe, expect, it } from 'vitest';
import { isOpenCodeSignIn, openCodeSignInArgs, openCodeSignInName } from './openCodeLogins';

describe('OpenCode’s plans', () => {
  it('each sign in by name, with nothing left for OpenCode to ask in a terminal', () => {
    expect(openCodeSignInArgs('opencode-account')).toEqual(['auth', 'login', 'opencode', '--method', 'device', '--standalone']);
    expect(openCodeSignInArgs('opencode-chatgpt')).toEqual(['auth', 'login', 'openai', '--method', 'chatgpt-headless', '--standalone']);
    // without the answer OpenCode refuses: "Authentication form input requires an interactive terminal"
    expect(openCodeSignInArgs('opencode-copilot')).toEqual(['auth', 'login', 'github-copilot', '--method', 'device', '--answer', 'deploymentType=github.com', '--standalone']);
    expect(openCodeSignInArgs('opencode-grok')).toEqual(['auth', 'login', 'xai', '--method', 'device', '--standalone']);
  });

  it('are named as OpenCode lists them', () => {
    expect(['opencode-account', 'opencode-chatgpt', 'opencode-copilot', 'opencode-grok'].map(openCodeSignInName)).toEqual(['OpenCode', 'OpenAI', 'GitHub Copilot', 'xAI']);
  });

  it('leaves its own menu, a key and unknown names to their own ways', () => {
    for (const id of ['opencode-login', 'opencode-api-key', 'toString', undefined]) {
      expect(isOpenCodeSignIn(id)).toBe(false);
      expect(openCodeSignInArgs(id)).toBeUndefined();
      expect(openCodeSignInName(id)).toBeUndefined();
    }
  });
});
