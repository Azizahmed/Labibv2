'use client';
import { useCallback, useEffect, useState } from 'react';
import { Item, OpenLink, Pill, Table } from '../AdminRecords';
import { ADMIN, fill } from '@/lib/adminWords';
import { fmtDate, fmtDateTime, fmtSar } from '@/lib/api';
import type { Call, FormState, RecordLine } from '@/lib/ops';
import { kindOne, nowText, OPS, optionText, readyText } from '@/lib/opsWords';
import { num, type Lang } from '@/lib/strings';
import { CodeField, CopyButton, Field, Say, useAsk } from './Records';

/** one thing waiting for somebody: what, how many, since when, and where it is dealt with */
export interface NowLine { key: string; count: number; since: number | null; tab: string; /** the record or customer, when there is only one */ id?: string }
export interface OpsSummary { open: Record<string, number>; due: RecordLine[]; /** most urgent first; absent from a server from before it */ now?: NowLine[]; ready?: { key: string; ok: boolean }[] | null }

/** the first page's part: what waits now, what is late or due, and for the owner what Labib still needs before real customers come */
export function Today({ lang, sum, openRecord, openPlace }: { lang: Lang; sum: OpsSummary; openRecord: (kind: string, id: string) => void; openPlace: (tab: string, id?: string) => void }) {
  const o = OPS[lang];
  return (
    <>
      {sum.now ? (
        <div className="panel-card">
          <div className="panel-card-head"><h2>{o.nowTitle}</h2></div>
          {sum.now.length === 0 ? <p className="field-hint">{o.nowNone}</p> : (
            <ul className="ops-now">
              {sum.now.map((x) => (
                <li key={x.key}>
                  <button type="button" onClick={() => openPlace(x.tab, x.id)}>
                    <strong>{nowText(x.key, x.count, lang)}</strong>
                    {x.since ? <span className="field-hint">{fill(x.count > 1 ? o.sinceOldest : o.since, { date: fmtDateTime(x.since, lang) })}</span> : null}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      ) : null}
      <div className="panel-card">
        <div className="panel-card-head"><h2>{o.dueTitle}</h2></div>
        <Table lang={lang} empty={o.dueNone} head={[o.number, o.section, o.title, o.due, o.assignee]}>
          {sum.due.map((r) => (
            <tr key={r.id}>
              <td className="mono">{r.ref}</td><td>{kindOne(r.kind, lang)}</td><td className="ops-title"><OpenLink id={r.id} text={r.title} open={() => openRecord(r.kind, r.id)} />{r.data.priority === 'urgent' ? <> <Pill text={optionText('priority', 'urgent', lang)} tone="danger" /></> : null}</td>
              <td>{fmtDateTime(r.dueAt, lang)}{r.late ? <> <Pill text={o.late} tone="danger" /></> : null}</td><td><bdi>{r.assignee ?? '—'}</bdi></td>
            </tr>
          ))}
        </Table>
      </div>
      {sum.ready?.length ? (
        <div className="panel-card">
          <div className="panel-card-head"><div><h2>{o.readyTitle}</h2><p className="field-hint" style={{ marginTop: 4 }}>{o.readyLead}</p></div><Pill text={`\u2066${sum.ready.filter((x) => x.ok).length} / ${sum.ready.length}\u2069`} tone={sum.ready.every((x) => x.ok) ? 'ok' : 'warn'} /></div>
          <ul className="ops-ready">{sum.ready.map((x) => <li key={x.key}><span>{readyText(x.key, lang)}</span><Pill text={x.ok ? o.ok : o.notYet} tone={x.ok ? 'ok' : 'warn'} /></li>)}</ul>
        </div>
      ) : null}
    </>
  );
}

interface Missing { orderId: string; what: string; accountId: string; email: string | null; amount: number; at: number }
export function MissingInvoices({ lang, call, canWrite, write, openCustomer }: { lang: Lang; call: Call; canWrite: boolean; write: (draft: FormState) => void; openCustomer: (id: string) => void }) {
  const o = OPS[lang], c = ADMIN[lang];
  const [rows, setRows] = useState<Missing[]>([]);
  const { said, ask } = useAsk(lang);
  useEffect(() => { void ask(async () => { setRows((await call<{ items: Missing[] }>('/v1/admin/invoices/missing')).items); }); }, [ask, call]);
  if (said) return <div className="panel-card"><div className="panel-card-head"><h2>{o.missing}</h2></div><Say said={said} /></div>;
  if (!rows.length) return null;
  return (
    <div className="panel-card">
      <div className="panel-card-head"><div><h2>{o.missing} ({num(rows.length)})</h2><p className="field-hint" style={{ marginTop: 4 }}>{o.missingLead}</p></div></div>
      <Table lang={lang} head={[c.date, c.order, o.customer, o.title, o.amount, ...(canWrite ? [o.write] : [])]}>
        {rows.map((r) => (
          <tr key={`${r.orderId}${r.what}`}>
            <td>{fmtDate(r.at, lang)}</td><td className="mono">{r.orderId}</td><td><OpenLink id={r.accountId} text={r.email ?? r.accountId} open={openCustomer} /></td><td>{optionText('what', r.what, lang)}</td><td><strong>{fmtSar(r.amount, lang)}</strong></td>
            {canWrite ? <td><button type="button" className="button button-outline button-sm" onClick={() => write({ title: `${optionText('what', r.what, lang)} ${r.orderId}`, accountId: r.accountId, status: 'issued', amount: String(r.amount / 100), 'f.what': r.what, 'f.orderId': r.orderId, 'f.issuedAt': new Date(Date.now() + 3 * 3_600_000).toISOString().slice(0, 10) })}>{o.write}</button></td> : null}
          </tr>
        ))}
      </Table>
    </div>
  );
}

interface MonthLine { month: string; paid: number; refunded: number; vat: number; net: number; costs: number; left: number; newCustomers: number; ended: number; atStart: number }
interface MoneyReport { months: MonthLine[]; thin: { accountId: string | null; teamId: string | null; name: string; pays: number; costs: number }[]; server: { host: string; cost: number; computers: number }[] }
export function Reports({ lang, call, openCustomer, openTeam }: { lang: Lang; call: Call; openCustomer: (id: string) => void; openTeam: (id: string) => void }) {
  const o = OPS[lang];
  const [r, setR] = useState<MoneyReport | null>(null);
  const { busy, said, ask } = useAsk(lang);
  useEffect(() => { void ask(async () => { setR(await call('/v1/admin/reports')); }); }, [ask, call]);
  if (!r) return <div className="panel-card"><Say said={said} />{busy ? <p className="field-hint">{o.loading}</p> : null}</div>;
  const name = (m: string) => new Intl.DateTimeFormat(lang === 'ar' ? 'ar-SA-u-ca-gregory-nu-latn' : 'en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(Date.parse(`${m}-01T00:00:00Z`));
  const months = [...r.months].sort((a, b) => a.month.localeCompare(b.month)), most = Math.max(1, ...months.map((m) => Math.max(m.net, m.costs)));
  return (
    <>
      <div className="panel-card">
        <div className="panel-card-head"><div><h2>{o.reports}</h2><p className="field-hint" style={{ marginTop: 4 }}>{o.reportsLead}</p></div></div>
        {/* the picture of the table below: what came in without VAT beside what was spent */}
        <div className="ops-bars" aria-hidden="true">{months.map((m) => <div key={m.month} title={`${name(m.month)}: ${fmtSar(m.net, lang)} / ${fmtSar(m.costs, lang)}`}><span className="in" style={{ height: `${Math.max(0, (m.net / most) * 100)}%` }} /><span className="out" style={{ height: `${(m.costs / most) * 100}%` }} /></div>)}</div>
        <p className="field-hint ops-key"><span className="in" />{o.net}<span className="out" />{o.costs}</p>
        <Table lang={lang} head={[o.month, o.paid, o.refunded, o.vat, o.net, o.costs, o.left, o.newOnes, o.ended, o.churn]}>
          {[...months].reverse().map((m) => (
            <tr key={m.month}>
              <td>{name(m.month)}</td><td>{fmtSar(m.paid, lang)}</td><td>{fmtSar(m.refunded, lang)}</td><td>{fmtSar(m.vat, lang)}</td><td>{fmtSar(m.net, lang)}</td><td>{fmtSar(m.costs, lang)}</td>
              <td><strong style={m.left < 0 ? { color: 'var(--danger)' } : undefined}><bdi>{fmtSar(m.left, lang)}</bdi></strong></td><td>{num(m.newCustomers)}</td><td>{num(m.ended)}</td><td><bdi dir="ltr">{m.atStart ? `${Math.round((m.ended / m.atStart) * 1000) / 10}%` : '—'}</bdi></td>
            </tr>
          ))}
        </Table>
      </div>
      <div className="panel-card">
        <div className="panel-card-head"><div><h2>{o.thin}</h2><p className="field-hint" style={{ marginTop: 4 }}>{o.thinLead}</p></div></div>
        <Table lang={lang} empty={o.thinNone} head={[o.customer, o.pays, o.costsUs]}>{r.thin.map((t) => <tr key={t.accountId ?? t.teamId}><td><OpenLink id={(t.accountId ?? t.teamId)!} text={t.name} open={t.accountId ? openCustomer : openTeam} /></td><td>{fmtSar(t.pays, lang)}</td><td><strong>{fmtSar(t.costs, lang)}</strong></td></tr>)}</Table>
        {r.server.length ? <><h3 className="part">{o.perServer}</h3><div className="spec-list">{r.server.map((s) => <Item key={s.host} k={s.host}>{s.computers ? fmtSar(Math.round(s.cost / s.computers), lang) : fmtSar(s.cost, lang)}<span className="sub">{fill(o.each, { n: num(s.computers) })}</span></Item>)}</div></> : null}
      </div>
    </>
  );
}

interface StaffLine { email: string; role: string; fixed?: boolean; enrolled?: boolean; password?: boolean; addedAt?: number | null; lastSeenAt?: number | null }
const STAFF_ROLES = ['support', 'finance', 'tech', 'viewer'] as const;
/** who is on the panel: the owner adds, changes and takes off everyone but the owners, who are in the server's settings */
export function Staff({ lang, call }: { lang: Lang; call: Call }) {
  const o = OPS[lang], c = ADMIN[lang];
  const [rows, setRows] = useState<StaffLine[]>([]);
  const [email, setEmail] = useState(''), [role, setRole] = useState<string>('support'), [code, setCode] = useState('');
  const [key, setKey] = useState<{ email: string; secret: string } | null>(null);
  const { busy, said, ask } = useAsk(lang);
  const read = useCallback(async () => { setRows((await call<{ items: StaffLine[] }>('/v1/admin/staff')).items); }, [call]);
  useEffect(() => { void ask(read); }, [ask, read]);
  const roleName = (r: string): string => (r in o.roles ? o.roles[r as keyof typeof o.roles] : r);
  // a secret key leaves the screen when it is saved, or with the next thing done, whether that goes well or not
  const act = (fn: () => Promise<{ secret?: string; email?: string } | void>) => void ask(async () => {
    setKey(null);
    const r = await fn();
    setKey(r?.secret && r.email ? { email: r.email, secret: r.secret } : null);
    await read();
    return o.saved;
  }).finally(() => setCode(''));
  const ready = /^\d{6}$/.test(code);
  return (
    <div className="panel-card">
      <div className="panel-card-head"><div><h2>{o.staff}</h2><p className="field-hint" style={{ marginTop: 4 }}>{o.staffLead}</p></div></div>
      {key ? (
        <div className="alert alert-warn">
          <strong>{fill(o.staffKey, { email: key.email })}</strong><pre className="code-box" dir="ltr" style={{ marginBlock: 8 }}>{key.secret}</pre>
          <div className="ops-buttons" style={{ marginBlock: 0 }}><CopyButton lang={lang} text={key.secret} /><button type="button" className="button button-sm" onClick={() => setKey(null)}>{o.staffSaved}</button></div>
          <p style={{ marginTop: 8 }}>{o.staffHow}</p>
        </div>
      ) : null}
      <form onSubmit={(e) => { e.preventDefault(); act(async () => { const r = await call<{ email: string; secret?: string }>('/v1/admin/staff', { email, role, code }); setEmail(''); return r; }); }}>
        <div className="panel-grid-2">
          <Field label={o.staffEmail}>{(id) => <input id={id} dir="ltr" type="email" required maxLength={254} autoComplete="off" value={email} onChange={(e) => setEmail(e.target.value)} />}</Field>
          <Field label={o.staffRole} hint={o.staffRoles}>{(id) => <select id={id} value={role} onChange={(e) => setRole(e.target.value)}>{STAFF_ROLES.map((r) => <option key={r} value={r}>{roleName(r)}</option>)}</select>}</Field>
          <CodeField lang={lang} value={code} set={setCode} />
        </div>
        <button type="submit" className="button button-sm" disabled={busy}>{rows.some((r) => r.email === email.trim().toLowerCase()) ? o.staffChange : o.staffAdd}</button>
      </form>
      <div style={{ marginTop: 20 }}>
        <Say said={said} />
        <Table lang={lang} head={[c.email, o.staffRole, o.twoStep, o.password, o.lastSeen, '']}>
          {rows.map((r) => (
            <tr key={r.email}>
              <td><bdi>{r.email}</bdi></td><td>{roleName(r.role)}{r.fixed ? <span className="sub">{o.staffFixed}</span> : null}</td>
              <td><Pill text={r.enrolled ? c.yes : c.no} tone={r.enrolled ? 'ok' : 'warn'} /></td><td><Pill text={r.password ? c.yes : c.no} tone={r.password ? 'ok' : 'warn'} /></td><td>{r.lastSeenAt ? fmtDateTime(r.lastSeenAt, lang) : o.never}</td>
              <td>{r.fixed ? null : <span className="ops-buttons">
                <button type="button" className="button button-outline button-sm" disabled={busy || !ready} onClick={() => act(() => call(`/v1/admin/staff/${encodeURIComponent(r.email)}/authenticator`, { code }))}>{o.staffNew}</button>
                <button type="button" className="button button-danger button-sm" disabled={busy || !ready} onClick={() => act(async () => { await call(`/v1/admin/staff/${encodeURIComponent(r.email)}/remove`, { code }); })}>{o.staffRemove}</button>
              </span>}</td>
            </tr>
          ))}
        </Table>
      </div>
    </div>
  );
}
