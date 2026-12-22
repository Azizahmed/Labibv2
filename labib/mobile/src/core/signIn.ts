/** A browser asking to sign in (Labib in Chrome), as the phone shows it: which words, the code in two halves, the time left. */
import type { MessageKey } from './i18n';
import type { SignInItem } from './store';

export interface SignInView { title: MessageKey; body: MessageKey; device: string; code: string; detail: string }

export function signInView(r: SignInItem): SignInView {
  const connect = r.kind === 'connect';
  return {
    title: connect ? 'signIn.titleConnect' : 'signIn.title', body: connect ? 'signIn.bodyConnect' : 'signIn.body',
    device: r.device.name, code: `${r.code.slice(0, 3)} ${r.code.slice(3)}`,
    detail: [r.device.browser, r.device.os].filter(Boolean).join(' · '),
  };
}

/** "2:05"; empty once it ended */
export function timeLeft(expiresAt: number, now: number): string {
  const s = Math.ceil((expiresAt - now) / 1000);
  return s <= 0 ? '' : `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}
