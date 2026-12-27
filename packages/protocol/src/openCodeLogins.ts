/**
 * LABIB: the plans a person signs in to through OpenCode, inside the app (Settings › Agents). OpenCode is a front for
 * many model providers, and its own `opencode auth login` asks which one in a menu only a terminal can show. Each login
 * here names its provider and way in, so OpenCode prints a link and a one-time code instead, on this computer and on a
 * cloud one alike (`providers.deviceLogin.start`). Checked with OpenCode 2.6.7 and an empty home, 2026-12-27.
 */

/** a login's id -> what OpenCode calls its provider (`name`: in its list of accounts) and its way in, with the answers it would ask for */
const SIGN_INS: Readonly<Record<string, { provider: string; name: string; method: string; answers?: readonly string[] }>> = {
  // OpenCode's own account: its Go plan and its pay-as-you-go (Zen) models
  'opencode-account': { provider: 'opencode', name: 'OpenCode', method: 'device' },
  'opencode-chatgpt': { provider: 'openai', name: 'OpenAI', method: 'chatgpt-headless' },
  'opencode-copilot': { provider: 'github-copilot', name: 'GitHub Copilot', method: 'device', answers: ['deploymentType=github.com'] },
  'opencode-grok': { provider: 'xai', name: 'xAI', method: 'device' },
};

/** the variable OpenCode reads a pasted key from: one key for its Go and Zen models */
export const OPENCODE_KEY_VAR = 'OPENCODE_API_KEY';

/** `methodId` is one of OpenCode's logins that shows a link and a code (not its own menu, nor a key) */
export const isOpenCodeSignIn = (methodId: string | undefined): boolean => !!methodId && Object.hasOwn(SIGN_INS, methodId);

/** the account it adds, as OpenCode's own list names it ("OpenCode", "GitHub Copilot"); undefined for any other login */
export const openCodeSignInName = (methodId: string | undefined): string | undefined => (isOpenCodeSignIn(methodId) ? SIGN_INS[methodId!]!.name : undefined);

/** the arguments that run it, or undefined for any other login; `--standalone` leaves no background service behind */
export function openCodeSignInArgs(methodId: string | undefined): string[] | undefined {
  if (!isOpenCodeSignIn(methodId)) return undefined;
  const s = SIGN_INS[methodId!]!;
  return ['auth', 'login', s.provider, '--method', s.method, ...(s.answers ?? []).flatMap((a) => ['--answer', a]), '--standalone'];
}
