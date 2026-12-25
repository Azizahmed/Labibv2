/**
 * Every email the server can send, with example data, as the service gets it: written by the server's own code, handed to
 * a service that isn't there. For the tests (emails.test.ts) and the preview (scripts/email-preview.ts). A new email is
 * added here.
 */
import type { Mail } from '../src/adapters/messaging/mailer';
import { ALERT_BREAK, alertDoc } from '../src/adapters/messaging/template';
import { SndrMailer } from '../src/adapters/messaging/sndr';
import type { KeptMessage } from '../src/adapters/messaging';
import type { Ctx } from '../src/context';
import type { AlertRow } from '../src/db/tables';
import { Alerts } from '../src/services/alerts';
import { deletionMail, type DeletionStep } from '../src/services/deletionMail';
import { FIRST, keptMail, type KeptMailFacts } from '../src/services/keptMail';
import { planMail, type PlanMailFacts, type PlanMailWhat } from '../src/services/planMail';
import { periodAmount } from '../src/plans';
import { DAY, MINUTE } from '../src/util';

export type ExampleMail = Pick<Mail, 'to' | 'subject' | 'text' | 'html'>;
export interface Example { id: string; name: string; langs: 'ar' | 'en' | 'both'; alert?: boolean; mail: ExampleMail }

export const RUN = 'https://run.labib.bot';
const TO = 'sara@example.com';
const NOW = Date.parse('2027-02-01T09:00:00Z');

/** what one call of a mailer hands to the service */
export async function caught(f: (m: SndrMailer) => Promise<void>): Promise<ExampleMail> {
  let body: (Omit<ExampleMail, 'to'> & { to: string[] }) | null = null;
  await f(new SndrMailer({
    apiKey: 'none', from: 'Labib <support@labib.bot>', baseUrl: 'https://none.test',
    fetch: (async (_: string, init: RequestInit) => { body = JSON.parse(String(init.body)); return Response.json({}, { status: 202 }); }) as unknown as typeof fetch,
  }));
  return { ...body!, to: body!.to[0]! };
}

const alertRow = (o: Partial<AlertRow> & { id: string; title: string; texts: string[] }): AlertRow => ({
  seen: 1, openedAt: NOW - 3 * 60 * MINUTE, lastSeenAt: NOW, confirmMs: 0, quietMs: null, clearSince: null, closedAt: null, lastToldAt: null, mails: 0, outbox: null,
  ...o, items: o.texts.map((text, i) => ({ key: String(i), text, at: NOW, told: false })),
});
const alerts = new Alerts(null as unknown as Ctx);
const alertMail = (subject: string, text: string): KeptMessage => ({ key: 'alert', to: 'ops@example.com', locale: 'en', subject, text, doc: alertDoc(subject, text) });

export async function examples(): Promise<Example[]> {
  const out: Example[] = [];
  const add = async (id: string, name: string, langs: Example['langs'], f: (m: SndrMailer) => Promise<void>, alert = false) => { out.push({ id, name, langs, mail: await caught(f), ...(alert ? { alert } : {}) }); };

  await add('sign-in-code', 'Sign-in code', 'both', (m) => m.sendCode(TO, '481502', 10));
  await add('verify-code', 'Confirm your email', 'both', (m) => m.sendVerifyCode(TO, '730916', 10));
  // from a page that says its language, which is every page of ours; both only for older apps
  for (const l of ['ar', 'en'] as const) {
    await add(`sign-in-code-${l}`, `Sign-in code (${l})`, l, (m) => m.sendCode(TO, '481502', 10, l));
    await add(`verify-code-${l}`, `Confirm your email (${l})`, l, (m) => m.sendVerifyCode(TO, '730916', 10, l));
  }
  await add('invite', 'Team invite', 'both', (m) => m.sendInvite({ to: TO, teamName: 'فريق المبيعات', invitedBy: 'khalid@example.com', link: `${RUN}/invite?token=invtok_example`, ttlDays: 14 }));
  await add('invite-latin', 'Team invite, a Latin name', 'both', (m) => m.sendInvite({ to: TO, teamName: 'Najd Trading (2027)', invitedBy: 'khalid@example.com', link: `${RUN}/invite?token=invtok_example`, ttlDays: 14 }));
  await add('reset', 'Password reset', 'both', (m) => m.sendReset({ to: TO, link: `${RUN}/reset-password?t=example`, ttlMinutes: 30 }));

  const kept = (locale: KeptMailFacts['locale'], reminder: number, o: Partial<KeptMailFacts> = {}) => keptMail({
    computerId: 'cmp_example', to: TO, locale, reminder, now: NOW, deleteAt: NOW + (reminder === FIRST ? 60 : reminder) * DAY, onHold: false, link: `${RUN}/account`, ...o,
  });
  for (const l of ['ar', 'en', null] as const) {
    const s = l ?? 'both';
    await add(`kept-first-${s}`, 'Plan ended, everything is kept', s, (m) => m.sendKept(kept(l, FIRST)));
    await add(`kept-30-${s}`, 'Deleted in 30 days', s, (m) => m.sendKept(kept(l, 30, { movesBack: true })));
    await add(`kept-7-${s}`, 'Deleted in 7 days, a payment that failed', s, (m) => m.sendKept(kept(l, 7, { onHold: true })));
    await add(`kept-1-${s}`, 'Deleted tomorrow, a team’s', s, (m) => m.sendKept(kept(l, 1, { team: l === 'en' ? 'Najd Trading' : 'فريق المبيعات' })));
  }
  const gone = (l: 'ar' | 'en' | null, what: DeletionStep) => deletionMail({ accountId: 'acc_example', to: TO, locale: l, what, at: NOW + 14 * DAY, link: `${RUN}/account/delete`, support: 'support@labib.bot' });
  for (const l of ['ar', 'en', null] as const) {
    const s = l ?? 'both';
    await add(`deletion-asked-${s}`, 'Account deletion asked for', s, (m) => m.sendKept(gone(l, 'asked')));
    await add(`deletion-undone-${s}`, 'Account deletion called off', s, (m) => m.sendKept(gone(l, 'undone')));
    await add(`deletion-done-${s}`, 'Account deleted', s, (m) => m.sendKept(gone(l, 'deleted')));
  }

  const TEAM = { ar: 'فريق المبيعات', en: 'Najd Trading' };
  const plan = (l: 'ar' | 'en' | null, what: PlanMailWhat, team = false): PlanMailFacts => ({
    key: 'example', to: TO, locale: l, what, ...(team ? { team: TEAM[l ?? 'ar'] } : {}), account: `${RUN}/account${team ? '/teams/team_example' : ''}`, app: `${RUN}/app`, support: 'support@labib.bot',
  });
  const [starter, pro, seats] = [periodAmount('starter', 'monthly'), periodAmount('pro', 'yearly'), periodAmount('team', 'monthly', 3)];
  const month = NOW + 30 * DAY;
  for (const l of ['ar', 'en', null] as const) {
    const s = l ?? 'both';
    const mail = (id: string, name: string, what: PlanMailWhat, team = false) => add(`plan-${id}-${s}`, name, s, (m) => m.sendKept(planMail(plan(l, what, team))));
    await mail('failed', 'Renewal not paid', { kind: 'failed', plan: 'starter', dueAt: NOW, amount: starter, retryHours: 12, stopsAt: NOW + 3 * DAY, keepDays: 60 });
    await mail('failed-team', 'Renewal not paid, a team’s', { kind: 'failed', plan: 'team', dueAt: NOW, amount: seats, retryHours: 12, stopsAt: NOW + 3 * DAY, keepDays: 60 }, true);
    await mail('failed-no-card', 'Renewal not paid, no saved card', { kind: 'failed', plan: 'starter', dueAt: NOW, amount: starter, retryHours: null, stopsAt: NOW + 3 * DAY, keepDays: 60 });
    await mail('offer', 'The pre-launch price ends', { kind: 'offer', plan: 'starter', from: 4_400, to: starter, at: NOW + 7 * DAY });
    await mail('offer-no-card', 'The pre-launch price ends, no saved card', { kind: 'offer', plan: 'starter', from: 4_400, to: starter, at: NOW + 7 * DAY, noCard: true });
    await mail('started-no-card', 'Plan paid for, the saved card not here yet', { kind: 'started', plan: 'starter', interval: 'monthly', amount: starter, next: { at: month, amount: starter, noCard: true } });
    await mail('started', 'Plan paid for, at the pre-launch price', { kind: 'started', plan: 'starter', interval: 'monthly', amount: 4_400, next: { at: month, amount: starter }, offer: 'thisMonth' });
    await mail('started-year', 'Plan paid for, a year', { kind: 'started', plan: 'pro', interval: 'yearly', amount: pro, next: { at: NOW + 365 * DAY, amount: pro } });
    await mail('started-team', 'Plan paid for, a team’s', { kind: 'started', plan: 'team', interval: 'monthly', amount: seats, seats: 3, next: { at: month, amount: seats } }, true);
    await mail('started-trial', 'Trial begun (off today)', { kind: 'started', plan: 'starter', interval: 'monthly', amount: 100, trialEndsAt: NOW + 7 * DAY, next: { at: NOW + 7 * DAY, amount: 4_400 }, offer: { regular: starter, from: NOW + 37 * DAY } });
    await mail('cancelled', 'Renewal cancelled', { kind: 'cancelled', plan: 'starter', endsAt: month, keepDays: 60 });
    await mail('cancelled-team', 'Renewal cancelled, a team’s', { kind: 'cancelled', plan: 'team', endsAt: month, keepDays: 60 }, true);
    await mail('refund', 'Refund of all of it: the plan ended', { kind: 'refund', amount: starter, paid: starter, paidAt: NOW - 3 * DAY, of: 'checkout', plan: 'starter', ended: { keptUntil: NOW + 60 * DAY } });
    await mail('refund-team', 'Refund of all of it, a team’s: the plan ended', { kind: 'refund', amount: seats, paid: seats, paidAt: NOW - 3 * DAY, of: 'renewal', ended: { keptUntil: NOW + 60 * DAY } }, true);
    await mail('refund-goes-on', 'Refund of part, the plan goes on', { kind: 'refund', amount: 4_000, paid: starter, paidAt: NOW - 3 * DAY, of: 'checkout', plan: 'starter', next: { at: month, amount: starter } });
    await mail('refund-no-card', 'Refund of part, no saved card', { kind: 'refund', amount: 4_000, paid: starter, paidAt: NOW - 3 * DAY, of: 'checkout', plan: 'starter', next: { at: month, amount: starter, noCard: true } });
    await mail('refund-part', 'Refund of part, a team’s', { kind: 'refund', amount: 10_050, paid: seats, paidAt: NOW - 3 * DAY, of: 'renewal' }, true);
    await mail('refund-voice', 'Refund of extra voice time', { kind: 'refund', amount: 1_900, paid: 1_900, paidAt: NOW - 3 * DAY, of: 'voice_hour' });
    await mail('card-off', 'Card taken off a team’s plan, to its person', { kind: 'cardOff', yours: true, paidUntil: month }, true);
    await mail('card-off-admins', 'Card taken off a team’s plan, to the admins', { kind: 'cardOff', yours: false, plan: 'business', paidUntil: month, stopsAt: month + 3 * DAY }, true);
    await mail('card-off-own', 'Its person took the card off, to the admins', { kind: 'cardOff', yours: false, why: 'own', plan: 'business', paidUntil: month, stopsAt: month + 3 * DAY }, true);
    await mail('card-off-left', 'Its person isn’t on the team any more, to the admins', { kind: 'cardOff', yours: false, why: 'left', plan: 'business', paidUntil: month, stopsAt: month + 3 * DAY }, true);
    await mail('card-off-due', 'The same, with a payment due', { kind: 'cardOff', yours: false, plan: 'business', paidUntil: null, stopsAt: NOW + 2 * DAY }, true);
    await mail('card-off-hold', 'The same, with the computer stopped', { kind: 'cardOff', yours: false, plan: 'business', paidUntil: null, stopsAt: null }, true);
    await mail('free', 'Free plan, no end', { kind: 'free', plan: 'starter', until: null, keepDays: 60, replacedPaid: false });
    await mail('free-until', 'Free plan with an end, in place of a paid one', { kind: 'free', plan: 'pro', until: NOW + 90 * DAY, keepDays: 60, replacedPaid: true });
  }

  const down = alertRow({ id: 'host:host1:down', title: 'The server host1 doesn’t answer', texts: ['host1: connect ECONNREFUSED. Its computers can’t be reached, made or woken'] });
  const paid = alertRow({ id: 'computer.not_applied', title: 'A cloud computer was not set up or resized', quietMs: DAY, texts: [
    'computer cmp_Example0001: could not be made. order ord_Example0001 (checkout, 4400 halalas) paid for it: refund it (pnpm --filter @labib/server refund ord_Example0001) or apply it by hand',
    'computer cmp_Example0002: could not be resized. no payment was charged for it',
  ] });
  const written = [alerts.write(down, 'open'), alerts.write(paid, 'more'), alerts.write(down, 'reminder'), alerts.write(down, 'over')];
  const names = ['Alert: a problem', 'Alert: more of it', 'Alert: still a problem', 'Alert: over'];
  for (const [i, id] of ['open', 'more', 'reminder', 'over'].entries()) await add(`alert-${id}`, names[i]!, 'en', (m) => m.sendKept(alertMail(written[i]!.subject, written[i]!.text)), true);
  const digest = `Many alerts today, so these come together, every 4 hours at most.\n\n${[written[1]!, written[3]!].map((w) => `${w.subject}\n${w.text}`).join(ALERT_BREAK)}`;
  await add('alert-digest', 'Alerts: many together', 'en', (m) => m.sendKept(alertMail('[Labib] 2 alerts', digest)), true);
  return out;
}
