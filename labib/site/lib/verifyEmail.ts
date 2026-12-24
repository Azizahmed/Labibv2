/** Confirming the account's email on the subscriber's page: the server's answers, and what the page says for each. */
import { apiFetch, ApiClientError } from './api';
import { signInWithCode } from './signIn';
import type { Lang } from './strings';

export interface AccountEmail {
  email: string;
  emailVerified?: boolean;
  /** only while it isn't confirmed and the server can send a code */
  confirmEmail?: { password: boolean; codeUntil?: number };
}

/** what to show beside the address; null: the server doesn't say, or there is no way to change it here */
export function emailStatus(a: AccountEmail): 'verified' | 'unverified' | null {
  if (a.emailVerified) return 'verified';
  return a.confirmEmail ? 'unverified' : null;
}

export type EmailSaid = 'verified' | 'sent' | 'wait' | 'tooMany' | 'code' | 'expired' | 'undeliverable' | 'needed' | 'failed';

export const EMAIL_WORDS = {
  ar: {
    yes: 'مؤكَّد', no: 'غير مؤكَّد', title: 'أكّد بريدك الإلكتروني',
    why: 'قبل تأكيده لا يمكنك الاشتراك في باقة ولا الانضمام إلى فريق ولا دعوة أحد.',
    others: 'عند التأكيد تخرج الأجهزة الأخرى من هذا الحساب وتتوقف كلمة المرور القديمة. يمكنك الدخول منها من جديد برمز.',
    ask: 'أرسل لي رمزا', again: 'أرسل رمزا آخر', code: 'الرمز من 6 أرقام', confirm: 'تأكيد',
    in: (s: number) => (s > 90 ? `رمز آخر بعد ${Math.ceil(s / 60)} د` : `رمز آخر بعد ${s} ث`),
    said: {
      verified: 'تم تأكيد بريدك الإلكتروني.',
      sent: 'أرسلنا رمزا من 6 أرقام إلى بريدك. إن لم تجده فابحث في مجلد الرسائل غير المرغوبة.',
      wait: 'انتظر قليلا قبل طلب رمز آخر، فقد يكون آخر رمز أرسلناه في طريقه إليك.',
      tooMany: 'محاولات كثيرة. انتظر قليلا ثم حاول مرة أخرى.',
      code: 'الرمز غير صحيح. تحقّق منه وحاول مرة أخرى.',
      expired: 'انتهت صلاحية هذا الرمز. اطلب رمزا آخر.',
      undeliverable: 'لا يمكن إيصال رسائلنا إلى هذا البريد. تأكد من صحته، أو راسلنا: {support}',
      needed: 'أكّد بريدك الإلكتروني أولا، من أعلى هذه الصفحة.',
      failed: 'لم ينجح ذلك. حاول مرة أخرى بعد قليل.',
    } satisfies Record<EmailSaid, string>,
  },
  en: {
    yes: 'Verified', no: 'Not verified', title: 'Verify your email',
    why: 'Until it’s verified, you can’t buy a plan, join a team or invite anyone.',
    others: 'When you verify, other devices are signed out of this account and its old password stops working. You can sign in on them again with a code.',
    ask: 'Send me a code', again: 'Send another code', code: '6-digit code', confirm: 'Verify',
    in: (s: number) => (s > 90 ? `Another code in ${Math.ceil(s / 60)} min` : `Another code in ${s} s`),
    said: {
      verified: 'Your email is verified.',
      sent: 'We sent a 6-digit code to your email. If you can’t find it, look in the spam folder.',
      wait: 'Wait a little before asking for another code. The last one we sent may still be on its way.',
      tooMany: 'Too many tries. Wait a little, then try again.',
      code: 'That code isn’t right. Check it and try again.',
      expired: 'That code has expired. Send another one.',
      undeliverable: 'Our email can’t be delivered to this address. Check that it’s right, or write to us: {support}',
      needed: 'Verify your email first, at the top of this page.',
      failed: 'That didn’t work. Try again in a moment.',
    } satisfies Record<EmailSaid, string>,
  },
} satisfies Record<Lang, unknown>;

const ENDED = 401;

/** a code to the account's own email; `wait`: seconds until another may be asked for */
export async function askCode(token: string, locale: Lang): Promise<{ said: EmailSaid; wait?: number }> {
  try {
    const r = await apiFetch<{ emailVerified?: boolean; waitSeconds?: number }>('/v1/account/verify-email/request', { token, body: { locale } });
    return r.emailVerified ? { said: 'verified' } : { said: 'sent', wait: r.waitSeconds ?? 30 };
  } catch (e) {
    if (!(e instanceof ApiClientError)) return { said: 'failed' };
    if (e.status === ENDED) throw e;
    if (e.status === 429) return { said: 'wait', wait: e.retryAfter ?? 30 };
    return { said: e.reason === 'undeliverable' ? 'undeliverable' : 'failed' };
  }
}

/**
 * The code confirms the email. An account that has a password was made by whoever typed the address, not surely its owner,
 * so there the code is a sign-in: the server hands the account to the person who proved the address, ends every session
 * and the password with it, and this browser goes on with the new `token` (contract 2.1, "Whose email it is").
 */
export async function confirmCode(token: string, account: AccountEmail, code: string): Promise<EmailSaid | { token: string }> {
  if (account.confirmEmail?.password) {
    const r = await signInWithCode(account.email, code);
    if (r.token !== null) return { token: r.token };
    return r.said === 'code' || r.said === 'expired' ? r.said : r.said === 'rate' ? 'tooMany' : 'failed';
  }
  try {
    await apiFetch('/v1/account/verify-email', { token, body: { code } });
    return 'verified';
  } catch (e) {
    if (!(e instanceof ApiClientError)) return 'failed';
    if (e.status === ENDED) throw e;
    if (e.status === 429) return 'tooMany';
    return e.reason === 'code' || e.reason === 'expired' ? e.reason : 'failed';
  }
}
