'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Footer, Header } from '../Chrome';
import {
  AuditTable, CustomerPage, Customers, PaymentsTable, TeamPage, TeamsTable,
  type AuditRow, type CustomerDetail, type PaymentRow, type TeamDetail, type TeamRow,
} from '../AdminRecords';
import { FreeComputer } from '../FreeComputer';
import { FreeModels } from '../FreeModels';
import { MoveComputers } from '../MoveComputers';
import { OtpPasswordReset } from '../OtpPasswordReset';
import { Servers, type ServerItem } from '../Servers';
import { CustomerDesk, RefundPage, SettlePayment, Suspects, TeamAdmin } from '../ops/Acts';
import { MissingInvoices, Reports, Staff, Today, type OpsSummary } from '../ops/Desk';
import { CopyButton, RecordsSection, type Desk } from '../ops/Records';
import { ADMIN, adminErrorText, enrolCommand, fill } from '@/lib/adminWords';
import { GROUPS, readPlace, writePlace, type Place, type Tab } from '@/lib/adminPlace';
import {
  apiFetch, ApiClientError, fmtSar, loadAdminSession, saveAdminSession, sessionEnded, type AdminSession,
} from '@/lib/api';
import { clearDrafts } from '@/lib/drafts';
import type { FormState, PanelMe } from '@/lib/ops';
import { kindTab, OPS } from '@/lib/opsWords';
import { num, type Lang } from '@/lib/strings';

interface AdminOverview {
  overview: {
    customers: number; newCustomers30: number; suspended: number; payingCustomers: number;
    freePlans?: number; trials: number; pastDue: number; teams: number;
    /** Labib's own people: in none of the customer figures */
    staffAccounts?: number;
    /** null: this role doesn't see the money */
    monthlyHalalas: number | null; monthlyNetHalalas: number | null; received30Halalas: number | null;
    computers: number; computersRunning: number;
  };
  hostsCount: number;
  hostsReachable: number;
}

/** what a role needs to see a section that isn't a kind of record */
const NEEDS: Partial<Record<Tab, string>> = { overview: 'view', customers: 'view', teams: 'view', servers: 'view', models: 'view', payments: 'money', reports: 'money', staff: 'staff', audit: 'audit' };
/** what a server from before there were roles let its two do */
const oldMe = (s: AdminSession): PanelMe => ({ email: s.email, role: s.role, can: ['view', 'money', 'audit', ...(s.role === 'owner' ? ['suspend', 'servers', 'hosts', 'free', 'models', 'delete'] : [])], reads: [], writes: [], kinds: {} });
const customerPath = (id: string): string => `/v1/admin/customers/${encodeURIComponent(id)}`;
const teamPath = (id: string): string => `/v1/admin/teams/${encodeURIComponent(id)}`;
/** this page's address at a place */
const addressOf = (p: Place): string => `${window.location.pathname}${window.location.search}${writePlace(p)}`;

/**
 * The operators' panel (`/admin/`, `/en/admin/`): Labib's only one. The server decides everything
 * (labib/server/src/panel/api.ts); this shows what it answers, and asks for a change in the operator's words.
 */
export function AdminConsole({ lang }: { lang: Lang }) {
  const c = ADMIN[lang];
  const [session, setSession] = useState<AdminSession | null>(null);
  const [booting, setBooting] = useState(true);

  // signing in
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [totpStep, setTotpStep] = useState(false);
  const [totpCode, setTotpCode] = useState('');
  const [resetMode, setResetMode] = useState(false);
  const [loginBusy, setLoginBusy] = useState(false);
  const [loginErr, setLoginErr] = useState('');
  /** the operator has no authenticator yet: the command that makes one */
  const [enrolFirst, setEnrolFirst] = useState('');
  /** they were signed in and the session is over: the form says why */
  const [ended, setEnded] = useState(false);
  /** who was signed in here last: the same person carries on where they were */
  const who = useRef('');

  // where the page is (lib/adminPlace.ts); the ref is the same, for what runs outside a render
  const [place, setPlace] = useState<Place>({ tab: 'overview' });
  const at = useRef(place);
  /** a new record with something in it already, for the section it was started from. `n` makes each one a new one */
  const [start, setStart] = useState<{ n: number; tab: Tab; draft: FormState } | null>(null);

  // the sections and what is in them
  const [me, setMe] = useState<PanelMe | null>(null);
  const [sum, setSum] = useState<OpsSummary | null>(null);
  const [staff, setStaff] = useState<Desk['staff']>([]);
  const [ov, setOv] = useState<AdminOverview | null>(null);
  const [servers, setServers] = useState<ServerItem[]>([]);
  /** what is in the customers' search box, and what was searched for */
  const [typed, setTyped] = useState('');
  const [q, setQ] = useState('');
  /** goes up with every reading: what reads for itself reads again */
  const [version, setVersion] = useState(0);
  const [customer, setCustomer] = useState<CustomerDetail | null>(null);
  const [resetUrl, setResetUrl] = useState<{ id: string; url: string } | null>(null);
  const [teams, setTeams] = useState<TeamRow[]>([]);
  const [team, setTeam] = useState<TeamDetail | null>(null);
  const [payments, setPayments] = useState<{ rows: PaymentRow[]; next: number | null }>({ rows: [], next: null });
  /** the payment last opened, so it stays open when the list is read again without it */
  const [acting, setActing] = useState<PaymentRow | null>(null);
  const [audit, setAudit] = useState<AuditRow[]>([]);

  const [busy, setBusy] = useState(false);
  const [banner, setBanner] = useState<{ ok: boolean; text: string } | null>(null);

  /** go to a place: the address follows, so a refresh and the back button come here again */
  const goTo = useCallback((to: Place, how: 'push' | 'replace' = 'push') => {
    const moved = writePlace(to) !== writePlace(at.current);
    window.history[how === 'push' && moved ? 'pushState' : 'replaceState'](null, '', addressOf(to));
    at.current = to;
    setPlace(to);
    setBanner(null);
  }, []);
  /** the same, by a press: `draft` starts a new record there */
  const show = (to: Place, draft?: FormState) => { setStart(draft ? { n: Date.now(), tab: to.tab, draft } : null); goTo(to); };

  // what the address says: when the page opens, and when the back or forward button is pressed
  useEffect(() => {
    const read = () => {
      // the skip link's `#main` isn't a place: the address goes back to where the page is
      if (window.location.hash === '#main') { window.history.replaceState(null, '', addressOf(at.current)); return; }
      const to = readPlace(window.location.hash);
      if (writePlace(to) === writePlace(at.current)) return;
      at.current = to;
      setPlace(to);
      setStart(null);
      setBanner(null);
    };
    read();
    window.addEventListener('popstate', read);
    window.addEventListener('hashchange', read);
    return () => { window.removeEventListener('popstate', read); window.removeEventListener('hashchange', read); };
  }, []);

  /** what was read is gone with the session; the place and what was typed stay */
  const clearData = useCallback(() => {
    setMe(null);
    setSum(null);
    setStaff([]);
    setOv(null);
    setServers([]);
    setCustomer(null);
    setResetUrl(null);
    setTeams([]);
    setTeam(null);
    setPayments({ rows: [], next: null });
    setActing(null);
    setAudit([]);
  }, []);
  /** another person at this computer, or nobody: nothing the last one typed or opened stays */
  const forgetWork = () => {
    clearDrafts();
    setStart(null);
    setTyped('');
    setQ('');
    goTo({ tab: 'overview' }, 'replace');
  };

  const fail = useCallback((e: unknown) => {
    // an ended session is said by the sign-in form
    if (!sessionEnded(e)) setBanner({ ok: false, text: adminErrorText(e, lang) });
  }, [lang]);

  const callAdmin = useCallback(async <T,>(s: AdminSession, path: string, body?: unknown, method?: string): Promise<T> => {
    try {
      return await apiFetch<T>(path, { token: s.token, panelToken: s.panelToken, body, method });
    } catch (e) {
      if (sessionEnded(e)) {
        saveAdminSession(null);
        setSession(null);
        clearData();
        setEmail(s.email);
        setEnded(true);
        setBanner(null);
      }
      throw e;
    }
  }, [clearData]);

  const callMoves = useCallback(async <T,>(path: string, body?: unknown, method?: string): Promise<T> => {
    if (!session) throw new Error('signed out');
    return callAdmin<T>(session, path, body, method);
  }, [session, callAdmin]);

  const loadAll = useCallback(async (s: AdminSession) => {
    setBusy(true);
    setVersion((v) => v + 1);
    try {
      const m = await callAdmin<PanelMe>(s, '/v1/admin/me').then((x) => (Array.isArray(x.can) ? x : oldMe(s)));
      setMe(m);
      const [o, srv, tm, pay, aud, ops, people] = await Promise.all([
        callAdmin<AdminOverview>(s, '/v1/admin/overview'),
        callAdmin<{ items: ServerItem[] }>(s, '/v1/admin/servers'),
        callAdmin<{ items: TeamRow[] }>(s, '/v1/admin/teams'),
        m.can.includes('money') ? callAdmin<{ rows: PaymentRow[]; next?: number | null }>(s, '/v1/admin/payments') : { rows: [], next: null },
        m.can.includes('audit') ? callAdmin<{ items: AuditRow[] }>(s, '/v1/admin/audit') : { items: [] },
        m.reads.length ? callAdmin<OpsSummary>(s, '/v1/admin/ops') : null,
        m.reads.length ? callAdmin<{ items: Desk['staff'] }>(s, '/v1/admin/staff') : { items: [] },
      ]);
      setSum(ops);
      setStaff(people.items.map((x) => ({ email: x.email, writes: x.writes ?? [] })));
      setOv(o);
      setServers(srv.items);
      setTeams(tm.items);
      setPayments({ rows: pay.rows, next: pay.next ?? null });
      setAudit(aud.items);
    } catch (e) {
      fail(e);
    } finally {
      setBusy(false);
      setBooting(false);
    }
  }, [callAdmin, fail]);

  useEffect(() => {
    const saved = loadAdminSession();
    if (saved) {
      who.current = saved.email;
      setSession(saved);
      void loadAll(saved);
    } else {
      setBooting(false);
    }
  }, [loadAll]);

  const may = (what: string): boolean => !!me?.can.includes(what);
  const seen = (x: Tab): boolean => (NEEDS[x] ? may(NEEDS[x]) : !!me?.reads.includes(x));
  // an address to a section this role doesn't have opens the first page
  const tab: Tab = me && !seen(place.tab) ? 'overview' : place.tab;
  useEffect(() => { if (tab !== place.tab) goTo({ tab }, 'replace'); }, [tab, place.tab, goTo]);

  // the customer or team the address names
  const id = place.id;
  useEffect(() => {
    if (!session || !id || (tab !== 'customers' && tab !== 'teams')) return;
    let left = false;
    const read = tab === 'customers'
      ? callAdmin<CustomerDetail>(session, customerPath(id)).then((d) => { if (!left) setCustomer(d); })
      : callAdmin<TeamDetail>(session, teamPath(id)).then((d) => { if (!left) setTeam(d); });
    read.catch((e: unknown) => {
      if (left) return;
      // nothing under that number: the list, and why
      if (e instanceof ApiClientError && e.status === 404) goTo({ tab }, 'replace');
      fail(e);
    });
    return () => { left = true; };
  }, [session, tab, id, version, callAdmin, goTo, fail]);

  /** one thing asked of the server: while it runs the buttons wait, and what goes wrong is said at the top */
  const run = async (fn: (s: AdminSession) => Promise<void>): Promise<boolean> => {
    if (!session) return false;
    setBusy(true);
    setBanner(null);
    try { await fn(session); return true; } catch (e) { fail(e); return false; } finally { setBusy(false); }
  };

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoginErr('');
    setEnrolFirst('');
    setBanner(null);
    setLoginBusy(true);
    try {
      const res = await apiFetch<{
        step?: 'totp'; token?: string; panelToken?: string;
        operator?: { email: string; role: AdminSession['role']; totpEnrolled: boolean };
      }>('/v1/admin/login', { body: { email: email.trim(), password, ...(totpStep ? { code: totpCode.trim() } : {}) } });
      if (res.step === 'totp') {
        setTotpStep(true);
        return;
      }
      if (res.token && res.panelToken && res.operator) {
        const s: AdminSession = { token: res.token, panelToken: res.panelToken, email: res.operator.email, role: res.operator.role, totpEnrolled: res.operator.totpEnrolled };
        if (who.current && who.current !== s.email) forgetWork();
        who.current = s.email;
        saveAdminSession(s);
        setBooting(true);
        setSession(s);
        setEnded(false);
        setPassword('');
        setTotpCode('');
        setTotpStep(false);
        await loadAll(s);
      }
    } catch (err) {
      setLoginErr(adminErrorText(err, lang, 'sign-in'));
      if (err instanceof ApiClientError && err.code === 'notEnrolled') setEnrolFirst(enrolCommand(email));
      setTotpCode('');
    } finally {
      setLoginBusy(false);
    }
  };

  const handleLogout = async () => {
    if (session) await callAdmin(session, '/v1/admin/logout', {}, 'POST').catch(() => undefined);
    saveAdminSession(null);
    setSession(null);
    clearData();
    forgetWork();
    who.current = '';
    setEmail('');
    setEnded(false);
  };

  const openCustomer = (customerId: string) => show({ tab: 'customers', id: customerId, show: at.current.show });
  const openTeam = (teamId: string) => show({ tab: 'teams', id: teamId });
  const openRecord = (kind: string, recordId: string) => show({ tab: kind as Tab, id: recordId });
  /** from the first page's list of what waits: the one customer or record it is about, or its section */
  const openPlace = (to: string, one?: string) => (one?.startsWith('acc_') ? openCustomer(one) : show(readPlace(`#${to}${one ? `/${one}` : ''}`)));
  const openPayment = (p: PaymentRow, settle: boolean) => { setActing(p); show({ tab: 'payments', id: p.id, settle }); };
  /** the counts beside the sections and the first page, after a record changed */
  const recount = () => { if (session) void callAdmin<OpsSummary>(session, '/v1/admin/ops').then(setSum, () => undefined); };

  const olderPayments = () => void run(async (s) => {
    const r = await callAdmin<{ rows: PaymentRow[]; next?: number | null }>(s, `/v1/admin/payments?before=${payments.next}`);
    setPayments((p) => ({ rows: [...p.rows, ...r.rows], next: r.next ?? null }));
  });
  const handleSignInLink = (customerId: string) => void run(async (s) => { setResetUrl({ id: customerId, url: (await callAdmin<{ url: string }>(s, `${customerPath(customerId)}/reset-link`, {})).url }); });
  const handleSuspend = (customerId: string, suspended: boolean, reason: string, confirm: string) => run(async (s) => {
    await callAdmin(s, `${customerPath(customerId)}/${suspended ? 'suspend' : 'unsuspend'}`, { reason, confirm });
    await loadAll(s);
    setBanner({ ok: true, text: c.saved });
  });

  const copyBox = (text: string) => (
    <div style={{ marginTop: 10 }}>
      <pre className="code-box" style={{ marginBlockEnd: 8 }}>{text}</pre>
      <CopyButton lang={lang} text={text} />
    </div>
  );

  const o = ov?.overview, w = OPS[lang];
  const own: Partial<Record<Tab, string>> = { models: c.tabModels, servers: c.tabServers, overview: c.tabOverview, customers: c.tabCustomers, teams: c.tabTeams, payments: c.tabPayments, audit: c.tabAudit, reports: w.reports, staff: w.staff };
  const tabName = (x: Tab): string => own[x] ?? kindTab(x, lang);
  // what is open is counted where somebody has to do something about it
  const count = (x: Tab): number => (['ticket', 'dispute', 'incident', 'privacy', 'authority', 'breach', 'lead'].includes(x) ? sum?.open[x] ?? 0 : 0);
  const groups = GROUPS.map(([g, tabs]) => [g, tabs.filter(seen)] as const).filter(([, tabs]) => tabs.length > 0);
  const desk: Desk = { lang, call: callMoves, kinds: me?.kinds ?? {}, writes: me?.writes ?? [], staff, openCustomer };
  const roleName = session ? w.roles[session.role] ?? session.role : '';
  const paying = tab === 'payments' && id ? payments.rows.find((p) => p.id === id) ?? (acting?.id === id ? acting : undefined) : undefined;
  const opening = start && start.tab === tab ? start : null;
  const waiting = <div className="panel-card center"><p className="field-hint" role="status">{c.loading}</p></div>;
  const field = (fieldId: string, label: string, value: string, set: (v: string) => void, more: React.InputHTMLAttributes<HTMLInputElement> = {}) => (
    <div className="field"><label htmlFor={fieldId}>{label}</label><input id={fieldId} dir="ltr" value={value} onChange={(e) => set(e.target.value)} {...more} /></div>
  );

  return (
    <>
      <Header lang={lang} path="/admin/" keepPlace />
      <main id="main" className="portal-shell admin-shell" data-look="auto">
        <div className="admin-banner">
          <div>
            <span className="admin-badge">{c.badge}</span>
            <h1>{c.title}</h1>
            <p>{session ? <><bdi>{session.email}</bdi> · {roleName}</> : c.subtitle}</p>
          </div>
          {session ? (
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              <button type="button" className="button button-light button-sm" disabled={busy} onClick={() => { setBanner(null); void loadAll(session); }}>{c.refresh}</button>
              <button type="button" className="button button-ghost button-sm" onClick={() => void handleLogout()}>{c.logout}</button>
            </div>
          ) : null}
        </div>

        <div aria-live="polite">{banner ? <div className={`alert ${banner.ok ? 'alert-ok' : 'alert-err'}`}><bdi>{banner.text}</bdi></div> : null}</div>

        {booting ? (
          <div className="panel-card center" style={{ padding: 48 }}><p>{c.checking}</p></div>
        ) : !session ? (
          <div className="auth-wrap">
            {resetMode ? (
              <OtpPasswordReset lang={lang} defaultEmail={email} onCancel={() => setResetMode(false)} onDone={(em) => { setEmail(em); setResetMode(false); setBanner({ ok: true, text: c.passwordSaved }); }} />
            ) : (
              <>
                <h2 style={{ fontSize: 24, marginBottom: 6 }}>{c.loginTitle}</h2>
                <p className="field-hint" style={{ marginBottom: 20 }}>{c.loginSub}</p>
                {ended ? <div className="alert alert-warn" role="status">{c.endedSignIn}</div> : null}
                {loginErr ? <div className="alert alert-err" role="alert">{loginErr}</div> : null}
                {enrolFirst ? <div style={{ marginBottom: 20 }}><p style={{ fontSize: 14.5 }}>{c.enrolLead}</p>{copyBox(enrolFirst)}</div> : null}
                <form onSubmit={(e) => void handleLogin(e)}>
                  {field('adm-email', c.email, email, setEmail, { type: 'email', required: true, autoComplete: 'username', maxLength: 254, disabled: totpStep })}
                  {field('adm-pw', c.password, password, setPassword, { type: 'password', required: true, autoComplete: 'current-password', disabled: totpStep })}
                  {totpStep ? field('adm-totp', c.totp, totpCode, setTotpCode, { inputMode: 'numeric', autoComplete: 'one-time-code', pattern: '[0-9]{6}', maxLength: 6, required: true, autoFocus: true }) : null}
                  <button type="submit" className="button button-lg" style={{ width: '100%', marginTop: 6 }} disabled={loginBusy}>{totpStep ? c.verifyBtn : c.loginBtn}</button>
                </form>
                <div style={{ marginTop: 14, textAlign: 'center' }}>
                  {totpStep
                    ? <button type="button" className="button button-outline button-sm" onClick={() => { setTotpStep(false); setTotpCode(''); setPassword(''); setLoginErr(''); }}>{c.otherEmail}</button>
                    : <button type="button" className="button button-outline button-sm" onClick={() => setResetMode(true)}>{c.forgot}</button>}
                </div>
              </>
            )}
          </div>
        ) : (
          <div className="admin-layout">
            <nav className="admin-side" aria-label={c.sections}>
              {groups.map(([g, tabs]) => (
                <div key={g}>
                  <p className="admin-group">{w.groups[g]}</p>
                  {tabs.map((x) => <button key={x} type="button" className="tab-btn" aria-current={tab === x ? 'page' : undefined} onClick={() => show({ tab: x })}>{tabName(x)}{count(x) ? <span className="count">{num(count(x))}</span> : null}</button>)}
                </div>
              ))}
            </nav>
            {/* on a narrow screen the same list is one choice, not a page of buttons */}
            <div className="field admin-pick"><select aria-label={c.sections} value={tab} onChange={(e) => show({ tab: e.target.value as Tab })}>{groups.map(([g, tabs]) => <optgroup key={g} label={w.groups[g]}>{tabs.map((x) => <option key={x} value={x}>{tabName(x)}{count(x) ? ` (${num(count(x))})` : ''}</option>)}</optgroup>)}</select></div>
            <div className="admin-main">
              {ov && o && tab === 'overview' ? (
                <div className="kpi-grid">
                  <div className="kpi"><span className="kpi-label">{c.kpiServers}</span><div className="kpi-val"><bdi dir="ltr">{num(ov.hostsReachable)} / {num(ov.hostsCount)}</bdi></div></div>
                  <div className="kpi"><span className="kpi-label">{c.kpiComputers}</span><div className="kpi-val">{num(o.computers)}</div><div className="kpi-sub">{fill(c.runningNow, { n: num(o.computersRunning) })}</div></div>
                  <div className="kpi"><span className="kpi-label">{c.kpiCustomers}</span><div className="kpi-val">{num(o.customers)}</div><div className="kpi-sub">{fill(c.payingNew, { paying: num(o.payingCustomers), new: num(o.newCustomers30) })}</div>{o.staffAccounts ? <div className="kpi-sub">{fill(c.staffNotCounted, { n: num(o.staffAccounts) })}</div> : null}</div>
                  {o.monthlyHalalas !== null ? <div className="kpi"><span className="kpi-label">{c.kpiMonthly}</span><div className="kpi-val">{fmtSar(o.monthlyHalalas, lang)}</div><div className="kpi-sub">{c.vatIn}</div></div> : null}
                </div>
              ) : null}
              {tab === 'overview' && sum ? <Today lang={lang} sum={sum} openRecord={openRecord} openPlace={openPlace} /> : null}

              {tab === 'servers' ? (
                <Servers
                  lang={lang} servers={servers} call={callMoves} canRun={may('servers')} canHost={may('hosts')}
                  onChanged={() => loadAll(session)} onRead={(x) => setServers((all) => all.map((y) => (y.name === x.name ? x : y)))}
                >
                  <MoveComputers lang={lang} call={callMoves} isOwner={may('servers')} />
                </Servers>
              ) : null}

              {tab === 'overview' && o ? (
                <div className="panel-card">
                  <div className="panel-card-head"><h2>{c.tabOverview}</h2></div>
                  <div className="spec-list">
                    {([
                      [c.kpiCustomers, num(o.customers)], [c.newIn30, num(o.newCustomers30)], [c.kpiPaying, num(o.payingCustomers)], [c.trials, num(o.trials)], [c.pastDue, num(o.pastDue)], [c.freePlans, num(o.freePlans ?? 0)],
                      [c.suspendedCount, num(o.suspended)], [c.tabTeams, num(o.teams)], ...(o.monthlyNetHalalas !== null && o.received30Halalas !== null ? [[c.netMonthly, fmtSar(o.monthlyNetHalalas, lang)], [c.kpiReceived, fmtSar(o.received30Halalas, lang), c.receivedNote]] : []),
                    ] as [string, string, string?][]).map(([k, v, note]) => <div key={k} className="spec-item"><small>{k}</small><strong>{v}</strong>{note ? <small>{note}</small> : null}</div>)}
                  </div>
                </div>
              ) : null}

              {tab === 'customers' ? (
                <>
                  {/* kept while one customer is read, so coming back finds the list as it was */}
                  <div hidden={!!id}>
                    <Customers
                      lang={lang} call={callMoves} q={q} typed={typed} show={place.show ?? 'all'} version={version}
                      onTyped={setTyped} onSearch={setQ} onShow={(s) => show({ tab: 'customers', show: s })} open={openCustomer}
                    />
                    {may('free') ? <div className="panel-card"><FreeComputer lang={lang} servers={servers} call={(path, body) => callAdmin(session, path, body)} onDone={() => loadAll(session)} /></div> : null}
                  </div>
                  {!id ? null : customer?.line.id !== id ? waiting : (
                    <CustomerPage key={`${id} ${customer.line.suspended}`} lang={lang} d={customer} busy={busy} onBack={() => show({ tab: 'customers', show: place.show })} openTeam={openTeam} onSuspend={(to, why, confirm) => handleSuspend(id, to, why, confirm)}>
                      {me?.reads.length && !customer.line.deleted ? (
                        <CustomerDesk
                          desk={desk} person={customer} canCompensate={may('compensate')} canEmail={may('email') && !customer.isOperator} canDelete={!!customer.canDelete}
                          openRecord={openRecord} newRecord={(kind, draft) => show({ tab: kind as Tab }, draft)} onChanged={() => setVersion((v) => v + 1)}
                        />
                      ) : null}
                      {may('free') && !customer.line.deleted ? (
                        <section className="part-box">
                          <FreeComputer
                            key={id} lang={lang} servers={servers}
                            person={{ id, email: customer.line.email, plan: customer.line.plan, computer: customer.computer }}
                            call={(path, body) => callAdmin(session, path, body)}
                            onDone={() => loadAll(session)}
                          />
                          <div style={{ marginTop: 18 }}>
                            <button type="button" className="button button-outline button-sm" disabled={busy} onClick={() => handleSignInLink(id)}>{c.signInLink}</button>
                            {resetUrl?.id === id ? copyBox(resetUrl.url) : null}
                          </div>
                        </section>
                      ) : null}
                    </CustomerPage>
                  )}
                </>
              ) : null}

              {tab === 'teams' && !id ? <div className="panel-card"><div className="panel-card-head"><h2>{c.tabTeams}</h2></div><TeamsTable lang={lang} rows={teams} open={openTeam} /></div> : null}
              {tab === 'teams' && id ? (team?.team.id !== id ? waiting : <TeamPage key={id} lang={lang} d={team} onBack={() => show({ tab: 'teams' })} openCustomer={openCustomer}>{may('teams') ? <TeamAdmin lang={lang} call={callMoves} d={team} onChanged={() => setVersion((v) => v + 1)} /> : null}</TeamPage>) : null}

              {tab === 'payments' && paying ? (
                place.settle
                  ? <SettlePayment key={paying.id} lang={lang} call={callMoves} p={paying} onBack={() => show({ tab: 'payments' })} onChanged={() => void loadAll(session)} />
                  : <RefundPage key={paying.id} lang={lang} call={callMoves} p={paying} onBack={() => show({ tab: 'payments' })} onChanged={() => void loadAll(session)} />
              ) : null}
              {tab === 'payments' && !paying ? (
                <>
                  <Suspects lang={lang} call={callMoves} openCustomer={openCustomer} />
                  <div className="panel-card">
                    <div className="panel-card-head"><div><h2>{c.tabPayments}</h2><p className="field-hint" style={{ marginTop: 4 }}>{c.refundNote}</p></div></div>
                    <PaymentsTable lang={lang} rows={payments.rows} open={openCustomer} refund={may('refund') ? (p) => openPayment(p, false) : undefined} settle={may('refund') ? (p) => openPayment(p, true) : undefined} />
                    {payments.next ? <button type="button" className="button button-outline button-sm" style={{ marginTop: 14 }} disabled={busy} onClick={olderPayments}>{c.older}</button> : null}
                  </div>
                </>
              ) : null}

              {tab === 'models' ? <FreeModels lang={lang} call={callMoves} isOwner={may('models')} onSaved={() => void loadAll(session)} /> : null}
              {tab === 'audit' ? <div className="panel-card"><div className="panel-card-head"><h2>{c.tabAudit}</h2></div><AuditTable lang={lang} rows={audit} open={openCustomer} /></div> : null}
              {tab === 'reports' ? <Reports lang={lang} call={callMoves} openCustomer={openCustomer} openTeam={openTeam} /> : null}
              {tab === 'staff' ? <Staff lang={lang} call={callMoves} /> : null}
              {me?.reads.includes(tab) ? (
                <RecordsSection
                  key={`${tab} ${opening?.n ?? 0}`} desk={desk} kind={tab} start={opening} at={id ?? null}
                  onAt={(recordId) => goTo({ tab, ...(recordId ? { id: recordId } : {}) })} onChanged={recount}
                >
                  {tab === 'invoice' ? <MissingInvoices lang={lang} call={callMoves} canWrite={me.writes.includes('invoice')} write={(draft) => show({ tab: 'invoice' }, draft)} openCustomer={openCustomer} /> : null}
                </RecordsSection>
              ) : null}
              <p className="field-hint">{c.privacy}</p>
            </div>
          </div>
        )}
      </main>
      <Footer lang={lang} />
    </>
  );
}
