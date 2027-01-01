import type { PanelRole } from '../config';

/**
 * What the operators keep in the panel beside accounts and payments (docs/contracts/backend-api.md, "Operations"): each
 * kind of record with its statuses and fields. One table holds them all (`ops_records`), so a new kind is an entry here and
 * its words on the website (labib/site/lib/opsWords.ts; its test reads this file), nothing else.
 *
 * An area is who may see and change a kind. What an operator may do is decided by the server alone (service.ts).
 */
export type Area = 'support' | 'sales' | 'finance' | 'tech' | 'legal';
export type FieldType = 'text' | 'long' | 'email' | 'phone' | 'url' | 'number' | 'date' | 'bool' | 'choice' | 'tags' | 'slug';
export interface FieldDef { type: FieldType; options?: readonly string[]; required?: boolean }
export interface KindDef {
  area: Area;
  /** the letter its number starts with: T-0001 */
  letter: string;
  statuses: readonly string[];
  /** the statuses in which nothing is left to do */
  over: readonly string[];
  fields: Record<string, FieldDef>;
  /** it is about a customer: an account can be named */
  person?: boolean;
  /** it has a date something must be done by; the operators are told this many days before (services/alerts.ts) */
  due?: { warnDays: number; /** set by itself when none is given: so many hours after it is made */ hours?: number };
  /** it has an amount of money, in the smallest unit of its currency (`currency`, else SAR) */
  money?: boolean;
  /** only an owner may change it */
  ownerWrites?: boolean;
  /** what happens to it when its customer's account is deleted: kept without their name (money and law), or deleted */
  keep?: boolean;
}

const CURRENCY: FieldDef = { type: 'choice', options: ['SAR', 'USD'], required: true };

export const KINDS = {
  /** a customer's own file: tags, when to write to them next, and the log of what was said. One per account, made on first use */
  profile: { area: 'support', letter: 'C', statuses: ['open'], over: [], person: true, due: { warnDays: 0 }, fields: { tags: { type: 'tags' }, company: { type: 'text' }, about: { type: 'long' } } },
  ticket: {
    area: 'support', letter: 'T', statuses: ['open', 'waiting', 'solved'], over: ['solved'], person: true, due: { warnDays: 0, hours: 24 },
    fields: {
      category: { type: 'choice', options: ['complaint', 'problem', 'billing', 'account', 'suggestion', 'abuse'], required: true },
      priority: { type: 'choice', options: ['normal', 'urgent'], required: true },
      channel: { type: 'choice', options: ['email', 'app', 'website', 'phone', 'whatsapp', 'social'], required: true },
      email: { type: 'email' }, body: { type: 'long' }, app: { type: 'long' },
    },
  },
  lead: {
    area: 'sales', letter: 'L', statuses: ['new', 'contacted', 'offered', 'won', 'lost'], over: ['won', 'lost'], person: true, due: { warnDays: 0 }, money: true,
    fields: { company: { type: 'text' }, email: { type: 'email' }, phone: { type: 'phone' }, source: { type: 'choice', options: ['website', 'referral', 'social', 'event', 'search', 'other'], required: true }, seats: { type: 'number' }, about: { type: 'long' } },
  },
  contract: {
    area: 'sales', letter: 'K', statuses: ['draft', 'sent', 'active', 'ended'], over: ['ended'], person: true, due: { warnDays: 30 }, money: true, keep: true,
    fields: { company: { type: 'text', required: true }, crNumber: { type: 'text' }, vatNumber: { type: 'text' }, seats: { type: 'number' }, startsAt: { type: 'date' }, payment: { type: 'choice', options: ['card', 'transfer'], required: true }, url: { type: 'url' }, about: { type: 'long' } },
  },
  invoice: {
    area: 'finance', letter: 'I', statuses: ['needed', 'issued', 'cancelled'], over: ['issued', 'cancelled'], person: true, money: true, keep: true,
    fields: { what: { type: 'choice', options: ['invoice', 'credit_note'], required: true }, orderId: { type: 'text' }, number: { type: 'text' }, url: { type: 'url' }, issuedAt: { type: 'date' } },
  },
  dispute: {
    area: 'finance', letter: 'D', statuses: ['open', 'answered', 'won', 'lost'], over: ['won', 'lost'], person: true, due: { warnDays: 3, hours: 7 * 24 }, money: true, keep: true,
    fields: { orderId: { type: 'text', required: true }, reason: { type: 'text' }, about: { type: 'long' } },
  },
  /** what Labib pays for: a server, a service, a subscription */
  cost: {
    area: 'finance', letter: 'V', statuses: ['active', 'ended'], over: ['ended'], due: { warnDays: 14 }, money: true,
    fields: {
      category: { type: 'choice', options: ['server', 'hosting', 'email', 'models', 'domain', 'store', 'office', 'other'], required: true }, currency: CURRENCY,
      every: { type: 'choice', options: ['month', 'year', 'once'], required: true }, server: { type: 'text' }, holder: { type: 'text' }, url: { type: 'url' }, about: { type: 'long' },
    },
  },
  incident: {
    area: 'tech', letter: 'N', statuses: ['looking', 'found', 'watching', 'over'], over: ['over'],
    fields: { shown: { type: 'bool' }, part: { type: 'choice', options: ['all', 'app', 'computers', 'signin', 'payments', 'website', 'relay'], required: true }, sayAr: { type: 'long' }, sayEn: { type: 'long' }, startedAt: { type: 'date' }, cause: { type: 'long' } },
  },
  /** a person's request about their own data (PDPL) */
  privacy: {
    area: 'legal', letter: 'P', statuses: ['received', 'checked', 'done', 'refused'], over: ['done', 'refused'], person: true, due: { warnDays: 7, hours: 30 * 24 }, keep: true,
    fields: { what: { type: 'choice', options: ['access', 'copy', 'correct', 'delete', 'withdraw'], required: true }, email: { type: 'email' }, about: { type: 'long' } },
  },
  /** an official body asks for a customer's data */
  authority: {
    area: 'legal', letter: 'A', statuses: ['received', 'checked', 'answered', 'refused'], over: ['answered', 'refused'], person: true, due: { warnDays: 3 }, ownerWrites: true, keep: true,
    fields: { body: { type: 'text', required: true }, reference: { type: 'text' }, about: { type: 'long' }, given: { type: 'long' } },
  },
  /** personal data got out: SDAIA is told within 72 hours of knowing */
  breach: {
    area: 'legal', letter: 'B', statuses: ['open', 'told', 'over'], over: ['over'], due: { warnDays: 3, hours: 72 }, ownerWrites: true,
    fields: { people: { type: 'number' }, what: { type: 'long', required: true }, toldAuthority: { type: 'bool' }, toldPeople: { type: 'bool' }, about: { type: 'long' } },
  },
  /** what Labib's team does in a case that is rare and serious */
  policy: { area: 'legal', letter: 'R', statuses: ['draft', 'approved'], over: [], ownerWrites: true, fields: { body: { type: 'long', required: true } } },
  /** a ready answer for support */
  reply: { area: 'support', letter: 'Y', statuses: ['active', 'ended'], over: ['ended'], fields: { bodyAr: { type: 'long', required: true }, bodyEn: { type: 'long' } } },
  /** a page of the help centre */
  article: {
    area: 'support', letter: 'H', statuses: ['draft', 'shown'], over: [],
    fields: { slug: { type: 'slug', required: true }, titleEn: { type: 'text' }, bodyAr: { type: 'long', required: true }, bodyEn: { type: 'long' } },
  },
  /** a code that gives the starter plan's monthly price for some months */
  code: {
    area: 'finance', letter: 'E', statuses: ['active', 'ended'], over: ['ended'], due: { warnDays: 0 }, money: true, ownerWrites: true,
    fields: { code: { type: 'slug', required: true }, months: { type: 'number', required: true }, uses: { type: 'number' } },
  },
  /** an email to many customers, a price change first of all: what was sent to whom is kept. Never an advertisement: those need the person's own yes first (PDPL), and Labib doesn't ask for it */
  notice: {
    area: 'finance', letter: 'M', statuses: ['draft', 'sending', 'sent'], over: ['sent'], ownerWrites: true,
    fields: {
      about: { type: 'choice', options: ['price', 'terms', 'service'], required: true }, to: { type: 'choice', options: ['paying', 'all', 'starter', 'pro', 'max', 'ultra', 'teams'], required: true },
      from: { type: 'date' }, subjectAr: { type: 'text', required: true }, subjectEn: { type: 'text' }, bodyAr: { type: 'long', required: true }, bodyEn: { type: 'long' },
    },
  },
} as const satisfies Record<string, KindDef>;
export type Kind = keyof typeof KINDS;
export const isKind = (k: string): k is Kind => Object.hasOwn(KINDS, k);
export const kindOf = (k: Kind): KindDef => KINDS[k];

/** who reads and who changes each area. `viewer` reads everything and changes nothing, as before there were other roles */
const ALL: readonly Area[] = ['support', 'sales', 'finance', 'tech', 'legal'];
const READS: Record<PanelRole, readonly Area[]> = { owner: ALL, viewer: ALL, support: ['support', 'sales', 'tech'], finance: ['support', 'sales', 'finance'], tech: ['support', 'tech'] };
const WRITES: Record<PanelRole, readonly Area[]> = { owner: ALL, viewer: [], support: ['support', 'sales'], finance: ['sales', 'finance'], tech: ['support', 'tech'] };
export const mayRead = (role: PanelRole, k: Kind): boolean => READS[role].includes(KINDS[k].area);
export const mayWrite = (role: PanelRole, k: Kind): boolean => WRITES[role].includes(KINDS[k].area) && (role === 'owner' || !kindOf(k).ownerWrites);

/** Riyals for a dollar: the riyal is pegged to it */
export const USD_SAR = 3.75;
/** an amount in halalas, whatever it was written in */
export const inHalalas = (amount: number, currency: unknown): number => (currency === 'USD' ? Math.round(amount * USD_SAR) : amount);
