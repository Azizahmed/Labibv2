/**
 * LABIB: confirming the account's email from inside the app (docs/contracts/backend-api.md, "Whose email it is"). All of
 * it shows only while the account says `confirmEmail`: a server that can't send a code, or one from before it, says
 * nothing, and then neither does the app.
 */
import { create } from 'zustand';
import type { CloudAccount, CloudEmailCode, CloudEmailConfirm } from '@appubot/protocol';
import { t } from '@appubot/chat-core';
import { GatewayError } from '../../lib/gateway';
import { pushToast, ui, type Toast } from '../../lib/store';
import { cloudCall, useCloud } from './cloudAccount';

/** the refusal every action that needs a confirmed email answers with */
const UNVERIFIED = 'email_unverified';

/** "Verified" / "Not verified" beside the address; null where the server doesn't say, or gives no way to change it */
export function emailStatus(account: CloudAccount | undefined): 'verified' | 'unverified' | null {
  if (account?.emailVerified) return 'verified';
  return account?.confirmEmail ? 'unverified' : null;
}

/** when another code may be asked for: one for the settings row and the dialog */
export const useCodeWait = create<{ until: number }>()(() => ({ until: 0 }));
const waitFor = (seconds: number | undefined): void => { if (seconds) useCodeWait.setState({ until: Date.now() + seconds * 1000 }); };

export async function askEmailCode(): Promise<CloudEmailCode['state']> {
  const r = await cloudCall('cloudAccount.emailCode', {}, { timeoutMs: 40_000 });
  waitFor(r.wait);
  return r.state;
}

export async function sendEmailCode(code: string, password?: string): Promise<CloudEmailConfirm['state']> {
  const r = await cloudCall('cloudAccount.confirmEmail', { code, ...(password ? { password } : {}) }, { timeoutMs: 40_000 });
  if (r.state === 'verified') {
    useCodeWait.setState({ until: 0 });
    // the core's own word on it follows; the row says so already
    useCloud.setState((s) => (s.view?.account ? { view: { ...s.view, account: { ...s.view.account, emailVerified: true, confirmEmail: undefined } } } : {}));
    pushToast({ title: t('labib.acct.email.done'), level: 'success' });
  }
  return r.state;
}

/** the code as typed or pasted: Arabic digits too, spaces and dashes dropped */
export const codeDigits = (raw: string): string => raw
  .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x660)).replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x6f0))
  .replace(/\D/g, '').slice(0, 6);

export const openConfirmEmail = (): void => ui.openModal({ kind: 'confirm-email' });
export const canConfirmEmail = (): boolean => !!useCloud.getState().view?.account?.confirmEmail;

/** a refusal for an unconfirmed email gets the way to confirm it on its notice */
export function emailActions(e: unknown): Pick<Toast, 'actions'> {
  if (!(e instanceof GatewayError) || e.code !== UNVERIFIED || !canConfirmEmail()) return {};
  return { actions: [{ label: t('labib.acct.email.title'), primary: true, onClick: openConfirmEmail }] };
}
