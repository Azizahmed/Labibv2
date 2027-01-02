'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import { fmtDate, fmtDateTime, fmtSar } from '@/lib/api';
import { ADMIN, actionText, adminErrorText, computerState, fill, paymentStatus, planName, purposeText, standing, type AdminPlan } from '@/lib/adminWords';
import { CUSTOMER_SHOWS, type CustomerShow } from '@/lib/adminPlace';
import { useDraft } from '@/lib/drafts';
import type { Call } from '@/lib/ops';
import { OPS } from '@/lib/opsWords';
import { num, type Lang } from '@/lib/strings';

/** What the operators' panel shows of customers, teams, payments and the audit log: tables, and a page for one customer or team. */
export interface CustomerRow {
  id: string; email: string; name: string | null; createdAt: number; suspended: boolean; deleted: boolean;
  /** absent from a server from before it: no mark */
  emailVerified?: boolean;
  status: string; plan: (AdminPlan & { interval: string; status: string }) | null;
  /** on the panel: one of Labib's own people */
  staff?: boolean;
  /** a search found them by this, and by nothing of their own */
  via?: { kind: 'order' | 'computer' | 'team'; text: string };
}
/** one page of the customers, and how many each chip would list */
export interface CustomersPage { rows: CustomerRow[]; next?: string | null; counts?: Record<CustomerShow, number> }
export const customersPath = (q: string, show: CustomerShow, before?: string): string => {
  const ask = new URLSearchParams([...(q ? [['q', q]] : []), ...(show !== 'all' ? [['show', show]] : []), ...(before ? [['before', before]] : [])]).toString();
  return `/v1/admin/customers${ask ? `?${ask}` : ''}`;
};
export interface ComputerCell { id: string; state: string; cpu: number; memoryGb: number; diskGb: number; region: string; host: string | null; lastActiveAt: number; createdAt?: number }
export interface PaymentRow { id: string; at: number; email: string | null; accountId?: string; purpose: string; amount: number; status: string; refundedHalalas: number; notApplied?: boolean; /** what it paid for was done by hand */ handled?: boolean; plan: string | null }
export interface AuditRow { id: string; at: number; operator: string; action: string; targetKind: string | null; targetId: string | null; /** what was acted on, in words: an email, a team's or a server's name, a record's number */ targetName?: string | null; detail?: Record<string, unknown> | null; ip: string | null }
export interface TeamRow { id: string; name: string; createdAt: number; members: number; archived: boolean; plan: AdminPlan | null }
export interface CustomerDetail {
  line: CustomerRow; phone: string | null; locale: string | null; timeZone: string | null;
  devices: number; emailVerified: boolean; isOperator: boolean; canSuspend: boolean;
  computer: ComputerCell | null; teams: { id: string; name: string; role: string }[]; /** null: this role doesn't see the money */ payments: PaymentRow[] | null; history?: AuditRow[];
  staff?: boolean; canDelete?: boolean; deletion?: { deleteAt: number } | null;
}
export interface TeamDetail {
  team: TeamRow; logins: string; computer: ComputerCell | null; openInvites: number;
  members: { accountId: string; email: string; name: string | null; role: string; since: number; suspended: boolean }[];
}
type Open = (id: string) => void;

export const Pill = ({ text, tone }: { text: string; tone: string }) => <span className={`pill pill-${tone}`}>{text}</span>;
export const Item = ({ k, children, mono }: { k: string; children: React.ReactNode; mono?: boolean }) => <div className="spec-item"><small>{k}</small><strong className={mono ? 'mono' : undefined}>{children}</strong></div>;
export const OpenLink = ({ id, text, open }: { id: string; text: string; open: Open }) => <button type="button" className="link-btn" onClick={() => open(id)}><bdi>{text}</bdi></button>;

export function Table({ lang, head, empty, children }: { lang: Lang; head: string[]; empty?: string; children: React.ReactNode[] }) {
  if (children.length === 0) return <p className="field-hint">{empty ?? ADMIN[lang].none}</p>;
  return (
    <div className="data-table-wrap" tabIndex={0} role="group">
      <table className="data-table lines"><thead><tr>{head.map((h) => <th key={h} scope="col">{h}</th>)}</tr></thead><tbody>{children}</tbody></table>
    </div>
  );
}

function Plan({ lang, plan }: { lang: Lang; plan: AdminPlan | null }) {
  const c = ADMIN[lang];
  if (!plan) return <span className="field-hint">{c.noPlan}</span>;
  const more = plan.free ? [c.free] : [
    ...(plan.interval ? [plan.interval === 'yearly' ? c.yearly : c.monthly] : []), ...(plan.seats ? [fill(c.seats, { n: num(plan.seats) })] : []),
    ...(plan.monthlyHalalas === null ? [] : [fill(c.perMonth, { amount: fmtSar(plan.monthlyHalalas, lang) })]), ...(plan.offer ? [c.offer] : []),
  ];
  return <>{planName(plan.plan, lang)}{more.length ? <span className="sub">{more.join(' · ')}</span> : null}</>;
}

/** the way back to the list, and the name of who is shown: it takes the focus, since what was pressed is gone */
export function Top({ back, onBack, title, sub }: { back: string; onBack: () => void; title: string; sub: string }) {
  const h = useRef<HTMLHeadingElement>(null);
  useEffect(() => { h.current?.focus({ preventScroll: true }); window.scrollTo({ top: 0 }); }, []);
  return (
    <div className="panel-card-head">
      <div style={{ minWidth: 0 }}>
        <h2 ref={h} tabIndex={-1} style={{ outline: 0, overflowWrap: 'anywhere' }}><bdi>{title}</bdi></h2>
        <p className="field-hint"><bdi>{sub}</bdi></p>
      </div>
      <button type="button" className="button button-outline button-sm" onClick={onBack}>{back}</button>
    </div>
  );
}

function Computer({ lang, computer: m }: { lang: Lang; computer: ComputerCell | null }) {
  const c = ADMIN[lang];
  return (
    <section>
      <h3 className="part">{c.computer}</h3>
      {m ? (
        <div className="spec-list">
          <Item k={c.status}><Pill {...computerState(m.state, lang)} /></Item>
          <Item k={c.size}>{fill(c.sizeOf, { cpu: m.cpu, memory: m.memoryGb, disk: m.diskGb })}</Item>
          <Item k={c.server} mono>{m.host ?? m.region}</Item>
          <Item k={c.lastActive}>{fmtDateTime(m.lastActiveAt, lang)}</Item>
          {m.createdAt ? <Item k={c.created}>{fmtDate(m.createdAt, lang)}</Item> : null}
          <Item k={c.id} mono>{m.id}</Item>
        </div>
      ) : <p className="field-hint">{c.noComputer}</p>}
    </section>
  );
}

export function CustomersTable({ lang, rows, empty, open }: { lang: Lang; rows: CustomerRow[]; empty: string; open: Open }) {
  const c = ADMIN[lang];
  return (
    <Table lang={lang} empty={empty} head={[c.customerEmail, c.name, c.plan, c.status, c.joined]}>
      {rows.map((u) => (
        <tr key={u.id}>
          <td>
            <OpenLink id={u.id} text={u.email} open={open} />{u.staff ? <> <Pill text={c.staff} tone="neutral" /></> : null}
            {u.emailVerified === false && !u.deleted ? <span className="sub">{c.notVerified}</span> : null}
            {u.via ? <span className="sub long">{fill(c.via[u.via.kind], { text: `\u2068${u.via.text}\u2069` })}</span> : null}
          </td>
          <td><bdi>{u.name}</bdi></td>
          <td><Plan lang={lang} plan={u.plan} /></td>
          <td><Pill {...standing(u, lang)} /></td>
          <td>{fmtDate(u.createdAt, lang)}</td>
        </tr>
      ))}
    </Table>
  );
}

/**
 * The customers: a search, chips that cut the list, and its pages. `q` is what was searched for and `typed` what is in the
 * box; a new `version` reads the list again.
 */
export function Customers({ lang, call, q, typed, show, version, onTyped, onSearch, onShow, open }: {
  lang: Lang; call: Call; q: string; typed: string; show: CustomerShow; version: number;
  onTyped: (v: string) => void; onSearch: (q: string) => void; onShow: (show: CustomerShow) => void; open: Open;
}) {
  const c = ADMIN[lang];
  const wanted = `${show} ${q}`;
  const [page, setPage] = useState<(CustomersPage & { of: string }) | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  /** the newest asking: an older answer that arrives after it is dropped */
  const latest = useRef(0);
  const read = useCallback(async (before?: string) => {
    const mine = ++latest.current;
    setBusy(true);
    setError('');
    try {
      const r = await call<CustomersPage>(customersPath(q, show, before));
      if (mine === latest.current) setPage((p) => ({ ...r, of: wanted, rows: before && p ? [...p.rows, ...r.rows] : r.rows }));
    } catch (e) {
      if (mine === latest.current) setError(adminErrorText(e, lang));
    } finally {
      if (mine === latest.current) setBusy(false);
    }
  }, [call, q, show, wanted, lang]);
  useEffect(() => { void read(); }, [read, version]);
  // another chip's or search's rows are never shown under this one
  const shown = page?.of === wanted ? page : null;

  return (
    <div className="panel-card">
      <form role="search" className="search" onSubmit={(e) => { e.preventDefault(); const next = typed.trim(); if (next === q) void read(); else onSearch(next); }}>
        <div className="field"><input aria-label={c.search} aria-describedby="customers-hint" dir="auto" placeholder={c.search} value={typed} onChange={(e) => onTyped(e.target.value)} /></div>
        <button type="submit" className="button" disabled={busy}>{c.searchBtn}</button>
      </form>
      <p id="customers-hint" className="field-hint search-hint">{c.searchHint}</p>
      <div className="filter-chips" role="group" aria-label={c.showLabel}>
        {CUSTOMER_SHOWS.map((k) => <button key={k} type="button" className="filter-chip" aria-pressed={show === k} onClick={() => onShow(k)}>{c.shows[k]}{page?.counts ? <span>{num(page.counts[k])}</span> : null}</button>)}
      </div>
      <div aria-live="polite">{error ? <div className="alert alert-err">{error}</div> : null}</div>
      {shown ? <CustomersTable lang={lang} rows={shown.rows} empty={q ? c.noMatch : show === 'all' ? c.none : c.noneShown} open={open} /> : error ? null : <p className="field-hint" role="status">{c.loading}</p>}
      {shown?.next ? <button type="button" className="button button-outline button-sm" style={{ marginTop: 14 }} disabled={busy} onClick={() => void read(shown.next!)}>{c.showMore}</button> : null}
    </div>
  );
}

/** one customer; `children`: what the owner can give or send them, between what is known and the suspending */
export function CustomerPage({ lang, d, busy, onBack, openTeam, onSuspend, children }: {
  lang: Lang; d: CustomerDetail; busy: boolean; onBack: () => void; openTeam: Open; children?: React.ReactNode;
  onSuspend: (suspended: boolean, reason: string, confirm: string) => Promise<boolean>;
}) {
  const c = ADMIN[lang];
  const u = d.line, p = u.plan;
  // what is typed to suspend someone is kept while something else is looked at
  const [{ reason, confirm }, setTyped, forget] = useDraft(`suspend:${u.id}`, { reason: '', confirm: '' });
  return (
    <div className="panel-card">
      <Top back={c.backCustomers} onBack={onBack} title={u.email} sub={u.name ?? ''} />
      <div className="spec-list">
        <Item k={c.status}><Pill {...standing(u, lang)} />{u.staff ? <> <Pill text={c.staff} tone="neutral" /></> : null}</Item>
        <Item k={c.emailVerified}><Pill text={d.emailVerified ? c.yes : c.no} tone={d.emailVerified ? 'ok' : 'warn'} /></Item>
        <Item k={c.plan}><Plan lang={lang} plan={p} /></Item>
        {p ? <Item k={p.free ? c.freeUntil : c.renews}>{p.free ? (p.free.until ? fmtDate(p.free.until, lang) : c.noEnd) : fmtDate(p.periodEnd, lang)}</Item> : null}
        <Item k={c.joined}>{fmtDate(u.createdAt, lang)}</Item>
        <Item k={c.phone} mono>{d.phone ?? '—'}</Item>
        <Item k={c.sessions}>{num(d.devices)}</Item>
        <Item k={c.language} mono>{d.locale ?? '—'}</Item>
        <Item k={c.timeZone} mono>{d.timeZone ?? '—'}</Item>
        <Item k={c.id} mono>{u.id}</Item>
        {d.deletion ? <Item k={c.deletionAt}>{fmtDate(d.deletion.deleteAt, lang)}</Item> : null}
      </div>
      <Computer lang={lang} computer={d.computer} />
      {children}
      <section>
        <h3 className="part">{c.tabTeams}</h3>
        <Table lang={lang} head={[c.team, c.role]}>{d.teams.map((x) => <tr key={x.id}><td><OpenLink id={x.id} text={x.name} open={openTeam} /></td><td>{x.role === 'admin' ? c.roleAdmin : c.roleMember}</td></tr>)}</Table>
      </section>
      {d.payments ? (
        <section>
          <h3 className="part">{c.tabPayments}</h3>
          <PaymentsTable lang={lang} rows={d.payments} />
        </section>
      ) : <p className="field-hint" style={{ marginBlock: 26 }}>{c.paymentsHidden}</p>}
      <section>
        <h3 className="part">{u.suspended ? c.unsuspendTitle : c.suspendTitle}</h3>
        {u.deleted ? null : d.isOperator && !u.suspended ? <p className="field-hint">{c.operatorAccount}</p> : !d.canSuspend ? <p className="field-hint">{c.viewOnly}</p> : (
          <form onSubmit={(e) => { e.preventDefault(); void onSuspend(!u.suspended, reason, confirm).then((ok) => { if (ok) forget(); }); }}>
            <p className="field-hint" style={{ marginBottom: 12 }}>{u.suspended ? c.unsuspendLead : c.suspendLead}</p>
            <div className="panel-grid-2">
              <div className="field"><label htmlFor="sus-why">{c.reason}</label><input id="sus-why" dir="auto" required minLength={3} maxLength={500} autoComplete="off" value={reason} onChange={(e) => setTyped({ reason: e.target.value, confirm })} /></div>
              <div className="field"><label htmlFor="sus-who">{c.confirmEmail}</label><input id="sus-who" dir="ltr" required autoComplete="off" value={confirm} onChange={(e) => setTyped({ reason, confirm: e.target.value })} /></div>
            </div>
            <button type="submit" className={u.suspended ? 'button button-sm' : 'button button-danger button-sm'} disabled={busy || confirm.trim().toLowerCase() !== u.email.toLowerCase()}>{u.suspended ? c.unsuspendBtn : c.suspendBtn}</button>
          </form>
        )}
      </section>
      <section>
        <h3 className="part">{c.history}</h3>
        <AuditTable lang={lang} rows={d.history ?? []} />
      </section>
    </div>
  );
}

export function TeamsTable({ lang, rows, open }: { lang: Lang; rows: TeamRow[]; open: Open }) {
  const c = ADMIN[lang];
  return (
    <Table lang={lang} head={[c.team, c.members, c.plan, c.status, c.created]}>
      {rows.map((x) => <tr key={x.id}><td><OpenLink id={x.id} text={x.name} open={open} /></td><td>{num(x.members)}</td><td><Plan lang={lang} plan={x.plan} /></td><td><Pill {...standing(x, lang)} /></td><td>{fmtDate(x.createdAt, lang)}</td></tr>)}
    </Table>
  );
}

/** `children`: what an owner can do for the team, after what is known */
export function TeamPage({ lang, d, onBack, openCustomer, children }: { lang: Lang; d: TeamDetail; onBack: () => void; openCustomer: Open; children?: React.ReactNode }) {
  const c = ADMIN[lang];
  const x = d.team;
  return (
    <div className="panel-card">
      <Top back={c.backTeams} onBack={onBack} title={x.name} sub={x.id} />
      <div className="spec-list">
        <Item k={c.status}><Pill {...standing(x, lang)} /></Item>
        <Item k={c.plan}><Plan lang={lang} plan={x.plan} /></Item>
        {x.plan?.periodEnd ? <Item k={c.renews}>{fmtDate(x.plan.periodEnd, lang)}</Item> : null}
        <Item k={c.created}>{fmtDate(x.createdAt, lang)}</Item>
        <Item k={c.logins}>{d.logins === 'shared' ? c.loginsShared : c.loginsOwn}</Item>
        <Item k={c.openInvites}>{num(d.openInvites)}</Item>
      </div>
      {x.plan && x.plan.monthlyHalalas === null ? <p className="field-hint">{c.paymentsHidden}</p> : null}
      <Computer lang={lang} computer={d.computer} />
      <h3 className="part">{c.members}</h3>
      <Table lang={lang} head={[c.customerEmail, c.name, c.role, c.since]}>
        {d.members.map((m) => (
          <tr key={m.accountId}>
            <td><OpenLink id={m.accountId} text={m.email || m.accountId} open={openCustomer} />{m.suspended ? <span className="sub">{standing({ suspended: true, plan: null }, lang).text}</span> : null}</td>
            <td><bdi>{m.name}</bdi></td><td>{m.role === 'admin' ? c.roleAdmin : c.roleMember}</td><td>{fmtDate(m.since, lang)}</td>
          </tr>
        ))}
      </Table>
      {children}
    </div>
  );
}

/** `open`: also whose payment it is, as a way to their page; `refund`: giving one back; `settle`: marking one that wasn't delivered as done */
export function PaymentsTable({ lang, rows, open, refund, settle }: { lang: Lang; rows: PaymentRow[]; open?: Open; refund?: (p: PaymentRow) => void; settle?: (p: PaymentRow) => void }) {
  const c = ADMIN[lang];
  const acts = !!(refund || settle);
  return (
    <Table lang={lang} head={[c.date, c.order, ...(open ? [c.customerEmail] : []), c.purpose, c.amount, c.status, ...(acts ? [c.actions] : [])]}>
      {rows.map((p) => (
        <tr key={p.id}>
          <td>{fmtDateTime(p.at, lang)}</td>
          <td className="mono">{p.id}</td>
          {open ? <td>{p.accountId ? <OpenLink id={p.accountId} text={p.email ?? p.accountId} open={open} /> : <bdi>{p.email}</bdi>}</td> : null}
          <td>{purposeText(p.purpose, lang)}{p.plan ? <span className="sub">{planName(p.plan, lang)}</span> : null}</td>
          <td><strong>{fmtSar(p.amount, lang)}</strong>{p.refundedHalalas ? <span className="sub">{fill(c.refunded, { amount: fmtSar(p.refundedHalalas, lang) })}</span> : null}</td>
          <td><Pill {...paymentStatus(p.status, lang)} />{p.notApplied ? <> <Pill text={c.notApplied} tone="warn" /></> : null}{p.handled ? <> <Pill text={c.handled} tone="neutral" /></> : null}</td>
          {acts ? (
            <td>
              <div className="row-acts">
                {refund && p.status === 'approved' && !p.refundedHalalas ? <button type="button" className="button button-outline button-sm" onClick={() => refund(p)}>{OPS[lang].refund}</button> : null}
                {settle && p.notApplied ? <button type="button" className="button button-outline button-sm" onClick={() => settle(p)}>{c.markDone}</button> : null}
              </div>
            </td>
          ) : null}
        </tr>
      ))}
    </Table>
  );
}

/** `open`: the whole log, with what each line was done to; without, one customer's */
export function AuditTable({ lang, rows, open }: { lang: Lang; rows: AuditRow[]; open?: Open }) {
  const c = ADMIN[lang];
  return (
    <Table lang={lang} head={[c.when, c.who, c.what, ...(open ? [c.target, c.ip] : [])]}>
      {rows.map((a) => {
        const name = a.targetName ?? a.targetId;
        return (
          <tr key={a.id}>
            <td>{fmtDateTime(a.at, lang)}</td>
            <td><bdi>{a.operator === 'cli' ? c.theServer : a.operator}</bdi></td>
            <td>{actionText(a.action, lang)}{typeof a.detail?.reason === 'string' ? <span className="sub long"><bdi>{a.detail.reason}</bdi></span> : null}</td>
            {open ? (
              <td>
                {a.targetKind === 'account' && a.targetId ? <OpenLink id={a.targetId} text={name!} open={open} /> : <bdi>{name}</bdi>}
                {/* the number it is kept under, for whoever looks it up */}
                {a.targetName && a.targetName !== a.targetId ? <span className="sub mono"><bdi dir="ltr">{a.targetId}</bdi></span> : null}
              </td>
            ) : null}
            {open ? <td className="mono">{a.ip}</td> : null}
          </tr>
        );
      })}
    </Table>
  );
}
