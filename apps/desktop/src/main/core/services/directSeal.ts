// LABIB: the sign-ins of apps on their own servers (`apps.json` `direct`), sealed as the connectors' and the Vault's are
/**
 * An app's tokens (and its client secret, where it has one) as the file keeps them: one sealed text under `sealed`,
 * where the computer has something to seal with (`deps.secretBox`: the keychain, or a cloud computer's own key). With
 * none (tests), they stay as they are in the owner-only file, as before.
 */
import type { StoredDirectApp } from '../store';

export interface Box { encrypt(plain: string): string; decrypt(sealed: string): string }
interface Secrets { tokens?: StoredDirectApp['tokens']; clientSecret?: string }

/** The app as it is written: nothing secret in the clear. */
export function sealDirect(app: StoredDirectApp, box: Box | undefined): StoredDirectApp {
  const { sealed: _old, ...rest } = app;
  if (!box || !(app.tokens || app.client?.clientSecret)) return rest;
  const { tokens, client, ...open } = rest;
  const { clientSecret, ...known } = client ?? {} as NonNullable<StoredDirectApp['client']>;
  const secrets: Secrets = { ...(tokens ? { tokens } : {}), ...(clientSecret ? { clientSecret } : {}) };
  return { ...open, ...(client ? { client: known } : {}), sealed: box.encrypt(JSON.stringify(secrets)) };
}

/** The app with its secrets; `locked` when this computer's key doesn't open them: it has to be signed in to again. */
export function openDirect(app: StoredDirectApp, box: Box | undefined): { app: StoredDirectApp; locked: boolean } {
  const { sealed, ...rest } = app;
  if (!sealed) return { app: rest, locked: false };
  try {
    if (!box) throw new Error('nothing to open it with');
    const s = JSON.parse(box.decrypt(sealed)) as Secrets;
    return {
      app: { ...rest, ...(s.tokens ? { tokens: s.tokens } : {}), ...(rest.client && s.clientSecret ? { client: { ...rest.client, clientSecret: s.clientSecret } } : {}) },
      locked: false,
    };
  } catch { return { app: rest, locked: true }; }
}
