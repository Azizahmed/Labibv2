/**
 * Telling the operators that something is broken (README "Alerts"). Whoever finds a problem calls `event` (it happened)
 * or `state` (it is so, or no longer is); this decides what is told, and when:
 *  - the same problem once, then a reminder a day while it goes on (`REMIND_MS`; a full server once a week, a server that
 *    waits for a restart never: `remindMs`),
 *  - what else it happened to meanwhile together, an hour later at the earliest (`GAP_MS`),
 *  - once when it is over,
 *  - all problems together, `MAILS_A_DAY` emails a day; past that, what there is to tell goes in one mail every `DIGEST_MS`.
 *    The email service's month (SNDR's free plan: 3,000) is shared with the codes people sign up with, so a storm here
 *    must not use it up. Each address is an email of its own.
 * Told: a line in the log and, with an email key and an address (ALERT_EMAILS, else ALERT_ACCOUNTS), an email. What was
 * told is in the database (`alerts`), so a restart doesn't tell it again, and of several processes one sends.
 *
 * Nothing here ever throws to its caller: an alert that can't be kept or sent is a line in the log, and the work that
 * raised it goes on. Texts carry ids, never a customer's name or address.
 */
import type { Ctx } from '../context';
import type { AlertItem, AlertRow } from '../db/tables';
import { isRefusal } from '../errors';
import { MailError } from '../adapters/messaging/mailer';
import { ALERT_BREAK, alertDoc } from '../adapters/messaging/template';
import { DAY, MINUTE, errMessage, sha256hex } from '../util';
import { whatToDo } from './alertAdvice';

export const REMIND_MS = DAY;
/** a server without room is no emergency while nobody new comes */
const REMIND_FULL_MS = 7 * DAY;
/** a server that waits for a restart works as before: told once, and once when it is done */
const remindMs = (id: string): number => (/^host:.*:reboot$/.test(id) ? Infinity : id.endsWith(':full') ? REMIND_FULL_MS : REMIND_MS);
/** two mails about one problem are at least this far apart, unless the second says it is over */
export const GAP_MS = 60 * MINUTE;
/** a problem that was put right stays right this long before it is said to be over */
export const SETTLE_MS = 10 * MINUTE;
/** something that happened (not a state that can be looked at) is over when it hasn't again for this long */
export const EVENT_QUIET_MS = DAY;
const MAX_ITEMS = 30;
const SEND_LOCK_MS = 3 * MINUTE;
const SEND_RETRY_MS = 10 * MINUTE;
/** the service said no for a reason another try won't change (the month is used up, the domain isn't verified) */
const REFUSED_RETRY_MS = 6 * 60 * MINUTE;
/** a mail nobody could be sent for this long is let go (while the problem lasts, a reminder has taken its place) */
const GIVE_UP_MS = 3 * DAY;
/** emails about problems in any 24 hours that go out by themselves, each address counted; the rest waits for the next digest */
export const MAILS_A_DAY = 15;
export const DIGEST_MS = 4 * 60 * MINUTE;

/** many 500s in a short time: this many of one process within the window */
export const ERRORS_MANY = 10;
export const ERRORS_WINDOW_MS = 5 * MINUTE;
const ERRORS_QUIET_MS = 15 * MINUTE;

export interface AlertWhat { key: string; text: string }
type Outbox = NonNullable<AlertRow['outbox']>;
/** no mail is longer than this, however much happened */
const DIGEST_CHARS = 60_000;
type Told = 'open' | 'more' | 'reminder' | 'over';

/** an error's words without what looks like an address or a token, and without what a customer's own computer answered */
export const plain = (s: string): string =>
  s.replace(/(control API answered \d+ for [^\s:]+):.*/s, '$1')
    .replace(/[^\s@<>"']+@[^\s@<>"']+/g, '(address)')
    .replace(/\bBearer\s+\S+/gi, '(token)').replace(/\beyJ[\w.-]{20,}/g, '(token)').replace(/\?[\w%.-]+=[^\s"']+/g, '?(cut)')
    // our own: `<prefix>_` and 256 bits (an id is much shorter), and any long run without a break
    .replace(/\b[a-z]+_[\w-]{30,}/g, '(token)').replace(/\b[A-Za-z0-9]{32,}\b/g, '(token)').replace(/\b(bk|ctl|cs|ps|grant|sk|cranl_sk)_[\w.-]{12,}/g, '(token)').replace(/\s+/g, ' ').slice(0, 300);

const when = (at: number): string =>
  `${new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'Asia/Riyadh' }).format(at)} (Riyadh)`;

export class Alerts {
  private pending = new Set<Promise<unknown>>();
  private errors: number[] = [];
  private errorPaths = new Map<string, number>();
  private errorsRaisedAt = 0;
  constructor(private ctx: Ctx) {}

  private get mailing(): boolean { return this.ctx.keptMailer.configured && this.ctx.config.alertEmails.length > 0; }

  /** it happened: `what` is told once; the problem is over when nothing of it happens for `quietMs` */
  event(id: string, title: string, what: AlertWhat, quietMs = EVENT_QUIET_MS): Promise<void> {
    return this.track(this.raise(id, title, [what], { quietMs, confirmMs: 0 }));
  }

  /** how it is now: with nothing in `items` the problem is not there (any more). `confirmMs`: told once it has lasted that long */
  state(id: string, title: string, items: AlertWhat[], confirmMs = 0): Promise<void> {
    return this.track(items.length ? this.raise(id, title, items, { quietMs: null, confirmMs }) : this.clear(id));
  }

  /**
   * A log line with `ALERT:` at its beginning, or at the beginning of the error it ends with ("code not sent: ALERT: …"):
   * whoever wrote it told nobody else, so it is told from here (build.ts passes every line by). One of our ids in it says what it is about, so the same trouble logged again and again is one item.
   */
  fromLog(line: string): void {
    const text = /^(?:[^(]*?: )?ALERT: (.+)$/s.exec(line)?.[1];
    if (!text) return;
    void this.event('log', 'The backend’s log has an alert', { key: /\b[a-z]{2,6}_[\w-]{12}(?![\w-])/.exec(text)?.[0] ?? text.slice(0, 60), text });
  }

  /** a request that ended in a 500. `path`: only its first words are kept (the rest may be somebody's id) */
  serverError(method: string, path: string): void {
    const now = this.ctx.clock();
    this.errors = [...this.errors.filter((t) => t > now - ERRORS_WINDOW_MS), now].slice(-1000);
    if (this.errors.length === 1) this.errorPaths.clear();
    const where = `${method} ${path.split('/').slice(0, 3).join('/')}`;
    if (this.errorPaths.size < 50) this.errorPaths.set(where, (this.errorPaths.get(where) ?? 0) + 1);
    if (this.errors.length < ERRORS_MANY || now - this.errorsRaisedAt < MINUTE) return;
    this.errorsRaisedAt = now;
    const most = [...this.errorPaths].sort((a, b) => b[1] - a[1]).slice(0, 5).map(([p, n]) => `${p} ×${n}`).join(', ');
    void this.event('http:500', 'The backend answers many requests with an error (500)', { key: '500', text: `${this.errors.length} in ${ERRORS_WINDOW_MS / MINUTE} minutes: ${most}. The log says what each was` }, ERRORS_QUIET_MS);
  }

  /** the open problems whose id starts with `prefix` */
  async open(prefix: string): Promise<AlertRow[]> {
    return (await this.ctx.repo.alerts.find({ closedAt: null })).filter((r) => r.id.startsWith(prefix));
  }

  /** what every minute brings: reminders, what is over, and mails that didn't go out */
  async flushAll(): Promise<void> {
    const rows = [...(await this.ctx.repo.alerts.find({ closedAt: null })), ...(await this.ctx.repo.alerts.find({ closedAt: { ne: null }, outbox: { ne: null } }))];
    for (const r of rows) await this.flush(r.id).catch((e) => this.ctx.log(`alert ${r.id} could not be told: ${errMessage(e)}`));
    await this.digest().catch((e) => this.ctx.log(`the alerts' digest failed: ${errMessage(e)}`));
  }

  /** everything raised so far is kept and told (tests, and a server that shuts down) */
  async settled(): Promise<void> { while (this.pending.size) await Promise.all(this.pending); }

  private track(p: Promise<void>): Promise<void> {
    const safe = p.catch((e) => { this.ctx.log(`an alert was not kept: ${errMessage(e)}`); });
    this.pending.add(safe);
    void safe.finally(() => this.pending.delete(safe));
    return safe;
  }

  private async raise(id: string, title: string, what: AlertWhat[], o: { quietMs: number | null; confirmMs: number }): Promise<void> {
    const now = this.ctx.clock();
    const fresh: AlertRow = { id, title, items: [], seen: 0, openedAt: now, lastSeenAt: now, ...o, clearSince: null, closedAt: null, lastToldAt: null, mails: 0, outbox: null };
    await this.ctx.repo.changeAlert(fresh, (r) => {
      const again = r.closedAt !== null;
      const had = again ? [] : r.items;
      const said = what.map((w): AlertItem => {
        const old = had.find((x) => x.key === w.key);
        return { key: w.key, text: plain(w.text), at: old?.at ?? now, told: old?.told ?? false };
      });
      // a state is what it is now; what happened is added to what had
      const items = o.quietMs === null ? said : [...had.filter((x) => !what.some((w) => w.key === x.key)), ...said];
      return { title, items: items.slice(-MAX_ITEMS), seen: (again ? 0 : r.seen) + 1, lastSeenAt: now, ...o, clearSince: null, ...(again ? { openedAt: now, closedAt: null, mails: 0 } : {}) };
    });
    // sending isn't waited for: the work that raised this goes on
    void this.track(this.flush(id));
  }

  private async clear(id: string): Promise<void> {
    const row = await this.ctx.repo.alerts.get(id);
    if (!row || row.closedAt !== null || row.clearSince !== null) return;
    const now = this.ctx.clock();
    await this.ctx.repo.changeAlert(row, (r) => (r.closedAt === null && r.clearSince === null ? { clearSince: now } : null));
  }

  /** what is to be told of `r` now, if anything; `drop`: it went before anyone was told */
  private due(r: AlertRow, now: number): Told | 'drop' | null {
    if (r.closedAt !== null) return null;
    const told = r.lastToldAt !== null && r.lastToldAt >= r.openedAt;
    if (!told && r.clearSince !== null) return 'drop';
    const over = r.quietMs !== null ? now - r.lastSeenAt >= r.quietMs : r.clearSince !== null && now - r.clearSince >= SETTLE_MS;
    if (over) return told ? 'over' : 'drop';
    if (r.clearSince !== null || now - r.openedAt < r.confirmMs) return null;
    const since = r.lastToldAt === null ? Infinity : now - r.lastToldAt;
    // told in the log alone, and now there is somebody to write to
    if (told && r.mails === 0 && this.mailing) return 'open';
    if (since < GAP_MS) return null;
    if (!told) return 'open';
    if (r.items.some((i) => !i.told)) return 'more';
    if (since >= remindMs(r.id) && (r.quietMs === null || r.lastSeenAt > r.lastToldAt!)) return 'reminder';
    return null;
  }

  /** `all`: also what was told before (that mail never arrived) */
  write(r: AlertRow, kind: Told, all = false): { subject: string; text: string } {
    const head = { open: 'Problem', more: 'More of it', reminder: 'Still a problem', over: 'Over' }[kind];
    const items = kind === 'more' && !all ? r.items.filter((i) => !i.told) : r.items;
    const list = items.map((i) => `- ${i.text}`).join('\n');
    const rest = r.quietMs === null ? '' : ' If something was left to do by hand, it still is.';
    const text = kind === 'over'
      ? [`Over: ${r.title}.`, r.quietMs === null ? `It began ${when(r.openedAt)} and is put right.` : `It began ${when(r.openedAt)} and last happened ${when(r.lastSeenAt)}.${rest}`, `What it was:\n${list}`]
      : [`${r.title}.`, `Since ${when(r.openedAt)}.`, list, `What to do:\n${whatToDo(r.id)}`, r.quietMs === null
        ? remindMs(r.id) === Infinity ? 'You will hear once more, when it is done.' : 'You will hear again once a day at most while it goes on, and once when it is over.'
        : 'If it goes on you will hear again, once an hour at most, and once when it has stopped.'];
    return { subject: `[Labib] ${head}: ${r.title}`.slice(0, 200), text: `${text.join('\n\n')}\n` };
  }

  /** tell what is due of one problem: the change of the row decides which process does */
  private async flush(id: string): Promise<void> {
    const row = await this.ctx.repo.alerts.get(id);
    if (!row) return;
    const now = this.ctx.clock();
    let line: string | null = null;
    let mail: Outbox | null = null;
    // (the function below runs once, on the row as it is under its lock)
    await this.ctx.repo.changeAlert(row, (r) => {
      const old = r.outbox;
      if (old && (old.lockedUntil > now || !this.mailing)) return null;
      const kind = this.due(r, now);
      if (old && (!kind || kind === 'drop')) {
        if (now - (r.lastToldAt ?? 0) > GIVE_UP_MS) { line = `alert ${r.id}: a mail about it was let go: ${old.to.length} address(es) could not be sent it for ${GIVE_UP_MS / DAY} days`; return { outbox: null }; }
        if (old.later) return null; // the digest takes it
        mail = { ...old, lockedUntil: now + SEND_LOCK_MS };
        return { outbox: mail };
      }
      // (with news of the problem, a mail that somebody still hasn't got is replaced: one bad address never holds the others up)
      if (!kind) return null;
      if (kind === 'drop') return { closedAt: now };
      const { subject, text } = this.write(r, kind, !!old);
      const by = this.mailing && (kind !== 'over' || r.mails > 0);
      if (by) mail = { key: `alert:${r.id}:${r.openedAt}:${r.mails + 1}`, subject, text, to: this.ctx.config.alertEmails, lockedUntil: now + SEND_LOCK_MS };
      line = `ALERT [${r.id}] ${kind}: ${r.title}${kind === 'over' ? '' : ` (${r.items.map((i) => i.text).join('; ').slice(0, 400)})`}${by ? '' : ' [in the log only]'}`;
      return {
        lastToldAt: now, items: r.items.map((i) => ({ ...i, told: true })), mails: r.mails + (by ? 1 : 0), outbox: mail,
        ...(kind === 'over' ? { closedAt: now } : {}),
      };
    });
    if (line) this.ctx.log(line);
    if (mail) await this.send(row, mail);
  }

  /** may `n` emails go now: that many of the day's places are free, and are taken. Several processes share them */
  private async places(n: number): Promise<boolean> {
    const { repo } = this.ctx;
    const now = this.ctx.clock();
    const all = Array.from({ length: MAILS_A_DAY }, (_, i) => `alertmail:${i}`);
    const used = new Set((await repo.pulses.find({ id: { in: all }, at: { gt: now - DAY } })).map((p) => p.id));
    const free = all.filter((id) => !used.has(id));
    if (free.length < n) return false;
    let got = 0;
    for (const id of free) { if (got < n && (await repo.beat(id, now, DAY))) got++; }
    return got === n;
  }

  /** what the day had no place for, of every problem, in one mail to each address */
  private async digest(): Promise<void> {
    if (!this.mailing) return;
    const { repo } = this.ctx;
    const now = this.ctx.clock();
    const waits = (r: AlertRow) => !!r.outbox?.later && r.outbox.lockedUntil <= now;
    const rows = (await repo.alerts.find({ outbox: { ne: null } })).filter(waits);
    if (!rows.length || !(await repo.beat('alertmail:digest', now, DIGEST_MS))) return;
    const mine: { row: AlertRow; mail: Outbox }[] = [];
    for (const row of rows) {
      let mail: Outbox | null = null;
      await repo.changeAlert(row, (r) => { if (!waits(r)) return null; mail = { ...r.outbox!, lockedUntil: now + SEND_LOCK_MS }; return { outbox: mail }; });
      if (mail) mine.push({ row, mail });
    }
    const failed = new Set<string>();
    let wait = 0;
    for (const to of new Set(mine.flatMap((m) => m.mail.to))) {
      const its = mine.filter((m) => m.mail.to.includes(to)).map((m) => m.mail);
      const one = its.length === 1;
      const text = one ? its[0]!.text : `Many alerts today, so these come together, every ${DIGEST_MS / (60 * MINUTE)} hours at most.\n\n${its.map((m) => `${m.subject}\n${m.text}`).join(ALERT_BREAK)}`;
      const r = await this.sendTo(to, `alerts:digest:${now}`, one ? its[0]!.subject : `[Labib] ${its.length} alerts`, text.slice(0, DIGEST_CHARS), 'digest');
      if (r) { failed.add(to); wait = Math.max(wait, r.wait); }
    }
    for (const { row, mail } of mine) await this.settle(row, mail, mail.to.filter((a) => failed.has(a)), wait);
  }

  private async send(row: AlertRow, mail: Outbox): Promise<void> {
    // a mail is counted once, however often it has to be tried
    if (!mail.counted && !(await this.places(mail.to.length))) { await this.keep(row, mail, { ...mail, later: true, lockedUntil: 0 }); return; }
    const left: string[] = [];
    let wait = 0;
    let said = false;
    for (const to of mail.to) {
      const r = await this.sendTo(to, mail.key, mail.subject, mail.text, row.id);
      if (r) { left.push(to); wait = Math.max(wait, r.wait); said ||= r.said; }
    }
    // an email service that said no answers the same key with the same no: the next try is a message of its own
    await this.settle(row, { ...mail, counted: true, ...(said ? { key: `${mail.key.split('~')[0]}~${this.ctx.clock()}` } : {}) }, left, wait);
  }

  /** one address, one email. Null: it went, or never can (mail there bounced); else how long to wait, and whether the service answered */
  private async sendTo(to: string, key: string, subject: string, text: string, about: string): Promise<{ wait: number; said: boolean } | null> {
    try { await this.ctx.keptMailer.sendKept({ key: `alert-${sha256hex(`${key}\n${to}`).slice(0, 40)}`, to, locale: 'en', subject, text, doc: alertDoc(subject, text) }); return null; } catch (e) {
      const why = plain(errMessage(e));
      const which = `address ${this.ctx.config.alertEmails.indexOf(to) + 1} of ALERT_EMAILS`;
      if (e instanceof MailError && e.suppressed) { this.ctx.log(`alert ${about}: ${which} takes no mail (${why}): fix it, or take it off the email service's suppression list`); return null; }
      this.ctx.log(`alert ${about}: not sent to ${which} (${why}); tried again later`);
      return { wait: isRefusal(e) ? REFUSED_RETRY_MS : SEND_RETRY_MS, said: !/did not answer/.test(why) };
    }
  }
  private settle(row: AlertRow, mail: Outbox, left: string[], wait: number): Promise<void> {
    return this.keep(row, mail, left.length ? { ...mail, to: left, lockedUntil: this.ctx.clock() + wait } : null);
  }
  /** what is left of a mail this process had, unless another one took it over meanwhile */
  private async keep(row: AlertRow, mail: Outbox, next: Outbox | null): Promise<void> {
    await this.ctx.repo.changeAlert(row, (r) => (r.outbox && r.outbox.key.split('~')[0] === mail.key.split('~')[0] ? { outbox: next } : null));
  }
}
