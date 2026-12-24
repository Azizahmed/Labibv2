/**
 * Messages the server sends people: the one-time code (to sign in, or to confirm an email), a team invite, a link that
 * sets a new password, and what happens to a kept computer. Email (mailer.ts) goes through SNDR (sndr.ts) with
 * SNDR_API_KEY, else through CranL (cranl.ts) with EMAIL_API_KEY; no SMS sender is chosen yet, and production refuses to start on the dev one (config.ts).
 */
import type { MailDoc } from './template';

export interface OtpMessage { channel: 'email' | 'sms'; to: string; code: string; /** minutes the code lives */ ttlMinutes: number; /** what it is for; absent: to sign in */ purpose?: 'verify'; /** the language of the page or app that asked; absent: it didn't say (an older app) */ locale?: 'ar' | 'en' }
export interface OtpSender { sendOtp(m: OtpMessage): Promise<void> }
export interface InviteMessage { to: string; teamName: string; invitedBy: string; link: string; /** days the link works */ ttlDays: number }
export interface InviteMailer { sendInvite(m: InviteMessage): Promise<void> }
/** The password-reset email: a link that sets a new password. With no email service the reset page says to write to support instead. */
export interface ResetMessage { to: string; link: string; ttlMinutes: number }
export interface PasswordResetMailer { readonly configured: boolean; sendReset(m: ResetMessage): Promise<void> }
export class NoResetMailer implements PasswordResetMailer {
  readonly configured = false;
  async sendReset(): Promise<void> { throw new Error('no password-reset mailer is configured'); }
}
/** development and tests: keeps the reset links, logs only that one was made */
export class DevResetMailer implements PasswordResetMailer {
  readonly configured = true;
  readonly sent: ResetMessage[] = [];
  constructor(private log: (line: string) => void = () => undefined) {}
  async sendReset(m: ResetMessage): Promise<void> { this.sent.push(m); this.log(`[reset:dev] to ${maskAddress(m.to)}: ${m.link}`); }
}

/** The email that a computer kept after its plan ended will be deleted (services/keptMail.ts writes it; `locale` null: in both languages). */
export interface KeptMessage { /** the same for the same message, however often it is asked for */ key: string; to: string; locale: 'ar' | 'en' | null; subject: string; text: string; /** what its HTML is made from (template.ts); absent: from the text */ doc?: MailDoc }
export interface KeptMailer { readonly configured: boolean; sendKept(m: KeptMessage): Promise<void> }
/** no email service is chosen: nothing is sent, and none is marked as sent (the apps show the date) */
export class NoKeptMailer implements KeptMailer {
  readonly configured = false;
  async sendKept(): Promise<void> { throw new Error('no email service is configured'); }
}
/** development and tests: keeps the emails, logs only that one was made */
export class DevKeptMailer implements KeptMailer {
  readonly configured: boolean = true;
  readonly sent: KeptMessage[] = [];
  constructor(private log: (line: string) => void = () => undefined) {}
  async sendKept(m: KeptMessage): Promise<void> { this.sent.push(m); this.log(`[kept:dev] to ${maskAddress(m.to)}: ${m.subject}`); }
}

/** `a…@example.com`, `+9665…67`: enough for a developer to tell whose code it is, without the address in the log */
export function maskAddress(to: string): string {
  const at = to.indexOf('@');
  if (at > 0) return `${to[0]}…${to.slice(at)}`;
  return to.length > 6 ? `${to.slice(0, 5)}…${to.slice(-2)}` : '…';
}

/** Logs what it would send (and keeps it, for tests). Never use with real customers: the code is in the log. */
export class DevMessenger implements OtpSender, InviteMailer {
  readonly otps: OtpMessage[] = [];
  readonly invites: InviteMessage[] = [];
  constructor(private log: (line: string) => void = (l) => console.log(l)) {}
  async sendOtp(m: OtpMessage): Promise<void> {
    this.otps.push(m);
    this.log(`[otp:dev] ${m.channel} to ${maskAddress(m.to)}: code ${m.code} (valid ${m.ttlMinutes} min)`);
  }
  async sendInvite(m: InviteMessage): Promise<void> {
    this.invites.push(m);
    this.log(`[invite:dev] to ${maskAddress(m.to)} from ${maskAddress(m.invitedBy)}: ${m.link}`);
  }
  lastCode(to: string): string | undefined { return [...this.otps].reverse().find((o) => o.to === to)?.code; }
}

/** Refuses to send: what production has until a real sender is configured, so a missing one fails loudly. */
export class UnconfiguredMessenger implements OtpSender, InviteMailer {
  async sendOtp(): Promise<void> { throw new Error('no OTP sender is configured (OTP_SENDER)'); }
  async sendInvite(): Promise<void> { throw new Error('no invite mailer is configured'); }
}
