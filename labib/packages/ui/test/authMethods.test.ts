/**
 * An agent's logins as the core names them (Claude Code's sign-in menu: "Claude subscription", "Paste a token",
 * "API key"), in Arabic. The core's own source is read here, so a login it adds fails until it has Arabic, and English
 * keeps the core's exact words.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import { TRANSLATIONS, addTranslations, setLocale } from '@appubot/chat-core';
import { installTranslations } from '../src/i18n';
import { authMethodWords, authVarLabel } from '../src/onboarding';

beforeAll(async () => { installTranslations(); addTranslations(TRANSLATIONS); setLocale('ar'); await new Promise((r) => setTimeout(r, 50)); });

const PROVIDERS = readFileSync(join(__dirname, '../../../../packages/agent-runtime/src/providers.ts'), 'utf8');
/** each login the core builds in: `{ id: '…', name: '…', description: '…', kind: 'terminal' | 'env_var'` */
const LOGINS = [...PROVIDERS.matchAll(/\{ id: '([\w-]+)', name: '([^']+)', description: (?:'([^']+)'|"([^"]+)"), kind: '(?:terminal|env_var)'/g)]
  .map((m) => ({ id: m[1]!, name: m[2]!, description: (m[3] ?? m[4])! }));
const VARS = [...PROVIDERS.matchAll(/\{ name: '([A-Z_]+)', label: '([^']+)'/g)].map((m) => ({ name: m[1]!, label: m[2]! }));
const arabic = (s: string): boolean => /[؀-ۿ]/.test(s);

describe('an agent’s logins in Arabic', () => {
  it('say each login the core builds in by its id, with the core’s English kept', () => {
    expect(LOGINS.map((l) => l.id)).toEqual(expect.arrayContaining(['claude-ai-login', 'claude-token', 'anthropic-api-key', 'chat-gpt', 'opencode-account', 'opencode-chatgpt', 'opencode-copilot', 'opencode-grok', 'opencode-api-key', 'opencode-login']));
    for (const m of LOGINS) {
      expect(authMethodWords(m, 'en')).toEqual({ name: m.name, hint: m.description });
      const ar = authMethodWords(m, 'ar');
      expect(arabic(ar.name), `${m.id}: ${ar.name}`).toBe(true);
      expect(arabic(ar.hint!), `${m.id}: ${ar.hint}`).toBe(true);
    }
    expect(authMethodWords(LOGINS.find((m) => m.id === 'claude-ai-login')!, 'ar')).toEqual({ name: 'اشتراك Claude', hint: 'تسجيل الدخول بباقة Claude Pro أو Max في المتصفح.' });
  });

  it('say the setting a key login asks for, and keep an adapter’s own login as it came', () => {
    expect(VARS.map((v) => v.name)).toEqual(expect.arrayContaining(['CLAUDE_CODE_OAUTH_TOKEN', 'ANTHROPIC_API_KEY']));
    for (const v of VARS) {
      expect(authVarLabel(v, 'en')).toBe(v.label);
      expect(arabic(authVarLabel(v, 'ar')!), v.name).toBe(true);
    }
    expect(authMethodWords({ id: 'gemini-api-key', name: 'Use Gemini API key', description: 'Requires GEMINI_API_KEY' }, 'ar')).toEqual({ name: 'Use Gemini API key', hint: 'Requires GEMINI_API_KEY' });
    // the runtime's own keys for Gemini CLI and Antigravity (process.ts KEY_LOGINS) have Arabic; an adapter's own stays
    expect(authVarLabel({ name: 'GEMINI_API_KEY', label: 'Gemini API key' }, 'ar')).toBe('مفتاح Gemini API');
    expect(authVarLabel({ name: 'MISTRAL_API_KEY', label: 'Mistral key' }, 'ar')).toBe('Mistral key');
    // a login with no line has no hint in either language
    expect(authMethodWords({ id: 'claude-ai-login', name: 'Claude subscription' }, 'ar')).toEqual({ name: 'اشتراك Claude' });
  });
});
