'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Footer, Header } from '../Chrome';
import {
  AuditTable, CustomerPage, CustomersTable, PaymentsTable, TeamPage, TeamsTable,
  type AuditRow, type CustomerDetail, type CustomerRow, type PaymentRow, type TeamDetail, type TeamRow,
} from '../AdminRecords';
import { FreeComputer } from '../FreeComputer';
import { FreeModels } from '../FreeModels';
import { MoveComputers } from '../MoveComputers';
import { OtpPasswordReset } from '../OtpPasswordReset';
import { CustomerDesk, RefundPage, Suspects, TeamAdmin } from '../ops/Acts';
import { MissingInvoices, Reports, Staff, Today, type OpsSummary } from '../ops/Desk';
import { RecordsSection, type Desk } from '../ops/Records';
import { ADMIN, adminErrorText, enrolCommand, fill } from '@/lib/adminWords';
import {
  apiFetch, ApiClientError, fmtDateTime, fmtSar, loadAdminSession, saveAdminSession, type AdminSession,
} from '@/lib/api';
import type { FormState, PanelMe } from '@/lib/ops';
import { kindTab, OPS } from '@/lib/opsWords';
import { num, type Lang } from '@/lib/strings';

interface AdminOverview {
  overview: {
    customers: number; newCustomers30: number; suspended: number; payingCustomers: number;
    freePlans?: number; trials: number; pastDue: number; teams: number;
    /** null: this role doesn't see the money */
    monthlyHalalas: number | null; monthlyNetHalalas: number | null; received30Halalas: number | null;
    computers: number; computersRunning: number;
  };
  hostsCount: number;
  hostsReachable: number;
}

interface ServerItem {
  name: string; url: string; state: 'active' | 'draining' | 'removed';
  region: string; provider: string; computerDomain: string;
  reachable: boolean; computers: number | null; running: number | null; maxComputers: number | null;
  memAvailableMb: number | null; image: string | null; imagePresent: boolean | null; placed: number;
  maxCpus?: number | null; maxMemoryMb?: number | null; maxDiskGb?: number | null; diskFreeMb?: number | null;
  /** its computers' copies off the server, where a store for them is set up */
  offsite?: { of: number; good: number; oldest: number | null };
  createdAt?: number; createdBy?: string;
}

/** the sections, in the groups they are listed in: a kind of record (lib/opsWords.ts) or a part of its own, and what a role needs to see it */
const GROUPS = [
  ['main', ['overview', 'customers', 'teams']],
  ['support', ['ticket', 'profile', 'reply', 'article']],
  ['sales', ['lead', 'contract', 'code']],
  ['finance', ['payments', 'invoice', 'dispute', 'cost', 'reports']],
  ['tech', ['servers', 'incident', 'models']],
  ['legal', ['privacy', 'authority', 'breach', 'policy']],
  ['team', ['notice', 'staff', 'audit']],
] as const;
type Tab = (typeof GROUPS)[number][1][number];
const NEEDS: Partial<Record<Tab, string>> = { overview: 'view', customers: 'view', teams: 'view', servers: 'view', models: 'view', payments: 'money', reports: 'money', staff: 'staff', audit: 'audit' };
/** what a server from before there were roles let its two do */
const oldMe = (s: AdminSession): PanelMe => ({ email: s.email, role: s.role, can: ['view', 'money', 'audit', ...(s.role === 'owner' ? ['suspend', 'servers', 'free', 'models', 'delete'] : [])], reads: [], writes: [], kinds: {} });
const customerPath = (id: string): string => `/v1/admin/customers/${encodeURIComponent(id)}`;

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

  // the sections and what is in them
  const [tab, setTab] = useState<Tab>('overview');
  const [me, setMe] = useState<PanelMe | null>(null);
  const [sum, setSum] = useState<OpsSummary | null>(null);
  const [staff, setStaff] = useState<string[]>([]);
  /** what a section opens on: a record, or a new one with something in it already. `n` makes each opening a new one */
  const [start, setStart] = useState<{ n: number; id?: string; draft?: FormState } | null>(null);
  const [refunding, setRefunding] = useState<PaymentRow | null>(null);
  const [ov, setOv] = useState<AdminOverview | null>(null);
  const [servers, setServers] = useState<ServerItem[]>([]);
  const [customers, setCustomers] = useState<{ rows: CustomerRow[]; more: boolean }>({ rows: [], more: false });
  const [searchQ, setSearchQ] = useState('');
  /** what the list shown was searched for: read again with it */
  const shownQ = useRef('');
  const [customer, setCustomer] = useState<CustomerDetail | null>(null);
  const [resetUrl, setResetUrl] = useState<string | null>(null);
  const [teams, setTeams] = useState<TeamRow[]>([]);
  const [team, setTeam] = useState<TeamDetail | null>(null);
  const [payments, setPayments] = useState<{ rows: PaymentRow[]; next: number | null }>({ rows: [], next: null });
  const [audit, setAudit] = useState<AuditRow[]>([]);

  // adding a server
  const [addMode, setAddMode] = useState<'direct' | 'enrol'>('direct');
  const [srvName, setSrvName] = useState('host2');
  const [srvUrl, setSrvUrl] = useState('https://host2.labib.bot');
  const [srvToken, setSrvToken] = useState('');
  const [srvDomain, setSrvDomain] = useState('host2.c.labib.bot');
  const [srvRegion, setSrvRegion] = useState('riyadh-1');
  const [srvProvider, setSrvProvider] = useState('hostinger');
  const [skipProbe, setSkipProbe] = useState(false);
  const [enrolCmd, setEnrolCmd] = useState<{ command: string; expiresAt: number; hostName: string } | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const [busy, setBusy] = useState(false);
  const [banner, setBanner] = useState<{ ok: boolean; text: string } | null>(null);

  const callAdmin = useCallback(async <T,>(s: AdminSession, path: string, body?: unknown, method?: string): Promise<T> => {
    try {
      return await apiFetch<T>(path, { token: s.token, panelToken: s.panelToken, body, method });
    } catch (e) {
      if (e instanceof ApiClientError && e.status === 401) {
        saveAdminSession(null);
        setSession(null);
        setCustomer(null);
        setTeam(null);
      }
      throw e;
    }
  }, []);

  const callMoves = useCallback(async <T,>(path: string, body?: unknown, method?: string): Promise<T> => {
    if (!session) throw new Error('signed out');
    return callAdmin<T>(session, path, body, method);
  }, [session, callAdmin]);

  const loadAll = useCallback(async (s: AdminSession) => {
    setBusy(true);
    try {
      const m = await callAdmin<PanelMe>(s, '/v1/admin/me').then((x) => (Array.isArray(x.can) ? x : oldMe(s)));
      setMe(m);
      const [o, srv, cust, tm, pay, aud, ops, people] = await Promise.all([
        callAdmin<AdminOverview>(s, '/v1/admin/overview'),
        callAdmin<{ items: ServerItem[] }>(s, '/v1/admin/servers'),
        callAdmin<{ rows: CustomerRow[]; more?: boolean }>(s, `/v1/admin/customers${shownQ.current ? `?q=${encodeURIComponent(shownQ.current)}` : ''}`),
        callAdmin<{ items: TeamRow[] }>(s, '/v1/admin/teams'),
        m.can.includes('money') ? callAdmin<{ rows: PaymentRow[]; next?: number | null }>(s, '/v1/admin/payments') : { rows: [], next: null },
        m.can.includes('audit') ? callAdmin<{ items: AuditRow[] }>(s, '/v1/admin/audit') : { items: [] },
        m.reads.length ? callAdmin<OpsSummary>(s, '/v1/admin/ops') : null,
        m.reads.length ? callAdmin<{ items: { email: string }[] }>(s, '/v1/admin/staff') : { items: [] },
      ]);
      setSum(ops);
      setStaff(people.items.map((x) => x.email));
      setOv(o);
      setServers(srv.items);
      setCustomers({ rows: cust.rows, more: !!cust.more });
      setTeams(tm.items);
      setPayments({ rows: pay.rows, next: pay.next ?? null });
      setAudit(aud.items);
    } catch (e) {
      setBanner({ ok: false, text: adminErrorText(e, lang) });
    } finally {
      setBusy(false);
      setBooting(false);
    }
  }, [callAdmin, lang]);

  useEffect(() => {
    const saved = loadAdminSession();
    if (saved) {
      setSession(saved);
      void loadAll(saved);
    } else {
      setBooting(false);
    }
  }, [loadAll]);

  /** one thing asked of the server: while it runs the buttons wait, and what goes wrong is said at the top */
  const run = async (fn: (s: AdminSession) => Promise<void>): Promise<void> => {
    if (!session) return;
    setBusy(true);
    setBanner(null);
    try { await fn(session); } catch (e) { setBanner({ ok: false, text: adminErrorText(e, lang) }); } finally { setBusy(false); }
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
        saveAdminSession(s);
        setSession(s);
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
    setMe(null);
    setSum(null);
    setStaff([]);
    setStart(null);
    setRefunding(null);
    setTab('overview');
    setOv(null);
    setServers([]);
    setCustomers({ rows: [], more: false });
    setCustomer(null);
    setTeams([]);
    setTeam(null);
    setPayments({ rows: [], next: null });
    setAudit([]);
    setBanner(null);
  };

  const goTo = (to: Tab, open?: { id?: string; draft?: FormState }) => { setTab(to); setCustomer(null); setTeam(null); setBanner(null); setRefunding(null); setStart(open ? { n: Date.now(), ...open } : null); };
  const openRecord = (kind: string, id: string) => goTo(kind as Tab, { id });
  /** the counts beside the sections and the first page, after a record changed */
  const recount = () => { if (session) void callAdmin<OpsSummary>(session, '/v1/admin/ops').then(setSum, () => undefined); };
  const readCustomer = async (s: AdminSession, id: string) => { setCustomer(await callAdmin<CustomerDetail>(s, customerPath(id))); };
  const openCustomer = (id: string) => void run(async (s) => { await readCustomer(s, id); setResetUrl(null); setTeam(null); setTab('customers'); });
  const openTeam = (id: string) => void run(async (s) => { setTeam(await callAdmin<TeamDetail>(s, `/v1/admin/teams/${encodeURIComponent(id)}`)); setCustomer(null); setTab('teams'); });

  const handleSearch = (e: React.FormEvent) => {
    e.preventDefault();
    void run(async (s) => {
      const q = searchQ.trim();
      const r = await callAdmin<{ rows: CustomerRow[]; more?: boolean }>(s, `/v1/admin/customers?q=${encodeURIComponent(q)}`);
      shownQ.current = q;
      setCustomers({ rows: r.rows, more: !!r.more });
    });
  };
  const olderPayments = () => void run(async (s) => {
    const r = await callAdmin<{ rows: PaymentRow[]; next?: number | null }>(s, `/v1/admin/payments?before=${payments.next}`);
    setPayments((p) => ({ rows: [...p.rows, ...r.rows], next: r.next ?? null }));
  });
  const handleSignInLink = (id: string) => void run(async (s) => { setResetUrl((await callAdmin<{ url: string }>(s, `${customerPath(id)}/reset-link`, {})).url); });
  const handleSuspend = (id: string, suspended: boolean, reason: string, confirm: string) => void run(async (s) => {
    await callAdmin(s, `${customerPath(id)}/${suspended ? 'suspend' : 'unsuspend'}`, { reason, confirm });
    await readCustomer(s, id);
    await loadAll(s);
    setBanner({ ok: true, text: c.saved });
  });

  const handleHostNameChange = (val: string) => {
    const clean = val.toLowerCase().replace(/[^a-z0-9-]/g, '').slice(0, 30);
    setSrvName(clean);
    if (clean) {
      setSrvUrl(`https://${clean}.labib.bot`);
      setSrvDomain(`${clean}.c.labib.bot`);
    }
  };
  const handleAddServer = (e: React.FormEvent) => {
    e.preventDefault();
    void run(async (s) => {
      if (addMode === 'direct') {
        const r = await callAdmin<{ host: ServerItem; probeError?: string }>(s, '/v1/admin/servers', {
          name: srvName, url: srvUrl, token: srvToken, region: srvRegion, provider: srvProvider, computerDomain: srvDomain, skipProbe,
        });
        setSrvToken('');
        await loadAll(s);
        setBanner({ ok: true, text: `${fill(c.added, { name: r.host.name })}${r.probeError ? ` ${fill(c.addedNote, { why: r.probeError })}` : ''}` });
      } else {
        const r = await callAdmin<{ command: string; expiresAt: number; hostName: string }>(s, '/v1/admin/servers/enrol-token', {
          name: srvName, region: srvRegion, provider: srvProvider, computerDomain: srvDomain,
        });
        setEnrolCmd(r);
        setBanner({ ok: true, text: fill(c.enrolReady, { name: r.hostName }) });
      }
    });
  };
  const handleServerState = (name: string, state: 'active' | 'draining' | 'removed') => void run(async (s) => {
    await callAdmin(s, `/v1/admin/servers/${encodeURIComponent(name)}/state`, { state });
    await loadAll(s);
    setBanner({ ok: true, text: fill(c.serverIs[state], { name }) });
  });
  const handleTestServer = (name: string) => void run(async (s) => {
    const updated = await callAdmin<ServerItem>(s, `/v1/admin/servers/${encodeURIComponent(name)}/test`, {});
    setServers((prev) => prev.map((x) => (x.name === name ? updated : x)));
    setBanner({ ok: updated.reachable, text: fill(updated.reachable ? c.testOk : c.testBad, { name }) });
  });

  const copyText = async (key: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      setTimeout(() => setCopiedKey(null), 2000);
    } catch { /* it is on the page to copy by hand */ }
  };
  const copyBox = (key: string, text: string) => (
    <div style={{ marginTop: 10 }}>
      <pre className="code-box">{text}</pre>
      <button type="button" className="button button-outline button-sm" style={{ marginTop: 8 }} onClick={() => void copyText(key, text)}>{copiedKey === key ? c.copied : c.copy}</button>
    </div>
  );

  const may = (what: string): boolean => !!me?.can.includes(what);
  const o = ov?.overview, w = OPS[lang];
  const own: Partial<Record<Tab, string>> = { models: c.tabModels, servers: c.tabServers, overview: c.tabOverview, customers: c.tabCustomers, teams: c.tabTeams, payments: c.tabPayments, audit: c.tabAudit, reports: w.reports, staff: w.staff };
  const tabName = (x: Tab): string => own[x] ?? kindTab(x, lang);
  const seen = (x: Tab): boolean => (NEEDS[x] ? may(NEEDS[x]) : !!me?.reads.includes(x));
  // what is open is counted where somebody has to do something about it
  const count = (x: Tab): number => (['ticket', 'dispute', 'incident', 'privacy', 'authority', 'breach', 'lead'].includes(x) ? sum?.open[x] ?? 0 : 0);
  const groups = GROUPS.map(([g, tabs]) => [g, tabs.filter(seen)] as const).filter(([, tabs]) => tabs.length > 0);
  const desk: Desk = { lang, call: callMoves, kinds: me?.kinds ?? {}, writes: me?.writes ?? [], staff, openCustomer };
  const roleName = session ? w.roles[session.role] ?? session.role : '';
  const field = (id: string, label: string, value: string, set: (v: string) => void, more: React.InputHTMLAttributes<HTMLInputElement> = {}) => (
    <div className="field"><label htmlFor={id}>{label}</label><input id={id} dir="ltr" value={value} onChange={(e) => set(e.target.value)} {...more} /></div>
  );

  return (
    <>
      <Header lang={lang} path="/admin/" />
      <main id="main" className="portal-shell" data-look="auto">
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
                {loginErr ? <div className="alert alert-err" role="alert">{loginErr}</div> : null}
                {enrolFirst ? <div style={{ marginBottom: 20 }}><p style={{ fontSize: 14.5 }}>{c.enrolLead}</p>{copyBox('first', enrolFirst)}</div> : null}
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
                  {tabs.map((x) => <button key={x} type="button" className="tab-btn" aria-current={tab === x ? 'page' : undefined} onClick={() => goTo(x)}>{tabName(x)}{count(x) ? <span className="count">{num(count(x))}</span> : null}</button>)}
                </div>
              ))}
            </nav>
            {/* on a narrow screen the same list is one choice, not a page of buttons */}
            <div className="field admin-pick"><select aria-label={c.sections} value={tab} onChange={(e) => goTo(e.target.value as Tab)}>{groups.map(([g, tabs]) => <optgroup key={g} label={w.groups[g]}>{tabs.map((x) => <option key={x} value={x}>{tabName(x)}{count(x) ? ` (${num(count(x))})` : ''}</option>)}</optgroup>)}</select></div>
            <div className="admin-main">
              {ov && o && tab === 'overview' ? (
                <div className="kpi-grid">
                  <div className="kpi"><span className="kpi-label">{c.kpiServers}</span><div className="kpi-val"><bdi dir="ltr">{num(ov.hostsReachable)} / {num(ov.hostsCount)}</bdi></div></div>
                  <div className="kpi"><span className="kpi-label">{c.kpiComputers}</span><div className="kpi-val">{num(o.computers)}</div><div className="kpi-sub">{fill(c.runningNow, { n: num(o.computersRunning) })}</div></div>
                  <div className="kpi"><span className="kpi-label">{c.kpiCustomers}</span><div className="kpi-val">{num(o.customers)}</div><div className="kpi-sub">{fill(c.payingNew, { paying: num(o.payingCustomers), new: num(o.newCustomers30) })}</div></div>
                  {o.monthlyHalalas !== null ? <div className="kpi"><span className="kpi-label">{c.kpiMonthly}</span><div className="kpi-val">{fmtSar(o.monthlyHalalas, lang)}</div><div className="kpi-sub">{c.vatIn}</div></div> : null}
                </div>
              ) : null}
              {tab === 'overview' && sum ? <Today lang={lang} sum={sum} openRecord={openRecord} /> : null}

              {tab === 'servers' ? (
                <div>
                  {servers.length === 0 ? <p className="panel-card field-hint">{c.noServers}</p> : null}
                  <div className="server-grid" style={{ marginBottom: 20 }}>
                    {servers.map((s) => (
                      <div key={s.name} className="server-card">
                        <div className="server-card-top">
                          <div style={{ minWidth: 0 }}>
                            <h3 className="mono" style={{ fontSize: 19 }}>{s.name}</h3>
                            <div className="field-hint mono" style={{ overflowWrap: 'anywhere' }}>{s.url}</div>
                          </div>
                          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', justifyContent: 'flex-end' }}>
                            <span className={s.reachable ? 'pill pill-ok' : 'pill pill-danger'}>{s.reachable ? c.reachable : c.unreachable}</span>
                            <span className={s.state === 'active' ? 'pill pill-ok' : 'pill pill-warn'}>{s.state === 'active' ? c.active : c.draining}</span>
                          </div>
                        </div>
                        <div className="spec-list" style={{ marginBlock: 4 }}>
                          <div className="spec-item"><small>{c.capacity}</small><strong><bdi dir="ltr">{s.computers ?? '?'} / {s.maxComputers ?? '?'}</bdi></strong></div>
                          <div className="spec-item"><small>{c.freeMemory}</small><strong dir="ltr">{s.memAvailableMb !== null ? `${(s.memAvailableMb / 1024).toFixed(1)} GB` : '—'}</strong></div>
                          <div className="spec-item"><small>{c.freeDisk}</small><strong dir="ltr">{s.diskFreeMb != null ? `${Math.floor(s.diskFreeMb / 1024)} GB` : '—'}</strong></div>
                          <div className="spec-item"><small>{c.placed}</small><strong>{num(s.placed)}</strong>{s.running !== null ? <small>{fill(c.running, { n: num(s.running) })}</small> : null}</div>
                          {s.offsite ? <div className="spec-item"><small>{c.offsite}</small><strong><bdi dir="ltr">{s.offsite.good} / {s.offsite.of}</bdi></strong>{s.offsite.oldest !== null ? <small>{fill(c.offsiteOldest, { date: fmtDateTime(s.offsite.oldest, lang) })}</small> : null}</div> : null}
                          <div className="spec-item"><small>{c.region}</small><strong><bdi>{s.region} · {s.provider}</bdi></strong></div>
                        </div>
                        <div className="field-hint">
                          {c.domain}: <bdi className="mono">*.{s.computerDomain}</bdi> · {c.image}: <bdi className="mono">{s.image ?? '—'}</bdi>
                          {s.imagePresent === false ? <> <span className="pill pill-danger">{c.imageMissing}</span></> : null}
                        </div>
                        <div className="server-actions">
                          <button type="button" className="button button-outline button-sm" disabled={busy} onClick={() => handleTestServer(s.name)}>{c.testBtn}</button>
                          {may('servers') ? (
                            <>
                              <button type="button" className="button button-outline button-sm" disabled={busy} onClick={() => handleServerState(s.name, s.state === 'active' ? 'draining' : 'active')}>{s.state === 'active' ? c.drainBtn : c.activateBtn}</button>
                              {s.placed === 0 ? <button type="button" className="button button-danger button-sm" disabled={busy} onClick={() => handleServerState(s.name, 'removed')}>{c.removeBtn}</button> : null}
                            </>
                          ) : null}
                        </div>
                      </div>
                    ))}
                  </div>

                  <MoveComputers lang={lang} call={callMoves} isOwner={may('servers')} />

                  {may('servers') ? (
                    <div className="panel-card">
                      <div className="panel-card-head"><div><h2>{c.addServerTitle}</h2><p className="field-hint" style={{ marginTop: 4 }}>{c.addServerSub}</p></div></div>
                      <div className="auth-tabs" role="group" aria-label={c.addServerTitle} style={{ maxWidth: 540 }}>
                        {(['direct', 'enrol'] as const).map((k) => <button key={k} type="button" className="auth-tab" aria-selected={addMode === k} aria-pressed={addMode === k} onClick={() => setAddMode(k)}>{k === 'direct' ? c.modeDirect : c.modeEnrol}</button>)}
                      </div>
                      <form onSubmit={handleAddServer}>
                        <div className="panel-grid-2">
                          {field('srv-name', c.hostName, srvName, handleHostNameChange, { required: true, placeholder: 'host2' })}
                          {field('srv-dom', c.computerDomain, srvDomain, setSrvDomain, { required: true, placeholder: 'host2.c.labib.bot' })}
                          {field('srv-region', c.region, srvRegion, setSrvRegion, { placeholder: 'riyadh-1' })}
                          {field('srv-prov', c.provider, srvProvider, setSrvProvider, { placeholder: 'hostinger' })}
                          {addMode === 'direct' ? field('srv-url', c.hostUrl, srvUrl, setSrvUrl, { type: 'url', required: true, placeholder: 'https://host2.labib.bot' }) : null}
                          {addMode === 'direct' ? field('srv-tok', c.hostToken, srvToken, setSrvToken, { type: 'password', autoComplete: 'off', required: true, minLength: 32 }) : null}
                        </div>
                        {addMode === 'direct' ? <label className="check"><input type="checkbox" checked={skipProbe} onChange={(e) => setSkipProbe(e.target.checked)} />{c.skipProbe}</label> : null}
                        <div className="alert alert-warn" style={{ marginBottom: 16 }}>
                          <strong>{c.dnsTitle}</strong>
                          <div className="mono" dir="ltr" style={{ marginTop: 6, overflowWrap: 'anywhere' }}>A &nbsp;{srvName || 'host2'}.labib.bot &nbsp;→ &lt;VPS_IP&gt;<br />A &nbsp;*.{srvDomain || 'host2.c.labib.bot'} &nbsp;→ &lt;VPS_IP&gt;</div>
                        </div>
                        <button type="submit" className="button" style={{ whiteSpace: 'normal' }} disabled={busy}>{addMode === 'direct' ? c.addBtn : c.enrolBtn}</button>
                      </form>
                      {enrolCmd ? (
                        <div style={{ marginTop: 20 }}>
                          <strong>{fill(c.enrolFor, { name: enrolCmd.hostName })}</strong>
                          {copyBox('enrol', enrolCmd.command)}
                          <p className="field-hint" style={{ marginTop: 6 }}>{fill(c.enrolUntil, { date: fmtDateTime(enrolCmd.expiresAt, lang) })}</p>
                        </div>
                      ) : null}
                    </div>
                  ) : null}
                </div>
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

              {tab === 'customers' && !customer ? (
                <div>
                  <div className="panel-card">
                    <form onSubmit={handleSearch} role="search" className="search">
                      <div className="field"><input aria-label={c.search} dir="auto" placeholder={c.search} value={searchQ} onChange={(e) => setSearchQ(e.target.value)} /></div>
                      <button type="submit" className="button" disabled={busy}>{c.searchBtn}</button>
                    </form>
                    <CustomersTable lang={lang} rows={customers.rows} more={customers.more} searched={!!shownQ.current} open={openCustomer} />
                  </div>
                  {may('free') ? <div className="panel-card"><FreeComputer lang={lang} servers={servers} call={(path, body) => callAdmin(session, path, body)} onDone={() => loadAll(session)} /></div> : null}
                </div>
              ) : null}
              {tab === 'customers' && customer ? (
                <CustomerPage key={`${customer.line.id} ${customer.line.suspended}`} lang={lang} d={customer} busy={busy} onBack={() => goTo('customers')} openTeam={openTeam} onSuspend={(to, why, typed) => handleSuspend(customer.line.id, to, why, typed)}>
                  {me?.reads.length && !customer.line.deleted ? (
                    <CustomerDesk
                      desk={desk} person={{ id: customer.line.id, email: customer.line.email, pays: !!customer.line.plan && !customer.line.plan.free }} canCompensate={may('compensate')} canEmail={may('email') && !customer.isOperator}
                      openRecord={openRecord} newRecord={(kind, draft) => goTo(kind as Tab, { draft })} onChanged={() => void readCustomer(session, customer.line.id).catch(() => undefined)}
                    />
                  ) : null}
                  {may('free') && !customer.line.deleted ? (
                    <section className="part-box">
                      <FreeComputer
                        key={customer.line.id} lang={lang} servers={servers}
                        person={{ id: customer.line.id, email: customer.line.email, plan: customer.line.plan, computer: customer.computer }}
                        call={(path, body) => callAdmin(session, path, body)}
                        onDone={async (id) => { await readCustomer(session, id); await loadAll(session); }}
                      />
                      <div style={{ marginTop: 18 }}>
                        <button type="button" className="button button-outline button-sm" disabled={busy} onClick={() => handleSignInLink(customer.line.id)}>{c.signInLink}</button>
                        {resetUrl ? copyBox('link', resetUrl) : null}
                      </div>
                    </section>
                  ) : null}
                </CustomerPage>
              ) : null}

              {tab === 'teams' && !team ? <div className="panel-card"><div className="panel-card-head"><h2>{c.tabTeams}</h2></div><TeamsTable lang={lang} rows={teams} open={openTeam} /></div> : null}
              {tab === 'teams' && team ? <TeamPage key={team.team.id} lang={lang} d={team} onBack={() => goTo('teams')} openCustomer={openCustomer}>{may('teams') ? <TeamAdmin lang={lang} call={callMoves} d={team} onChanged={() => openTeam(team.team.id)} /> : null}</TeamPage> : null}

              {tab === 'payments' && !refunding ? <Suspects lang={lang} call={callMoves} openCustomer={openCustomer} /> : null}
              {tab === 'payments' && refunding ? <RefundPage key={refunding.id} lang={lang} call={callMoves} p={refunding} onBack={() => setRefunding(null)} onChanged={() => void loadAll(session)} /> : null}
              {tab === 'payments' && !refunding ? (
                <div className="panel-card">
                  <div className="panel-card-head"><div><h2>{c.tabPayments}</h2><p className="field-hint" style={{ marginTop: 4 }}>{c.refundNote}</p></div></div>
                  <PaymentsTable lang={lang} rows={payments.rows} open={openCustomer} refund={may('refund') ? setRefunding : undefined} />
                  {payments.next ? <button type="button" className="button button-outline button-sm" style={{ marginTop: 14 }} disabled={busy} onClick={olderPayments}>{c.older}</button> : null}
                </div>
              ) : null}

              {tab === 'models' ? <FreeModels lang={lang} call={callMoves} isOwner={may('models')} onSaved={() => void loadAll(session)} /> : null}
              {tab === 'audit' ? <div className="panel-card"><div className="panel-card-head"><h2>{c.tabAudit}</h2></div><AuditTable lang={lang} rows={audit} open={openCustomer} /></div> : null}
              {tab === 'reports' ? <Reports lang={lang} call={callMoves} openCustomer={openCustomer} openTeam={openTeam} /> : null}
              {tab === 'staff' ? <Staff lang={lang} call={callMoves} /> : null}
              {me?.reads.includes(tab) ? (
                <RecordsSection key={`${tab} ${start?.n ?? 0}`} desk={desk} kind={tab} start={start} onChanged={recount}>
                  {tab === 'invoice' ? <MissingInvoices lang={lang} call={callMoves} canWrite={me.writes.includes('invoice')} write={(draft) => goTo('invoice', { draft })} openCustomer={openCustomer} /> : null}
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
