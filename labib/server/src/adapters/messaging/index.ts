/**
 * Messages the server sends people: the one-time sign-in code (email or SMS) and a team invite (email).
 * Real senders (docs/PLAN.md, 5.1: Unifonic or Taqnyat for SMS, an email service for email) are the owner's to choose and
 * configure; none is implemented here, and production refuses to start on the dev one (config.ts).
 */
export interface OtpMessage { channel: 'email' | 'sms'; to: string; code: string; /** minutes the code lives */ ttlMinutes: number }
export interface OtpSender { sendOtp(m: OtpMessage): Promise<void> }
export interface InviteMessage { to: string; teamName: string; invitedBy: string; link: string }
export interface InviteMailer { sendInvite(m: InviteMessage): Promise<void> }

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
