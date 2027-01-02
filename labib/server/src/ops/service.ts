import { enqueue, type Ctx } from '../context';
import type { AccountRow, OpsEventRow, OpsRecordRow } from '../db/tables';
import { UniqueViolation } from '../db/table';
import { E } from '../errors';
import { MailError } from '../adapters/messaging/mailer';
import { bodyText, mailDate, subjectLine, type MailBlock, type MailDoc, type MailLang } from '../adapters/messaging/template';
import { PanelRefusal, type Operator, type PanelService } from '../panel/service';
import { DAY, errMessage, MINUTE, newId } from '../util';
import { isKind, KINDS, kindOf, mayRead, mayWrite, type FieldDef, type Kind } from './kinds';
import { policyDrafts } from './templates';

/**
 * The records the operators keep (kinds.ts): made and changed in the panel, and a few by people themselves: a problem
 * reported from the app or the website is a ticket, and what support answers goes to them by email. Nothing here reads a
 * person's chats or files: a report holds what they saw and sent.
 */
const LIST_LIMIT = 200;
const SEARCH_SPAN = 3_000;
const TEXT_MAX = 300, LONG_MAX = 20_000;
const HOUR = 3_600_000;
const RIYADH_MS = 3 * HOUR;
/** the furthest a date may be: a mistyped year is refused, not kept */
const FAR_MS = 20 * 366 * DAY;
/** how many reports one person sends in a day, and how many answers to one */
const REPORTS_A_DAY = 10;
const ANSWERS_A_DAY = 30;
/** a price change is told this long before it holds */
export const PRICE_NOTICE_DAYS = 30;
/** emails of a notice sent in one go; the next go is a minute later */
const NOTICE_BATCH = 50;
export const CUSTOMER = 'customer';

export interface RecordInput { status?: string; title?: string; accountId?: string | null; email?: string; assignee?: string | null; dueAt?: number | null; amount?: number | null; data?: Record<string, unknown> }
export interface RecordLine extends OpsRecordRow { email: string | null; name: string | null; late: boolean }
export interface PublicReport { ref: string; id: string; title: string; status: string; createdAt: number; updatedAt: number; messages: { at: number; mine: boolean; text: string }[] }

const clean = (s: string): string => s.replace(/\r\n?/g, '\n').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '').trim();

/** one field as it is kept, or undefined when it isn't right. '' and null: taken off */
function fieldValue(f: FieldDef, v: unknown): unknown {
  if (v === null || v === '') return f.required ? undefined : null;
  switch (f.type) {
    case 'text': case 'phone': return typeof v === 'string' && clean(v).length <= TEXT_MAX ? clean(v).replace(/\n+/g, ' ') || null : undefined;
    case 'long': return typeof v === 'string' && clean(v).length <= LONG_MAX ? clean(v) || (f.required ? undefined : null) : undefined;
    case 'email': return typeof v === 'string' && /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(v.trim()) && v.trim().length <= 254 ? v.trim().toLowerCase() : undefined;
    // shown as a link in the panel and, for an invoice, on the customer's page: the web's own addresses and nothing else
    case 'url': return typeof v === 'string' && /^https:\/\/[^\s"'<>]{3,1000}$/.test(v.trim()) ? v.trim() : undefined;
    case 'slug': return typeof v === 'string' && /^[a-z0-9][a-z0-9-]{1,39}$/.test(v.trim().toLowerCase()) ? v.trim().toLowerCase() : undefined;
    case 'number': return typeof v === 'number' && Number.isSafeInteger(v) && v >= 0 ? v : undefined;
    case 'date': return typeof v === 'number' && Number.isSafeInteger(v) && v > 0 ? v : undefined;
    case 'bool': return typeof v === 'boolean' ? v : undefined;
    case 'choice': return f.options?.includes(v as string) ? v : undefined;
    case 'tags': {
      if (!Array.isArray(v) || v.length > 20 || v.some((x) => typeof x !== 'string' || clean(x).length > 40)) return undefined;
      return [...new Set(v.map((x: string) => clean(x)).filter(Boolean))];
    }
  }
}

/** today in Riyadh, as a date field keeps a day: its first moment there */
const today = (now: number): number => Date.parse(new Date(now + RIYADH_MS).toISOString().slice(0, 10)) - RIYADH_MS;
/** how two invoice numbers are compared */
const numberKey = (v: unknown): string => (typeof v === 'string' ? v.trim().toLowerCase() : '');

/** the same day of the next month or year (the last day of a shorter month), in UTC */
export function nextDue(at: number, every: unknown): number {
  const d = new Date(at), day = d.getUTCDate();
  d.setUTCDate(1);
  d.setUTCMonth(d.getUTCMonth() + (every === 'year' ? 12 : 1));
  d.setUTCDate(Math.min(day, new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate()));
  return d.getTime();
}

/** a record is due soon enough to tell the operators. What is paid each month is told three days before, not two weeks */
const warnMs = (k: Kind, data: Record<string, unknown>): number => (k === 'cost' && data.every === 'month' ? 3 : kindOf(k).due?.warnDays ?? 0) * DAY;

/**
 * An account is deleted: what the panel kept about its person goes, except the records money and the law need
 * (`keep`), which stay without a name, an address or a number.
 */
export async function forgetRecords(ctx: Ctx, a: Pick<AccountRow, 'id' | 'email' | 'emailVerified'>): Promise<void> {
  const { repo } = ctx;
  const mine = await repo.opsRecords.find({ accountId: a.id });
  // written down before they had an account, by the address alone
  if (a.emailVerified) for (const kind of ['ticket', 'lead', 'privacy']) for (const r of await repo.opsRecords.find({ kind, accountId: null })) if (r.data.email === a.email) mine.push(r);
  for (const r of mine) {
    if (isKind(r.kind) && kindOf(r.kind).keep) {
      const { email: _e, phone: _p, ...data } = r.data;
      await repo.opsRecords.update(r.id, { title: r.ref, data });
      for (const e of await repo.opsEvents.find({ recordId: r.id })) if (e.kind !== 'change') await repo.opsEvents.delete(e.id);
    } else {
      await repo.opsEvents.deleteWhere({ recordId: r.id });
      await repo.opsRecords.delete(r.id);
    }
  }
}

export class OpsService {
  constructor(private ctx: Ctx, private panel: PanelService) {}

  /* ------------------------------------------------------------ reads */

  private reads(op: Operator, kind: string): Kind {
    if (!isKind(kind)) throw new PanelRefusal('noRecord', 404);
    if (!mayRead(op.role, kind)) throw new PanelRefusal('readOnly', 403);
    return kind;
  }
  private writes(op: Operator, kind: string): Kind {
    if (!isKind(kind)) throw new PanelRefusal('noRecord', 404);
    if (!mayWrite(op.role, kind)) throw new PanelRefusal('readOnly', 403);
    return kind;
  }
  /** a record its operator may read (`write`: change) */
  async record(op: Operator, id: string, write = false): Promise<OpsRecordRow & { kind: Kind }> {
    const r = await this.ctx.repo.opsRecords.get(id);
    if (!r) throw new PanelRefusal('noRecord', 404);
    return { ...r, kind: write ? this.writes(op, r.kind) : this.reads(op, r.kind) };
  }

  private async lines(rows: OpsRecordRow[]): Promise<RecordLine[]> {
    const ids = [...new Set(rows.map((r) => r.accountId).filter((x): x is string => !!x))];
    const accounts = new Map((ids.length ? await this.ctx.repo.accounts.find({ id: { in: ids } }) : []).map((a) => [a.id, a]));
    const now = this.ctx.clock();
    return rows.map((r) => {
      const a = r.accountId ? accounts.get(r.accountId) : undefined;
      return { ...r, email: a?.deletedAt ? null : a?.email ?? (typeof r.data.email === 'string' ? r.data.email : null), name: a?.name ?? null, late: !r.closedAt && r.dueAt !== null && r.dueAt < now };
    });
  }

  async list(op: Operator, kind: string, o: { show?: 'open' | 'over' | 'all'; q?: string; accountId?: string } = {}): Promise<{ rows: RecordLine[]; more: boolean; open: number }> {
    const k = this.reads(op, kind);
    const needle = (o.q ?? '').trim().toLowerCase().slice(0, 120);
    const where = { kind: k, ...(o.accountId ? { accountId: o.accountId } : {}), ...(o.show === 'over' ? { closedAt: { ne: null } } : o.show === 'all' ? {} : { closedAt: null }) };
    let rows = await this.lines(await this.ctx.repo.opsRecords.find(where, { orderBy: ['updatedAt', 'desc'], limit: needle ? SEARCH_SPAN : LIST_LIMIT + 1 }));
    if (needle) rows = rows.filter((r) => [r.ref, r.title, r.email ?? '', r.name ?? '', ...Object.values(r.data).filter((v) => typeof v === 'string')].some((v) => String(v).toLowerCase().includes(needle)));
    // what is due soonest first, then what changed last
    if (o.show !== 'over') rows.sort((a, b) => (a.dueAt ?? Infinity) - (b.dueAt ?? Infinity) || b.updatedAt - a.updatedAt);
    return { rows: rows.slice(0, LIST_LIMIT), more: rows.length > LIST_LIMIT, open: await this.ctx.repo.opsRecords.count({ kind: k, closedAt: null }) };
  }

  async get(op: Operator, id: string): Promise<{ record: RecordLine; events: OpsEventRow[]; canWrite: boolean }> {
    const r = await this.record(op, id);
    const events = await this.ctx.repo.opsEvents.find({ recordId: r.id }, { orderBy: ['at', 'asc'], limit: 1000 });
    return { record: (await this.lines([r]))[0]!, events, canWrite: mayWrite(op.role, r.kind) };
  }

  /** the front page's part: how many are open of each kind this operator reads, and what is late or due */
  async summary(op: Operator): Promise<{ open: Record<string, number>; due: RecordLine[] }> {
    const open: Record<string, number> = {};
    for (const k of Object.keys(KINDS)) if (isKind(k) && mayRead(op.role, k)) open[k] = await this.ctx.repo.opsRecords.count({ kind: k, closedAt: null });
    return { open, due: await this.lines((await this.dueNow()).filter((r) => isKind(r.kind) && mayRead(op.role, r.kind))) };
  }
  private async dueNow(): Promise<OpsRecordRow[]> {
    const now = this.ctx.clock();
    const rows = await this.ctx.repo.opsRecords.find({ closedAt: null, dueAt: { lte: now + 60 * DAY } }, { orderBy: ['dueAt', 'asc'], limit: 1000 });
    return rows.filter((r) => isKind(r.kind) && r.dueAt! <= now + warnMs(r.kind, r.data));
  }

  /* ------------------------------------------------------------ changes */

  private async event(recordId: string, by: string, kind: OpsEventRow['kind'], text: string, data: Record<string, unknown> | null = null): Promise<OpsEventRow> {
    return this.ctx.repo.opsEvents.insert({ id: newId('oev'), recordId, at: this.ctx.clock(), by, kind, text, data });
  }

  /** the next number of a kind: T-0001, T-0002… Two made at once both ask, and the second takes the one after */
  private async insert(kind: Kind, row: Omit<OpsRecordRow, 'id' | 'ref' | 'kind'>): Promise<OpsRecordRow> {
    const { letter } = KINDS[kind];
    const last = (await this.ctx.repo.opsRecords.find({ kind }, { orderBy: ['createdAt', 'desc'], limit: 5 })).map((r) => Number(r.ref.slice(2)));
    for (let n = Math.max(0, ...last) + 1, i = 0; i < 50; n++, i++) {
      try { return await this.ctx.repo.opsRecords.insert({ id: newId('ops'), ref: `${letter}-${String(n).padStart(4, '0')}`, kind, ...row }); } catch (e) { if (!(e instanceof UniqueViolation)) throw e; }
    }
    throw E.internal();
  }

  /** what was typed, checked against the kind: only its own statuses and fields are kept */
  private async checked(kind: Kind, o: RecordInput, was?: OpsRecordRow): Promise<Partial<OpsRecordRow>> {
    const def = kindOf(kind), out: Partial<OpsRecordRow> = {};
    const bad = (): never => { throw new PanelRefusal('badField'); };
    if (o.title !== undefined) out.title = clean(o.title).replace(/\n+/g, ' ').slice(0, 200) || bad();
    if (o.status !== undefined) out.status = def.statuses.includes(o.status) ? o.status : bad();
    if (o.dueAt !== undefined) {
      if (o.dueAt !== null && (!def.due || !Number.isSafeInteger(o.dueAt) || o.dueAt <= 0 || o.dueAt > this.ctx.clock() + FAR_MS)) bad();
      out.dueAt = o.dueAt;
    }
    if (o.amount !== undefined) {
      if (o.amount !== null && (!def.money || !Number.isSafeInteger(o.amount) || o.amount < 0 || o.amount > 100_000_000_00)) bad();
      out.amount = o.amount;
    }
    if (o.assignee !== undefined) {
      const to = o.assignee?.trim().toLowerCase() || null;
      // only a new hand is judged: one who has it already doesn't keep the record from being saved
      if (to && to !== was?.assignee) {
        const s = (await this.panel.staff()).find((x) => x.email === to);
        if (!s) bad();
        else if (!mayWrite(s.role, kind)) throw new PanelRefusal('assigneeCannot');
      }
      out.assignee = to;
    }
    if (o.email || o.accountId !== undefined) {
      if (!def.person) bad();
      const a = o.email ? await this.ctx.repo.accounts.one({ email: o.email.trim().toLowerCase() }) : o.accountId ? await this.ctx.repo.accounts.get(o.accountId) : undefined;
      if ((o.email || o.accountId) && (!a || a.deletedAt)) throw new PanelRefusal('noAccountEmail', 404);
      out.accountId = a?.id ?? null;
    }
    if (o.data !== undefined || !was) {
      const data: Record<string, unknown> = { ...(was?.data ?? {}) };
      for (const [name, v] of Object.entries(o.data ?? {})) {
        const f = def.fields[name];
        const kept = f ? fieldValue(f, v) : undefined;
        if (kept === undefined) bad();
        if (kept === null) delete data[name]; else data[name] = kept;
      }
      for (const [name, f] of Object.entries(def.fields)) if (f.required && (data[name] === undefined || data[name] === null)) bad();
      out.data = data;
    }
    return out;
  }

  /**
   * What a kind asks beyond its fields' types, and what it fills in by itself. Only what this edit sets is judged: a record
   * saved before a rule was made can still be noted, closed, or put right a part at a time.
   */
  private async ruled(kind: Kind, c: Partial<OpsRecordRow>, was?: OpsRecordRow): Promise<void> {
    const { repo } = this.ctx;
    const status = c.status ?? was?.status ?? kindOf(kind).statuses[0]!;
    const amount = c.amount !== undefined ? c.amount : was?.amount ?? null;
    const data = c.data ?? was?.data ?? {}, order = data.orderId;
    /** it enters this status now, or the part the status needs is changed */
    const sets = (needs: string, now: unknown, before: unknown): boolean => status === needs && (was?.status !== needs || now !== before);

    if (kind === 'invoice') {
      if (order && order !== was?.data.orderId && !(await repo.payments.get(String(order)))) throw new PanelRefusal('noPayment', 404);
      if ((!data.number && sets('issued', data.number, was?.data.number)) || (!(amount! > 0) && sets('issued', amount, was?.amount))) throw new PanelRefusal('invoiceNumber');
      if (!data.issuedAt && sets('issued', data.issuedAt, was?.data.issuedAt)) c.data = { ...data, issuedAt: today(this.ctx.clock()) };
    }
    if (kind === 'dispute' && order !== was?.data.orderId) {
      // a bank disputes money it took: the answer is written from that payment (`OpsActs.evidence`)
      const p = await repo.payments.get(String(order));
      if (p?.status !== 'approved') throw new PanelRefusal('noPayment', 404);
      if (!(c.accountId ?? was?.accountId)) {
        const a = await repo.accounts.get(p.accountId);
        if (a && !a.deletedAt) c.accountId = a.id;
      }
      if (amount === null) c.amount = p.amount;
    }
    if (kind === 'cost' && !(amount! > 0) && sets('active', amount, was?.amount)) throw new PanelRefusal('costAmount');
  }

  /**
   * Write an invoice or a credit note whose number is new to it, if no other live one of its kind has it. The number is held
   * while that is looked at and written, so of two saved at the same moment one is refused.
   */
  private async numbered<T>(kind: Kind, c: Partial<OpsRecordRow>, was: OpsRecordRow | undefined, write: () => Promise<T>): Promise<T> {
    const { repo } = this.ctx;
    const status = c.status ?? was?.status ?? kindOf(kind).statuses[0]!;
    const data = c.data ?? was?.data ?? {}, what = String(data.what), number = numberKey(data.number);
    const takes = !was || numberKey(was.data.number) !== number || was.data.what !== data.what || (was.status !== status && (status === 'issued' || was.status === 'cancelled'));
    if (kind !== 'invoice' || !number || status === 'cancelled' || !takes) return write();
    const held = `invoice:${what}:${number}`, taken = new PanelRefusal('invoiceTwice', 409);
    if (!(await repo.beat(held, this.ctx.clock(), MINUTE))) throw taken;
    try {
      const others = await repo.opsRecords.find({ kind: 'invoice' });
      if (others.some((r) => r.id !== was?.id && r.status !== 'cancelled' && r.data.what === what && numberKey(r.data.number) === number)) throw taken;
      return await write();
    } finally { await repo.pulses.delete(held); }
  }

  async create(op: Operator, kind: string, o: RecordInput, ip: string | null = null): Promise<OpsRecordRow> {
    const k = this.writes(op, kind), def = kindOf(k), now = this.ctx.clock();
    const c = await this.checked(k, o);
    if (!c.title) throw new PanelRefusal('badField');
    if (k === 'profile') {
      if (!c.accountId) throw new PanelRefusal('noAccountEmail');
      const had = await this.ctx.repo.opsRecords.one({ kind: 'profile', accountId: c.accountId });
      if (had) return this.update(op, had.id, o, ip);
    }
    if (k === 'code') await this.freeName(String(c.data!.code));
    await this.ruled(k, c);
    const status = c.status ?? def.statuses[0]!;
    if (k === 'notice' && status !== 'draft') throw new PanelRefusal('badField');
    const title = c.title;
    const r = await this.numbered(k, c, undefined, () => this.insert(k, {
      status, title, accountId: c.accountId ?? null, assignee: c.assignee ?? null, dueAt: c.dueAt ?? (def.due?.hours ? now + def.due.hours * HOUR : null), amount: c.amount ?? null,
      data: c.data!, createdBy: op.email, createdAt: now, updatedAt: now, closedAt: def.over.includes(status) ? now : null,
    }));
    await this.panel.audit(op.email, 'record.add', { targetKind: 'record', targetId: r.id, detail: { ref: r.ref }, ip });
    return r;
  }

  private async freeName(code: string, but?: string): Promise<void> {
    if ((await this.ctx.repo.opsRecords.find({ kind: 'code' })).some((r) => r.id !== but && r.data.code === code)) throw new PanelRefusal('codeTaken', 409);
  }

  async update(op: Operator, id: string, o: RecordInput, ip: string | null = null): Promise<OpsRecordRow> {
    const r = await this.record(op, id, true), def = kindOf(r.kind), now = this.ctx.clock();
    // a notice that went out is what people were told: it stays as it was
    if (r.kind === 'notice' && (r.status !== 'draft' || (o.status && o.status !== 'draft'))) throw new PanelRefusal('noticeSent', 409);
    const c = await this.checked(r.kind, o, r);
    if (r.kind === 'code' && c.data) await this.freeName(String(c.data.code), r.id);
    await this.ruled(r.kind, c, r);
    const changed: Record<string, unknown> = {};
    for (const key of ['status', 'title', 'accountId', 'assignee', 'dueAt', 'amount'] as const) if (c[key] !== undefined && c[key] !== r[key]) changed[key] = [r[key], c[key]];
    // of the fields only which ones: the words themselves are in the record, and an old one may be what was asked to be forgotten
    const fields = c.data ? Object.keys(def.fields).filter((f) => JSON.stringify(r.data[f] ?? null) !== JSON.stringify(c.data![f] ?? null)) : [];
    if (!Object.keys(changed).length && !fields.length) return r;
    const status = c.status ?? r.status;
    const next = (await this.numbered(r.kind, c, r, () => this.ctx.repo.opsRecords.update(r.id, { ...c, updatedAt: now, closedAt: def.over.includes(status) ? r.closedAt ?? now : null })))!;
    await this.event(r.id, op.email, 'change', '', { ...changed, ...(fields.length ? { fields } : {}) });
    await this.panel.audit(op.email, 'record.change', { targetKind: 'record', targetId: r.id, detail: { ref: r.ref, changed: [...Object.keys(changed), ...fields] }, ip });
    return next;
  }

  /** a line in a record's story: a note among operators, or what the customer said somewhere else (`in`: an email, a call) */
  async note(op: Operator, id: string, o: { kind: 'note' | 'in'; text: string }): Promise<void> {
    const r = await this.record(op, id, true);
    const text = clean(o.text);
    if (!text) throw new PanelRefusal('badField');
    await this.event(r.id, op.email, o.kind, text);
    await this.ctx.repo.opsRecords.update(r.id, { updatedAt: this.ctx.clock(), ...(o.kind === 'in' && r.kind === 'ticket' ? { status: 'open', closedAt: null } : {}) });
  }

  /** what is paid for again and again was paid: its next date */
  async renewed(op: Operator, id: string, ip: string | null = null): Promise<OpsRecordRow> {
    const r = await this.record(op, id, true);
    if (r.kind !== 'cost' || !r.dueAt || r.data.every === 'once') throw new PanelRefusal('badField');
    return this.update(op, id, { dueAt: nextDue(r.dueAt, r.data.every) }, ip);
  }

  /** drafts of what the team does in the rare, serious cases, to be read and approved by the owner: only those that aren't there */
  async addPolicies(op: Operator, lang: MailLang, ip: string | null = null): Promise<{ added: number }> {
    this.writes(op, 'policy');
    const had = new Set((await this.ctx.repo.opsRecords.find({ kind: 'policy' })).map((r) => r.data.draft));
    let added = 0;
    for (const p of policyDrafts(lang)) {
      if (had.has(p.id)) continue;
      const r = await this.create(op, 'policy', { title: p.title, data: { body: p.body } }, ip);
      await this.ctx.repo.opsRecords.update(r.id, { data: { ...r.data, draft: p.id } });
      added += 1;
    }
    return { added };
  }

  /* ------------------------------------------------------------ writing to a customer */

  private async who(r: OpsRecordRow): Promise<{ to: string; locale: MailLang | null } | null> {
    const a = r.accountId ? await this.ctx.repo.accounts.get(r.accountId) : undefined;
    if (a && !a.deletedAt) return { to: a.email, locale: a.locale === 'en' ? 'en' : a.locale === 'ar' ? 'ar' : null };
    return typeof r.data.email === 'string' ? { to: r.data.email, locale: null } : null;
  }

  /** support's answer: an email to the person, kept in the record. The record then waits for them */
  async reply(op: Operator, id: string, o: { text: string; solved?: boolean }): Promise<void> {
    const r = await this.record(op, id, true);
    if (r.kind !== 'ticket' && r.kind !== 'privacy') throw new PanelRefusal('badField');
    const text = clean(o.text);
    if (!text) throw new PanelRefusal('badField');
    const w = await this.who(r);
    if (!w) throw new PanelRefusal('noAddress', 409);
    if (!this.ctx.keptMailer.configured) throw new PanelRefusal('noMail', 409);
    const lang: MailLang = w.locale ?? (/[\u0600-\u06ff]/.test(text) ? 'ar' : 'en');
    const id2 = newId('oev');
    await this.send(`ops-${id2}`, w.to, lang, r, text.split(/\n{2,}/).map((p) => ({ p })));
    await this.ctx.repo.opsEvents.insert({ id: id2, recordId: r.id, at: this.ctx.clock(), by: op.email, kind: 'out', text, data: null });
    if (r.kind === 'ticket') await this.update(op, r.id, { status: o.solved ? 'solved' : 'waiting', dueAt: null });
  }

  private async send(key: string, to: string, lang: MailLang, r: Pick<OpsRecordRow, 'ref' | 'title'>, blocks: MailBlock[], heading = lang === 'ar' ? 'رد من فريق لبيب' : 'An answer from the Labib team'): Promise<void> {
    const doc: MailDoc = {
      parts: [{ lang, heading, blocks: [...blocks, { note: lang === 'ar' ? `للرد، اكتب على هذه الرسالة مباشرة واترك الرقم ${r.ref} في عنوانها.` : `To answer, reply to this email and keep ${r.ref} in its subject.` }] }],
      preview: (blocks[0] as { p?: string } | undefined)?.p?.slice(0, 120) ?? '', why: { [lang]: lang === 'ar' ? `وصلتك هذه الرسالة لأنك كتبت إلى لبيب. رقم البلاغ: ${r.ref}` : `You got this because you wrote to Labib. Report number: ${r.ref}` },
    };
    try { await this.ctx.keptMailer.sendKept({ key, to, locale: lang, subject: subjectLine(`[${r.ref}] ${heading}`), text: bodyText(doc), doc }); } catch (e) {
      this.ctx.log(`the answer to ${r.ref} was not sent: ${errMessage(e)}`);
      throw new PanelRefusal('mailFailed', 502);
    }
  }

  /* ------------------------------------------------------------ what people send themselves */

  async report(a: AccountRow, o: { category: string; text: string; app?: string | undefined; channel: 'app' | 'website' }): Promise<{ ref: string; id: string }> {
    const now = this.ctx.clock();
    const text = clean(o.text);
    if (!text) throw E.invalid('Write what happened.');
    const today = await this.ctx.repo.opsRecords.count({ kind: 'ticket', accountId: a.id, createdBy: CUSTOMER, createdAt: { gt: now - DAY } });
    if (today >= REPORTS_A_DAY) throw E.rateLimited(3600, 'You sent many reports today. Try again tomorrow, or write to us by email.');
    const first = text.split('\n')[0]!;
    const c = await this.checked('ticket', { title: first.length > 90 ? `${first.slice(0, 89)}…` : first, data: { category: o.category, priority: 'normal', channel: o.channel, body: text, ...(o.app ? { app: clean(o.app).slice(0, LONG_MAX) } : {}) } })
      .catch((e) => { throw e instanceof PanelRefusal ? E.invalid('That report isn’t complete.') : e; });
    const r = await this.insert('ticket', { status: 'open', title: c.title!, accountId: a.id, assignee: null, dueAt: now + KINDS.ticket.due.hours * HOUR, amount: null, data: c.data!, createdBy: CUSTOMER, createdAt: now, updatedAt: now, closedAt: null });
    void this.ctx.alerts.event('ops:ticket', 'A customer wrote to support', { key: r.id, text: `${r.ref}: open it in the admin panel` });
    if (this.ctx.keptMailer.configured && a.emailVerified) {
      const lang: MailLang = a.locale === 'en' ? 'en' : 'ar';
      await this.send(`ops-ack-${r.id}`, a.email, lang, r, [{ p: lang === 'ar' ? `وصل بلاغك، ورقمه ${r.ref}. سنقرأه ونكتب لك على هذا البريد.` : `We got your report. Its number is ${r.ref}. We’ll read it and write to you at this address.` }],
      // (sent by itself, so it doesn't say the team has answered)
      lang === 'ar' ? 'وصلتنا رسالتك' : 'We got your message').catch(() => undefined);
    }
    return { ref: r.ref, id: r.id };
  }

  /** a person's own reports, with what was written to them; never a note among operators */
  async reportsOf(accountId: string): Promise<PublicReport[]> {
    const rows = await this.ctx.repo.opsRecords.find({ kind: 'ticket', accountId }, { orderBy: ['updatedAt', 'desc'], limit: 50 });
    return Promise.all(rows.map(async (r) => ({
      ref: r.ref, id: r.id, title: r.title, status: r.status, createdAt: r.createdAt, updatedAt: r.updatedAt,
      messages: [
        ...(r.createdBy === CUSTOMER && typeof r.data.body === 'string' ? [{ at: r.createdAt, mine: true, text: r.data.body }] : []),
        ...(await this.ctx.repo.opsEvents.find({ recordId: r.id, kind: { in: ['in', 'out'] } }, { orderBy: ['at', 'asc'], limit: 200 })).map((e) => ({ at: e.at, mine: e.kind === 'in', text: e.text })),
      ],
    })));
  }
  async answer(a: AccountRow, id: string, raw: string): Promise<void> {
    const r = await this.ctx.repo.opsRecords.get(id);
    if (!r || r.kind !== 'ticket' || r.accountId !== a.id) throw E.notFound('No such report.');
    const text = clean(raw);
    if (!text) throw E.invalid('Write what you want to say.');
    const now = this.ctx.clock();
    if ((await this.ctx.repo.opsEvents.count({ recordId: r.id, kind: 'in', at: { gt: now - DAY } })) >= ANSWERS_A_DAY) throw E.rateLimited(3600);
    await this.event(r.id, CUSTOMER, 'in', text);
    await this.ctx.repo.opsRecords.update(r.id, { status: 'open', closedAt: null, updatedAt: now, dueAt: now + KINDS.ticket.due.hours * HOUR });
    void this.ctx.alerts.event('ops:ticket', 'A customer wrote to support', { key: `${r.id}:${now}`, text: `${r.ref}: open it in the admin panel` });
  }

  /* ------------------------------------------------------------ what everybody may read */

  /** the status page: what is wrong now, and what was in the last 60 days. Only what an operator marked as shown, in the words written for it */
  async publicStatus(): Promise<{ now: number; items: { id: string; part: string; status: string; ar: string; en: string; startedAt: number; endedAt: number | null }[] }> {
    const now = this.ctx.clock();
    const rows = (await this.ctx.repo.opsRecords.find({ kind: 'incident' }, { orderBy: ['createdAt', 'desc'], limit: 200 })).filter((r) => r.data.shown === true && (!r.closedAt || r.closedAt > now - 60 * DAY));
    const say = (v: unknown): string => (typeof v === 'string' ? v : '');
    return { now, items: rows.map((r) => ({ id: r.ref, part: String(r.data.part), status: r.status, ar: say(r.data.sayAr) || say(r.data.sayEn), en: say(r.data.sayEn) || say(r.data.sayAr), startedAt: typeof r.data.startedAt === 'number' ? r.data.startedAt : r.createdAt, endedAt: r.closedAt })) };
  }
  async publicHelp(): Promise<{ items: { slug: string; titleAr: string; titleEn: string | null; bodyAr: string; bodyEn: string | null; updatedAt: number }[] }> {
    const rows = await this.ctx.repo.opsRecords.find({ kind: 'article', status: 'shown' }, { orderBy: ['createdAt', 'asc'], limit: 300 });
    const say = (v: unknown): string | null => (typeof v === 'string' && v ? v : null);
    return { items: rows.map((r) => ({ slug: String(r.data.slug), titleAr: r.title, titleEn: say(r.data.titleEn), bodyAr: say(r.data.bodyAr) ?? '', bodyEn: say(r.data.bodyEn), updatedAt: r.updatedAt })) };
  }

  /* ------------------------------------------------------------ notices to many */

  /** whom a notice goes to: a confirmed address, not suspended, not leaving. For a team: its admins, who pay */
  private async readers(to: string): Promise<AccountRow[]> {
    const { repo } = this.ctx;
    const accounts = (await repo.accounts.find({ deletedAt: null, suspended: false })).filter((a) => a.emailVerified);
    if (to === 'all') return accounts;
    const subs = (await repo.subscriptions.find({ status: { in: ['active', 'past_due', 'on_hold'] } })).filter((s) => !s.free);
    const own = new Map(subs.filter((s) => s.ownerKind === 'account').map((s) => [s.ownerId, s.plan]));
    const teams = subs.filter((s) => s.ownerKind === 'team').map((s) => s.ownerId);
    const admins = new Set(to === 'paying' || to === 'teams' ? (teams.length ? await repo.teamMembers.find({ teamId: { in: teams }, role: 'admin' }) : []).map((m) => m.accountId) : []);
    return accounts.filter((a) => (to === 'teams' ? admins.has(a.id) : to === 'paying' ? own.has(a.id) || admins.has(a.id) : own.get(a.id) === to));
  }
  async noticeReaders(op: Operator, id: string): Promise<{ count: number }> {
    const r = await this.record(op, id);
    if (r.kind !== 'notice') throw new PanelRefusal('noRecord', 404);
    return { count: (await this.readers(String(r.data.to))).length };
  }

  async sendNotice(op: Operator, id: string, o: { confirm: string; code: string; ip: string }): Promise<{ count: number }> {
    const r = await this.record(op, id, true);
    if (r.kind !== 'notice') throw new PanelRefusal('noRecord', 404);
    if (r.status !== 'draft') throw new PanelRefusal('noticeSent', 409);
    if (!this.ctx.keptMailer.configured) throw new PanelRefusal('noMail', 409);
    const now = this.ctx.clock();
    if (r.data.about === 'price' && !(typeof r.data.from === 'number' && r.data.from >= now + PRICE_NOTICE_DAYS * DAY)) throw new PanelRefusal('noticeEarly', 409);
    if (o.confirm.trim().toUpperCase() !== r.ref) throw new PanelRefusal('confirmMismatch');
    const count = (await this.readers(String(r.data.to))).length;
    if (!count) throw new PanelRefusal('noticeNobody', 409);
    await this.panel.takeCode(op, o.code, o.ip);
    await this.ctx.repo.opsRecords.update(r.id, { status: 'sending', updatedAt: now, data: { ...r.data, total: count } });
    await this.event(r.id, op.email, 'change', '', { status: ['draft', 'sending'], total: count });
    await this.panel.audit(op.email, 'notice.send', { targetKind: 'record', targetId: r.id, detail: { ref: r.ref, count }, ip: o.ip });
    await enqueue(this.ctx, 'ops.notice', { recordId: r.id }, { key: `ops.notice:${r.id}` });
    return { count };
  }

  /**
   * Send the next of a notice's emails; answers when to go on, null when all are sent. Each one that went is written down
   * (when, and to which account): the proof that people were told. One whose service said no for good is written down too.
   */
  async runNotice(id: string): Promise<number | null> {
    const r = await this.ctx.repo.opsRecords.get(id);
    if (!r || r.status !== 'sending') return null;
    const done = new Set((await this.ctx.repo.opsEvents.find({ recordId: r.id, by: 'labib' })).map((e) => e.data?.accountId));
    const left = (await this.readers(String(r.data.to))).filter((a) => !done.has(a.id));
    for (const a of left.slice(0, NOTICE_BATCH)) {
      const doc = this.noticeDoc(r, a.locale === 'en' ? 'en' : a.locale === 'ar' ? 'ar' : null);
      let failed = false;
      try {
        await this.ctx.keptMailer.sendKept({ key: `notice-${r.id}-${a.id}`, to: a.email, locale: a.locale === 'en' ? 'en' : 'ar', subject: subjectLine(doc.parts.map((p) => p.heading).join(' | ')), text: bodyText(doc), doc });
      } catch (e) {
        if (!(e instanceof MailError && e.refused && e.suppressed)) throw e; // tried again by the worker, from where it stopped
        failed = true;
      }
      await this.event(r.id, 'labib', failed ? 'change' : 'out', '', { accountId: a.id, ...(failed ? { failed: true } : {}) });
    }
    if (left.length > NOTICE_BATCH) return this.ctx.clock() + 60_000;
    const all = await this.ctx.repo.opsEvents.find({ recordId: r.id, by: 'labib' });
    const now = this.ctx.clock();
    await this.ctx.repo.opsRecords.update(r.id, { status: 'sent', closedAt: now, updatedAt: now, data: { ...r.data, sent: all.filter((e) => e.kind === 'out').length, failed: all.filter((e) => e.data?.failed).length } });
    return null;
  }
  private noticeDoc(r: OpsRecordRow, locale: MailLang | null): MailDoc {
    const part = (lang: MailLang): MailDoc['parts'][number] | null => {
      const heading = r.data[lang === 'ar' ? 'subjectAr' : 'subjectEn'], body = r.data[lang === 'ar' ? 'bodyAr' : 'bodyEn'];
      if (typeof heading !== 'string' || typeof body !== 'string') return null;
      const from = typeof r.data.from === 'number' ? mailDate(r.data.from, lang) : null;
      return { lang, heading, blocks: [...body.split(/\n{2,}/).map((p) => ({ p })), ...(from ? [{ p: lang === 'ar' ? `يبدأ العمل به من ${from}.` : `It holds from ${from}.` }] : [])] };
    };
    const parts = (locale ? [part(locale) ?? part('ar')] : [part('ar'), part('en')]).filter((p): p is MailDoc['parts'][number] => !!p);
    return { parts, preview: (parts[0]!.blocks[0] as { p: string }).p.slice(0, 120), why: { ar: 'وصلتك هذه الرسالة لأن لديك حسابا في لبيب.', en: 'You got this because you have a Labib account.' } };
  }

  /* ------------------------------------------------------------ every hour (worker.ts) */

  /** the operators hear of what is due: numbers only, never a customer's name (an alert goes by email) */
  async sweep(): Promise<void> {
    const due = await this.dueNow();
    await this.ctx.alerts.state('ops:due', 'Something in the admin panel is due', due.slice(0, 50).map((r) => ({ key: `${r.id}:${r.dueAt}`, text: `${r.ref} (${r.kind}), due on ${mailDate(r.dueAt!, 'en')}` })));
    // a code past its last day, and a notice whose job was lost
    for (const r of await this.ctx.repo.opsRecords.find({ kind: 'code', closedAt: null, dueAt: { lt: this.ctx.clock() } })) await this.ctx.repo.opsRecords.update(r.id, { status: 'ended', closedAt: this.ctx.clock() });
    for (const r of await this.ctx.repo.opsRecords.find({ kind: 'notice', status: 'sending' })) await enqueue(this.ctx, 'ops.notice', { recordId: r.id }, { key: `ops.notice:${r.id}` });
  }
}
