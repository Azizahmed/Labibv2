/**
 * LABIB: the places the third release check found still in English, in the preview (release check 6cb8435, Found B):
 * `?opencode=free` has OpenCode on its free models with no account (setup's row: "Ready · No account needed") and
 * Codex signed in with an API key; `?failure=pool` ends Appu's main chat with a turn the cloud computer's network hold
 * refused because every session group still runs a program (the failure card and the core's words under it).
 */
import { FREE_MODELS_ACCOUNT, FREE_MODELS_NOTE, newId, type AuthMethod, type Message } from '@appubot/protocol';
import { NET_GID_POOL, refusalText } from '@labib/outward';
import type { MockGateway } from './MockGateway';
import { IDS } from './mockIds';

/** OpenCode's logins as the core lists them (agent-runtime `builtinLogins`) */
const OPENCODE_LOGINS: AuthMethod[] = [
  { id: 'opencode-account', name: 'OpenCode account', description: 'Your OpenCode Go plan or Zen balance.', kind: 'terminal' },
  { id: 'opencode-chatgpt', name: 'ChatGPT plan', description: 'Use your ChatGPT Plus or Pro plan in OpenCode.', kind: 'terminal' },
  { id: 'opencode-copilot', name: 'GitHub Copilot plan', description: 'Use the GitHub account that has your Copilot plan.', kind: 'terminal' },
  { id: 'opencode-grok', name: 'Grok account', description: 'Use your Grok account in OpenCode.', kind: 'terminal' },
  { id: 'opencode-login', name: 'Another provider', description: 'Choose from OpenCode’s own list, in its window.', kind: 'terminal' },
  { id: 'opencode-api-key', name: 'OpenCode API key', description: 'A key from your OpenCode console, for the Go plan or Zen.', kind: 'env_var', vars: [{ name: 'OPENCODE_API_KEY', label: 'OpenCode API key', secret: true, optional: false }], link: 'https://opencode.ai/console' },
];

/** Before the first `hello`: what the snapshot carries. */
export function seedLeftovers(g: MockGateway): void {
  const q = new URLSearchParams(location.search);
  if (q.get('opencode') === 'free') {
    const now = Date.now();
    g.db.providers = g.db.providers.map((p) => (
      p.id === 'opencode' ? { ...p, authMethods: OPENCODE_LOGINS, enabled: true, installed: true, authStatus: 'authenticated' as const, auth: { state: 'logged_in' as const, account: FREE_MODELS_ACCOUNT, plan: FREE_MODELS_NOTE, checkedAt: now } }
        : p.id === 'codex' ? { ...p, enabled: true, installed: true, authStatus: 'authenticated' as const, auth: { state: 'logged_in' as const, plan: 'API key', checkedAt: now } }
          : p
    ));
  }
  if (q.get('failure') === 'pool') {
    const at = Date.now() - 30_000;
    const error = refusalText('netPoolFull', { n: NET_GID_POOL });
    const failed: Message = { id: newId('msg'), threadId: IDS.main, role: 'agent', parts: [], status: 'error', error, via: 'desktop', createdAt: at, updatedAt: at };
    g.threadMessages(IDS.main).push(failed);
    const t = g.db.threads.find((x) => x.id === IDS.main);
    if (t) { t.lastActiveAt = Date.now(); t.status = 'error'; }
  }
}
