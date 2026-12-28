// @vitest-environment happy-dom
/**
 * LABIB: OpenCode's sign-ins on its Settings row. On a cloud computer its ⋯ opened as an empty box: OpenCode reads as
 * ready on its free models, and the menu held nothing there.
 */
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { FREE_MODELS_ACCOUNT, FREE_MODELS_NOTE, ProviderSchema, type Provider } from '@appubot/protocol';
import { TRANSLATIONS, addTranslations, setLocale } from '@appubot/chat-core';
import { installTranslations } from '@labib/ui/i18n';

const calls: { method: string; params: unknown }[] = [];
vi.mock('../../lib/gateway', async (orig) => {
  const real = await orig<typeof import('../../lib/gateway')>();
  const rpc = async (method: string, params: { id: string }) => { calls.push({ method, params }); return { id: params.id, state: 'waiting', startedAt: 1, url: 'https://opencode.ai/console/device', code: 'VTNG-MMJG' }; };
  return { ...real, rpc, gateway: () => ({ onAny: () => () => undefined }) };
});
const { useCloudLink } = await import('../cloud/cloudClient');
const { ProviderActions } = await import('./ProviderRow');

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const login = (id: string, vars = false) => ({ id, name: id, description: id, kind: vars ? 'env_var' as const : 'terminal' as const, ...(vars ? { vars: [{ name: 'OPENCODE_API_KEY', label: 'OpenCode API key', secret: true, optional: false }] } : {}) });
const ALL = [login('opencode-account'), login('opencode-chatgpt'), login('opencode-copilot'), login('opencode-grok'), login('opencode-login'), login('opencode-api-key', true)];
const agent = (over: Partial<Provider> = {}): Provider => ProviderSchema.parse({
  id: 'opencode', name: 'OpenCode', command: 'opencode', builtin: true, enabled: true, installed: true, authStatus: 'authenticated',
  auth: { state: 'logged_in', account: FREE_MODELS_ACCOUNT, plan: FREE_MODELS_NOTE, checkedAt: 1 }, authMethods: ALL, keysSaved: [], ...over,
});

let root: Root | undefined;
const draw = async (p: Provider, computer: 'cloud' | 'local') => {
  useCloudLink.setState({ computer });
  const el = document.body.appendChild(document.createElement('div'));
  root = createRoot(el);
  await act(async () => root!.render(createElement(ProviderActions, { provider: p })));
  return el;
};
const press = (b: Element) => act(async () => { (b as HTMLElement).click(); await new Promise((r) => setTimeout(r, 20)); });
const items = () => [...document.querySelectorAll('[role^="menuitem"]')].map((x) => x.textContent ?? '');

beforeAll(async () => { installTranslations(); addTranslations(TRANSLATIONS); setLocale('ar'); await new Promise((r) => setTimeout(r, 50)); });
afterEach(async () => { await act(async () => root?.unmount()); document.body.innerHTML = ''; setLocale('en'); useCloudLink.setState({ computer: 'local' }); });

describe('OpenCode’s row', () => {
  for (const computer of ['cloud', 'local'] as const) {
    it(`offers its plans while it is on its free models (${computer})`, async () => {
      setLocale('ar');
      const el = await draw(agent(), computer);
      await press([...el.querySelectorAll('button')].find((b) => b.textContent === 'تسجيل الدخول')!);
      const shown = items();
      expect(shown).toHaveLength(6);
      ['حساب OpenCode', 'باقة ChatGPT', 'باقة GitHub Copilot', 'حساب Grok', 'مزوّد آخر', 'مفتاح OpenCode API'].forEach((w, i) => expect(shown[i]).toContain(w));
    });
  }

  for (const computer of ['cloud', 'local'] as const) {
    it(`signs in with a link and a code, on the computer it is for (${computer})`, async () => {
      setLocale('en');
      calls.length = 0;
      const el = await draw(agent(), computer);
      await press([...el.querySelectorAll('button')].find((b) => b.textContent === 'Log in')!);
      await press([...document.querySelectorAll('[role^="menuitem"]')].find((x) => x.textContent?.startsWith('opencode-account'))!);
      expect(calls).toEqual([{ method: 'providers.deviceLogin.start', params: { id: 'opencode', methodId: 'opencode-account', ...(computer === 'local' ? { here: true } : {}) } }]);
      expect(document.body.textContent).toContain('VTNG-MMJG');
    });
  }

  it('keeps them in its account menu once signed in, on a cloud computer too', async () => {
    setLocale('en');
    const el = await draw(agent({ auth: { state: 'logged_in', account: 'OpenAI', checkedAt: 1 } }), 'cloud');
    await press(el.querySelector('button')!);
    expect(items()).toHaveLength(6);
  });

  it('offers the plans on another account that is not signed in, on a cloud computer too', async () => {
    setLocale('en');
    const el = await draw(agent({ id: 'opencode@work', name: 'OpenCode · Work', builtin: false, profile: { of: 'opencode', name: 'Work', home: '/x', source: 'appubot' }, authStatus: 'needs_auth', auth: { state: 'logged_out', checkedAt: 1 } }), 'cloud');
    await press([...el.querySelectorAll('button')].find((b) => b.textContent === 'Log in')!);
    expect(items()).toHaveLength(6);
  });

  it('shows no account button where there is nothing to do', async () => {
    const el = await draw(agent({ id: 'copilot', name: 'GitHub Copilot', auth: { state: 'logged_in', account: '@me', checkedAt: 1 }, authMethods: [login('github-login')], canLogOut: false }), 'cloud');
    expect(el.querySelectorAll('button')).toHaveLength(1); // check again
  });
});
