/**
 * Moving an account to another email (the address is the way in, so this is the account's key). Two ways to start it, one
 * way to finish it:
 *
 * - its person asks on the account page, after proving it is them (a code to the address it has now, or Google), or
 * - an owner of the panel starts it for someone who lost that address, once they have made sure who it is.
 *
 * Either way a link goes to the new address, and only pressing the button behind it moves the account: whoever can't open
 * that mailbox changes nothing. The old address is told when it is asked for and again when it is done, so a change nobody
 * wanted is noticed. When it is done every session ends and the Google account of the old address no longer signs in.
 */
import type { Ctx } from '../context';
import { UniqueViolation } from '../db/table';
import type { AccountRow } from '../db/tables';
import { E } from '../errors';
import { bodyText, named, namedAddress, subjectLine, type MailDoc, type MailLang, type MailPart } from '../adapters/messaging/template';
import { DAY, errMessage, newId, openPayload, sha256hex, signPayload } from '../util';
import { parseIdentifier, type AuthService } from './auth';

const LINK_MS = DAY;
/** how many changes are asked for in a day on one account: each writes to two mailboxes */
const ASKS_A_DAY = 5;
interface Pass { k: 'email'; a: string; f: string; t: string; n: string; e: number; [x: string]: unknown }

export type EmailRefusal = 'same' | 'taken' | 'operator';

export class AccountEmailService {
  constructor(private ctx: Ctx, private auth: AuthService, private isOperator: (a: AccountRow) => Promise<boolean>) {}

  /** why this account can't move to that address; null: it can */
  async refusal(a: AccountRow, to: string): Promise<EmailRefusal | null> {
    if (to === a.email.toLowerCase()) return 'same';
    if (await this.isOperator(a)) return 'operator';
    return (await this.ctx.repo.accounts.one({ email: to })) ? 'taken' : null;
  }
  address(raw: string): string {
    const id = parseIdentifier(raw);
    if (!id || id.kind !== 'email') throw E.badEmail();
    return id.value;
  }

  /** send the link; the caller has checked who asks and that nothing refuses it */
  async start(a: AccountRow, to: string, by: 'person' | 'operator'): Promise<void> {
    const { ctx } = this;
    if (!ctx.keptMailer.configured) throw E.notFound('This server can’t send email.');
    let place = false;
    for (let i = 0; i < ASKS_A_DAY && !place; i++) place = await ctx.repo.beat(`email-change:${a.id}:${i}`, ctx.clock(), DAY);
    if (!place) throw E.rateLimited(3600, 'You asked for this many times today. Try again tomorrow.');
    const n = newId('ech');
    const t = signPayload(ctx.config.serverSecret, { k: 'email', a: a.id, f: sha256hex(a.email), t: to, n, e: ctx.clock() + LINK_MS } satisfies Pass);
    const link = `${ctx.config.publicUrl}/change-email?t=${encodeURIComponent(t)}`;
    await this.mail(`${n}-new`, to, a, {
      ar: { heading: 'أكّد بريدك الجديد في لبيب', blocks: [{ p: `طُلب نقل حساب لبيب إلى هذا البريد: ${namedAddress(to)}.` }, { link: { label: 'تأكيد البريد', href: link } }, { note: 'يعمل الرابط خلال 24 ساعة. إذا لم تطلب ذلك فتجاهل الرسالة، ولن يتغير شيء.' }] },
      en: { heading: 'Confirm your new email for Labib', blocks: [{ p: `Someone asked to move a Labib account to this address: ${namedAddress(to)}.` }, { link: { label: 'Confirm this email', href: link } }, { note: 'The link works for 24 hours. If you didn’t ask for this, ignore this email and nothing changes.' }] },
    });
    // the old address: only told, and a mailbox that is gone stops nothing
    await this.told(`${n}-old`, a.email, a, {
      ar: { heading: 'طُلب تغيير بريد حسابك في لبيب', blocks: [{ p: `سينتقل الحساب إلى ${named(hint(to))} بعد تأكيده من ذلك البريد.` }, { p: `إذا لم تطلب ذلك فراسلنا فورا على ${ctx.config.SUPPORT_EMAIL}.` }] },
      en: { heading: 'Someone asked to change your Labib email', blocks: [{ p: `The account moves to ${named(hint(to))} once it is confirmed from that address.` }, { p: `If this wasn’t you, write to us at once at ${ctx.config.SUPPORT_EMAIL}.` }] },
    });
    ctx.log(`account ${a.id}: a change of its email was asked for (${by})`);
  }

  /** what a link is for, while it is good */
  async read(token: string): Promise<{ account: AccountRow; to: string } | null> {
    const p = openPayload<Pass>(this.ctx.config.serverSecret, token);
    if (!p || p.k !== 'email' || p.e <= this.ctx.clock()) return null;
    const a = await this.ctx.repo.accounts.get(p.a);
    // (another change was finished since, or the account was closed: this link is for an account that isn't so any more)
    return a && !a.deletedAt && !a.suspended && sha256hex(a.email) === p.f ? { account: a, to: p.t } : null;
  }

  /** the button behind the link was pressed: the account is the new address's now */
  async finish(token: string): Promise<AccountRow | null> {
    const r = await this.read(token);
    if (!r) return null;
    const { ctx } = this, old = r.account;
    if (await this.refusal(old, r.to)) return null;
    let a: AccountRow | undefined;
    try { a = await ctx.repo.accounts.update(old.id, { email: r.to, emailVerified: true }); } catch (e) { if (e instanceof UniqueViolation) return null; throw e; }
    // whoever had the old mailbox, its Google account or a session comes in no more
    await ctx.repo.identities.deleteWhere({ accountId: old.id });
    await ctx.repo.passwords.delete(old.id);
    await ctx.repo.otps.deleteWhere({ identifier: old.email });
    await ctx.repo.appRequests.deleteWhere({ accountId: old.id });
    await this.auth.endSessions(old.id);
    ctx.log(`account ${old.id}: its email was changed`);
    await this.told(`email-done-${sha256hex(token).slice(0, 40)}`, old.email, old, {
      ar: { heading: 'تغيّر بريد حسابك في لبيب', blocks: [{ p: `انتقل الحساب إلى ${named(hint(r.to))}، وخرج من كل الأجهزة.` }, { p: `إذا لم تفعل ذلك فراسلنا فورا على ${ctx.config.SUPPORT_EMAIL}.` }] },
      en: { heading: 'Your Labib email was changed', blocks: [{ p: `The account moved to ${named(hint(r.to))} and was signed out everywhere.` }, { p: `If this wasn’t you, write to us at once at ${ctx.config.SUPPORT_EMAIL}.` }] },
    });
    return a ?? null;
  }

  private async told(key: string, to: string, a: AccountRow, words: Record<MailLang, Omit<MailPart, 'lang'>>): Promise<void> {
    await this.mail(key, to, a, words).catch((e) => this.ctx.log(`account ${a.id}: the old address was not told of its new email: ${errMessage(e)}`));
  }
  private async mail(key: string, to: string, a: AccountRow, words: Record<MailLang, Omit<MailPart, 'lang'>>): Promise<void> {
    const langs: MailLang[] = a.locale === 'en' ? ['en'] : a.locale === 'ar' ? ['ar'] : ['ar', 'en'];
    const parts = langs.map((lang) => ({ lang, ...words[lang] }));
    const doc: MailDoc = { parts, preview: (parts[0]!.blocks[0] as { p: string }).p, why: { ar: 'وصلتك هذه الرسالة لأن بريدك مرتبط بحساب في لبيب.', en: 'You got this because your address is linked to a Labib account.' } };
    try { await this.ctx.keptMailer.sendKept({ key: `email-${key}`, to, locale: a.locale === 'en' ? 'en' : 'ar', subject: subjectLine(parts.map((p) => p.heading).join(' | ')), text: bodyText(doc), doc }); } catch (e) {
      this.ctx.log(`account ${a.id}: an email about its new address was not sent: ${errMessage(e)}`);
      throw E.providerError('The email couldn’t be sent. Try again in a minute.');
    }
  }
}

/** `a…@example.com`: enough for its person to know it, not enough for a stranger who reads the old mailbox */
const hint = (a: string): string => `${a[0]}…${a.slice(a.indexOf('@'))}`;
