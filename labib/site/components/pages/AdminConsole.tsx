'use client';
import { useCallback, useEffect, useState } from 'react';
import { Footer, Header } from '../Chrome';
import { FreeComputer } from '../FreeComputer';
import { MoveComputers } from '../MoveComputers';
import { OtpPasswordReset } from '../OtpPasswordReset';
import {
  apiFetch, ApiClientError, fmtDateTime, fmtSar, loadAdminSession, saveAdminSession, type AdminSession,
} from '@/lib/api';
import { num, type Lang } from '@/lib/strings';

interface AdminOverview {
  overview: {
    customers: number; newCustomers30: number; suspended: number; payingCustomers: number;
    freePlans?: number; trials: number; pastDue: number; teams: number;
    monthlyHalalas: number; monthlyNetHalalas: number; received30Halalas: number;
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
  maxCpus?: number | null; maxMemoryMb?: number | null; maxDiskGb?: number | null;
  createdAt?: number; createdBy?: string;
}

interface CustomerRow {
  id: string; email: string; name: string | null; createdAt: number; suspended: boolean; deleted: boolean;
  /** absent from a server from before it: no mark */
  emailVerified?: boolean;
  status: string; plan: { plan: string; interval: string; status: string; monthlyHalalas: number; free?: { until: number | null } } | null;
}

interface CustomerDetail {
  line: CustomerRow; phone: string | null; locale: string | null; timeZone: string | null;
  devices: number; emailVerified: boolean; isOperator: boolean; canSuspend: boolean;
  computer: { id: string; state: string; cpu: number; memoryGb: number; diskGb: number; region: string; host: string | null; lastActiveAt: number } | null;
  teams: { id: string; name: string; role: string }[];
  payments: PaymentRow[];
}

interface TeamRow { id: string; name: string; createdAt: number; members: number; archived: boolean; plan: { plan: string; seats: number | null; monthlyHalalas: number } | null }
interface PaymentRow { id: string; at: number; email: string | null; purpose: string; amount: number; status: string; refundedHalalas: number; plan: string | null }
interface AuditRow { id: string; at: number; operator: string; action: string; targetKind: string | null; targetId: string | null; ip: string | null }

const COPY = {
  ar: {
    badge: 'للمشغّلين التقنيين المصرّح لهم فقط',
    title: 'البوابة التقنية وإدارة البنية التحتية',
    subtitle: 'إدارة خوادم VPS السحابية المرتبطة بنواة لبيب على CranL، والعملاء، والمدفوعات، وسجل التدقيق الأمني.',
    loginTitle: 'تسجيل الدخول التقني',
    loginSub: 'متاح فقط للحسابات المسجّلة في PANEL_OPERATORS على الخادم.',
    email: 'بريد المشغّل',
    password: 'كلمة المرور',
    totp: 'رمز المصادقة الثنائية (6 أرقام)',
    loginBtn: 'دخول إلى البوابة التقنية',
    verifyBtn: 'تأكيد الرمز والدخول',
    logout: 'خروج آمن',
    refresh: 'تحديث البيانات',
    tabOverview: 'النظرة العامة',
    tabServers: 'الخوادم السحابية (VPS)',
    tabCustomers: 'العملاء',
    tabTeams: 'الفِرق',
    tabPayments: 'المدفوعات',
    tabAudit: 'سجل التدقيق',
    kpiCustomers: 'إجمالي العملاء',
    kpiPaying: 'المشتركون الدافعون',
    kpiMrr: 'الدخل الشهري (شامل الضريبة)',
    kpiServers: 'الخوادم السحابية المتصلة',
    kpiComputers: 'أجهزة الكمبيوتر السحابية',
    kpiReceived: 'المحصّل آخر 30 يوما',
    addServerTitle: 'إضافة خادم VPS جديد مباشرة إلى لبيب (CranL)',
    addServerSub: 'يُحفظ الخادم فورا في قاعدة بيانات لبيب على CranL مشفّرا بـ SERVER_SECRET ويبدأ استقبال الأجهزة السحابية دون إعادة تشغيل.',
    modeDirect: 'ربط مباشر (خادم جاهز بـ hostd)',
    modeEnrol: 'تثبيت وربط بأمر واحد (VPS جديد)',
    hostName: 'اسم الخادم',
    hostUrl: 'عنوان hostd (HTTPS)',
    hostToken: 'رمز HOSTD_TOKEN (32 حرفا فأكثر)',
    computerDomain: 'نطاق أجهزة الخادم',
    region: 'المنطقة',
    provider: 'مزوّد الاستضافة',
    skipProbe: 'الحفظ دون فحص الاتصال المباشر الآن (لا يُنصح به إلا قبل تجهيز SSL)',
    addBtn: 'اختبار الاتصال وإضافة الخادم',
    enrolBtn: 'توليد أمر التثبيت التلقائي (صالح 15 دقيقة)',
    copy: 'نسخ',
    copied: 'تم النسخ',
    testBtn: 'فحص الاتصال',
    drainBtn: 'تحويل للتصريف (Drain)',
    activateBtn: 'تفعيل الخادم',
    removeBtn: 'إزالة',
    reachable: 'متصل ويعمل',
    unreachable: 'غير متصل',
    active: 'نشط',
    draining: 'تصريف (لا يستقبل جدد)',
    emailVerified: 'البريد مؤكَّد',
    yes: 'نعم',
    no: 'لا',
    notVerified: 'بريد غير مؤكَّد',
    searchPlaceholder: 'ابحث بالبريد الإلكتروني أو الاسم…',
    searchBtn: 'بحث',
    resetLinkBtn: 'توليد رابط إعادة تعيين كلمة المرور',
    suspendBtn: 'إيقاف الحساب',
    unsuspendBtn: 'رفع الإيقاف',
    reasonPlaceholder: 'سبب الإجراء (يُسجّل في سجل التدقيق)',
    confirmPlaceholder: 'اكتب بريد العميل للتأكيد',
    dnsTitle: 'سجلات DNS المطلوبة في Namecheap لهذا الخادم:',
  },
  en: {
    badge: 'Authorized Technical Operators Only',
    title: 'Labib Technical Operations Console',
    subtitle: 'Manage VPS compute nodes linked live to labib-api on CranL, customer accounts, billing ledger, and security audit logs.',
    loginTitle: 'Technical Operator Sign In',
    loginSub: 'Restricted strictly to operator emails listed in PANEL_OPERATORS on labib-api.',
    email: 'Operator email',
    password: 'Password',
    totp: '2FA Authenticator Code (6 digits)',
    loginBtn: 'Sign in to Technical Console',
    verifyBtn: 'Verify code & continue',
    logout: 'Sign out',
    refresh: 'Refresh',
    tabOverview: 'Overview',
    tabServers: 'VPS Servers',
    tabCustomers: 'Customers',
    tabTeams: 'Teams',
    tabPayments: 'Payments',
    tabAudit: 'Audit Log',
    kpiCustomers: 'Total customers',
    kpiPaying: 'Paying subscribers',
    kpiMrr: 'Monthly recurring (VAT incl.)',
    kpiServers: 'Online VPS hosts',
    kpiComputers: 'Cloud computers',
    kpiReceived: 'Received (30d)',
    addServerTitle: 'Add a New VPS Server Directly to Labib (CranL)',
    addServerSub: 'Sealed with SERVER_SECRET and persisted in Postgres on labib-api — immediately live for placement with zero CranL restarts.',
    modeDirect: 'Direct Connect (existing hostd)',
    modeEnrol: 'One-Command VPS Enrollment',
    hostName: 'Host name',
    hostUrl: 'hostd API URL (HTTPS)',
    hostToken: 'HOSTD_TOKEN (32+ chars)',
    computerDomain: 'Computer wildcard domain',
    region: 'Region',
    provider: 'VPS provider',
    skipProbe: 'Save without live /v1/info probe (only if TLS is not ready yet)',
    addBtn: 'Probe & Add Server',
    enrolBtn: 'Generate 15-min Enrollment Command',
    copy: 'Copy',
    copied: 'Copied',
    testBtn: 'Test probe',
    drainBtn: 'Drain',
    activateBtn: 'Activate',
    removeBtn: 'Remove',
    reachable: 'Reachable',
    unreachable: 'Unreachable',
    active: 'Active',
    draining: 'Draining',
    emailVerified: 'Email verified',
    yes: 'Yes',
    no: 'No',
    notVerified: 'Email not verified',
    searchPlaceholder: 'Search by email or name…',
    searchBtn: 'Search',
    resetLinkBtn: 'Generate Password Reset Link',
    suspendBtn: 'Suspend account',
    unsuspendBtn: 'Lift suspension',
    reasonPlaceholder: 'Reason (saved in audit log)',
    confirmPlaceholder: 'Type customer email to confirm',
    dnsTitle: 'Required Namecheap DNS A records for this host:',
  },
};

export function AdminConsole({ lang }: { lang: Lang }) {
  const c = COPY[lang];
  const [session, setSession] = useState<AdminSession | null>(null);
  const [booting, setBooting] = useState(true);

  // Login form
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [totpStep, setTotpStep] = useState(false);
  const [totpCode, setTotpCode] = useState('');
  const [resetMode, setResetMode] = useState(false);
  const [loginBusy, setLoginBusy] = useState(false);
  const [loginErr, setLoginErr] = useState('');

  // Tabs & data
  const [tab, setTab] = useState<'overview' | 'servers' | 'customers' | 'teams' | 'payments' | 'audit'>('servers');
  const [ov, setOv] = useState<AdminOverview | null>(null);
  const [servers, setServers] = useState<ServerItem[]>([]);
  const [computeProvider, setComputeProvider] = useState('');
  const [customers, setCustomers] = useState<CustomerRow[]>([]);
  const [searchQ, setSearchQ] = useState('');
  const [selectedCustomer, setSelectedCustomer] = useState<CustomerDetail | null>(null);
  const [resetUrl, setResetUrl] = useState<string | null>(null);
  const [suspReason, setSuspReason] = useState('');
  const [suspConfirm, setSuspConfirm] = useState('');
  const [teams, setTeams] = useState<TeamRow[]>([]);
  const [payments, setPayments] = useState<PaymentRow[]>([]);
  const [audit, setAudit] = useState<AuditRow[]>([]);

  // Add server form
  const [addMode, setAddMode] = useState<'direct' | 'enrol'>('direct');
  const [srvName, setSrvName] = useState('host2');
  const [srvUrl, setSrvUrl] = useState('https://host2.labib.bot');
  const [srvToken, setSrvToken] = useState('');
  const [srvDomain, setSrvDomain] = useState('host2.c.labib.bot');
  const [srvRegion, setSrvRegion] = useState('riyadh-1');
  const [srvProvider, setSrvProvider] = useState('hostinger');
  const [skipProbe, setSkipProbe] = useState(false);
  const [enrolCmd, setEnrolCmd] = useState<{ command: string; expiresAt: number; hostName: string; computerDomain: string } | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const [busy, setBusy] = useState(false);
  const [banner, setBanner] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);

  const callAdmin = useCallback(async <T,>(s: AdminSession, path: string, body?: unknown, method?: string): Promise<T> => {
    try {
      return await apiFetch<T>(path, { token: s.token, panelToken: s.panelToken, body, method });
    } catch (e) {
      if (e instanceof ApiClientError && e.status === 401) {
        saveAdminSession(null);
        setSession(null);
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
      const [o, srv, cust, tm, pay, aud] = await Promise.all([
        callAdmin<AdminOverview>(s, '/v1/admin/overview'),
        callAdmin<{ computeProvider: string; items: ServerItem[] }>(s, '/v1/admin/servers'),
        callAdmin<{ rows: CustomerRow[] }>(s, '/v1/admin/customers'),
        callAdmin<{ items: TeamRow[] }>(s, '/v1/admin/teams'),
        callAdmin<{ rows: PaymentRow[] }>(s, '/v1/admin/payments'),
        callAdmin<{ items: AuditRow[] }>(s, '/v1/admin/audit'),
      ]);
      setOv(o);
      setServers(srv.items);
      setComputeProvider(srv.computeProvider);
      setCustomers(cust.rows);
      setTeams(tm.items);
      setPayments(pay.rows);
      setAudit(aud.items);
    } catch (e) {
      setBanner({ kind: 'err', text: e instanceof Error ? e.message : String(e) });
    } finally {
      setBusy(false);
      setBooting(false);
    }
  }, [callAdmin]);

  useEffect(() => {
    const saved = loadAdminSession();
    if (saved) {
      setSession(saved);
      void loadAll(saved);
    } else {
      setBooting(false);
    }
  }, [loadAll]);

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoginErr('');
    setLoginBusy(true);
    try {
      const res = await apiFetch<{
        step?: 'totp';
        token?: string;
        panelToken?: string;
        operator?: { email: string; role: 'owner' | 'viewer'; totpEnrolled: boolean };
      }>('/v1/admin/login', {
        body: { email: email.trim(), password, ...(totpStep ? { code: totpCode.trim() } : {}) },
      });
      if (res.step === 'totp') {
        setTotpStep(true);
        return;
      }
      if (res.token && res.panelToken && res.operator) {
        const s: AdminSession = {
          token: res.token, panelToken: res.panelToken,
          email: res.operator.email, role: res.operator.role, totpEnrolled: res.operator.totpEnrolled,
        };
        saveAdminSession(s);
        setSession(s);
        setPassword('');
        setTotpCode('');
        setTotpStep(false);
        await loadAll(s);
      }
    } catch (err) {
      setLoginErr(err instanceof Error ? err.message : String(err));
    } finally {
      setLoginBusy(false);
    }
  };

  const handleLogout = async () => {
    if (session) await callAdmin(session, '/v1/admin/logout', {}, 'POST').catch(() => undefined);
    saveAdminSession(null);
    setSession(null);
    setOv(null);
    setServers([]);
    setSelectedCustomer(null);
  };

  const handleHostNameChange = (val: string) => {
    const clean = val.toLowerCase().replace(/[^a-z0-9-]/g, '').slice(0, 30);
    setSrvName(clean);
    if (clean) {
      setSrvUrl(`https://${clean}.labib.bot`);
      setSrvDomain(`${clean}.c.labib.bot`);
    }
  };

  const handleAddServer = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!session) return;
    setBusy(true);
    setBanner(null);
    try {
      if (addMode === 'direct') {
        const r = await callAdmin<{ host: ServerItem; probeError?: string }>(session, '/v1/admin/servers', {
          name: srvName, url: srvUrl, token: srvToken, region: srvRegion, provider: srvProvider, computerDomain: srvDomain, skipProbe,
        });
        setSrvToken('');
        setBanner({
          kind: 'ok',
          text: lang === 'ar'
            ? `تمت إضافة الخادم ${r.host.name} وربطه مباشرة بلبيب على CranL.${r.probeError ? ` (ملاحظة الفحص: ${r.probeError})` : ''}`
            : `Server ${r.host.name} added and linked live to Labib on CranL.${r.probeError ? ` (Probe note: ${r.probeError})` : ''}`,
        });
        await loadAll(session);
      } else {
        const r = await callAdmin<{ command: string; expiresAt: number; hostName: string; computerDomain: string }>(session, '/v1/admin/servers/enrol-token', {
          name: srvName, region: srvRegion, provider: srvProvider, computerDomain: srvDomain,
        });
        setEnrolCmd(r);
        setBanner({
          kind: 'ok',
          text: lang === 'ar' ? `تم توليد أمر الربط التلقائي للخادم ${r.hostName} (صالح لمدة 15 دقيقة).` : `One-command enrollment generated for ${r.hostName} (valid 15 minutes).`,
        });
      }
    } catch (err) {
      setBanner({ kind: 'err', text: err instanceof Error ? err.message : String(err) });
    } finally {
      setBusy(false);
    }
  };

  const handleServerState = async (name: string, state: 'active' | 'draining' | 'removed') => {
    if (!session) return;
    setBusy(true);
    setBanner(null);
    try {
      await callAdmin(session, `/v1/admin/servers/${encodeURIComponent(name)}/state`, { state });
      setBanner({ kind: 'ok', text: `${name} -> ${state}` });
      await loadAll(session);
    } catch (err) {
      setBanner({ kind: 'err', text: err instanceof Error ? err.message : String(err) });
    } finally {
      setBusy(false);
    }
  };

  const handleTestServer = async (name: string) => {
    if (!session) return;
    setBusy(true);
    setBanner(null);
    try {
      const updated = await callAdmin<ServerItem>(session, `/v1/admin/servers/${encodeURIComponent(name)}/test`, {});
      setServers((prev) => prev.map((s) => (s.name === name ? updated : s)));
      setBanner({
        kind: updated.reachable ? 'ok' : 'err',
        text: updated.reachable
          ? (lang === 'ar' ? `الخادم ${name} متصل ويستجيب بنجاح.` : `Server ${name} is reachable and healthy.`)
          : (lang === 'ar' ? `تعذّر الوصول إلى الخادم ${name}.` : `Server ${name} did not respond.`),
      });
    } catch (err) {
      setBanner({ kind: 'err', text: err instanceof Error ? err.message : String(err) });
    } finally {
      setBusy(false);
    }
  };

  const handleSearchCustomers = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!session) return;
    setBusy(true);
    try {
      const r = await callAdmin<{ rows: CustomerRow[] }>(session, `/v1/admin/customers?q=${encodeURIComponent(searchQ.trim())}`);
      setCustomers(r.rows);
    } catch (err) {
      setBanner({ kind: 'err', text: err instanceof Error ? err.message : String(err) });
    } finally {
      setBusy(false);
    }
  };

  const openCustomer = async (id: string) => {
    if (!session) return;
    setBusy(true);
    setResetUrl(null);
    setSuspReason('');
    setSuspConfirm('');
    try {
      setSelectedCustomer(await callAdmin<CustomerDetail>(session, `/v1/admin/customers/${encodeURIComponent(id)}`));
    } catch (err) {
      setBanner({ kind: 'err', text: err instanceof Error ? err.message : String(err) });
    } finally {
      setBusy(false);
    }
  };

  const handleResetLink = async (id: string) => {
    if (!session) return;
    setBusy(true);
    try {
      const r = await callAdmin<{ url: string }>(session, `/v1/admin/customers/${encodeURIComponent(id)}/reset-link`, {});
      setResetUrl(r.url);
    } catch (err) {
      setBanner({ kind: 'err', text: err instanceof Error ? err.message : String(err) });
    } finally {
      setBusy(false);
    }
  };

  const handleSuspend = async (id: string, toSuspend: boolean) => {
    if (!session) return;
    setBusy(true);
    setBanner(null);
    try {
      await callAdmin(session, `/v1/admin/customers/${encodeURIComponent(id)}/${toSuspend ? 'suspend' : 'unsuspend'}`, {
        reason: suspReason, confirm: suspConfirm,
      });
      setBanner({ kind: 'ok', text: lang === 'ar' ? 'تم تنفيذ الإجراء وتسجيله في سجل التدقيق.' : 'Action completed and logged in audit trail.' });
      await openCustomer(id);
      await loadAll(session);
    } catch (err) {
      setBanner({ kind: 'err', text: err instanceof Error ? err.message : String(err) });
    } finally {
      setBusy(false);
    }
  };

  const copyText = async (key: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      setTimeout(() => setCopiedKey(null), 2000);
    } catch { /* ignore */ }
  };

  return (
    <>
      <Header lang={lang} path="/admin/" />
      <main id="main" className="portal-shell">
        <div className="admin-banner">
          <div>
            <span className="admin-badge">{c.badge}</span>
            <h1>{c.title}</h1>
            <p>{session ? `${session.email} · ${session.role.toUpperCase()} · COMPUTE_PROVIDER=${computeProvider || 'host'}` : c.subtitle}</p>
          </div>
          {session ? (
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              <button type="button" className="button button-light button-sm" disabled={busy} onClick={() => void loadAll(session)}>{c.refresh}</button>
              <button type="button" className="button button-ghost button-sm" onClick={() => void handleLogout()}>{c.logout}</button>
            </div>
          ) : null}
        </div>

        {banner ? <div className={`alert ${banner.kind === 'ok' ? 'alert-ok' : 'alert-err'}`} role="status">{banner.text}</div> : null}

        {booting ? (
          <div className="panel-card center" style={{ padding: 48 }}><p>{lang === 'ar' ? 'جار التحقق من الجلسة التقنية…' : 'Verifying operator session…'}</p></div>
        ) : !session ? (
          <div className="auth-wrap">
            {resetMode ? (
              <OtpPasswordReset
                lang={lang}
                defaultEmail={email}
                onCancel={() => setResetMode(false)}
                onDone={(em) => {
                  setEmail(em);
                  setResetMode(false);
                  setBanner({ kind: 'ok', text: lang === 'ar' ? 'تم تعيين كلمة المرور الجديدة بنجاح. سجّل الدخول الآن.' : 'New password saved. Sign in now.' });
                }}
              />
            ) : (
              <>
                <h2 style={{ fontSize: 24, marginBottom: 6 }}>{c.loginTitle}</h2>
                <p className="field-hint" style={{ marginBottom: 20 }}>{c.loginSub}</p>
                {loginErr ? <div className="alert alert-err" role="alert">{loginErr}</div> : null}
                <form onSubmit={(e) => void handleLogin(e)}>
                  <div className="field">
                    <label htmlFor="adm-email">{c.email}</label>
                    <input id="adm-email" type="email" dir="ltr" required autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} disabled={totpStep} />
                  </div>
                  <div className="field">
                    <label htmlFor="adm-pw">{c.password}</label>
                    <input id="adm-pw" type="password" dir="ltr" required autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} disabled={totpStep} />
                  </div>
                  {totpStep ? (
                    <div className="field">
                      <label htmlFor="adm-totp">{c.totp}</label>
                      <input id="adm-totp" inputMode="numeric" dir="ltr" maxLength={6} required autoFocus value={totpCode} onChange={(e) => setTotpCode(e.target.value)} />
                    </div>
                  ) : null}
                  <button type="submit" className="button button-lg" style={{ width: '100%', marginTop: 6 }} disabled={loginBusy}>
                    {totpStep ? c.verifyBtn : c.loginBtn}
                  </button>
                </form>
                <div style={{ marginTop: 14, textAlign: 'center' }}>
                  <button type="button" className="button button-outline button-sm" onClick={() => setResetMode(true)}>
                    {lang === 'ar' ? 'نسيت كلمة المرور؟ إعادة تعيين برمز التحقق' : 'Forgot password? Reset with 6-digit code'}
                  </button>
                </div>
              </>
            )}
          </div>
        ) : (
          <div className="admin-layout">
            <div className="admin-side" role="tablist" aria-orientation="vertical" aria-label={lang === 'ar' ? 'أقسام الإدارة' : 'Admin sections'}>
              <button type="button" role="tab" className="tab-btn" aria-selected={tab === 'servers'} onClick={() => setTab('servers')}>{c.tabServers} ({num(servers.length)})</button>
              <button type="button" role="tab" className="tab-btn" aria-selected={tab === 'overview'} onClick={() => setTab('overview')}>{c.tabOverview}</button>
              <button type="button" role="tab" className="tab-btn" aria-selected={tab === 'customers'} onClick={() => setTab('customers')}>{c.tabCustomers}</button>
              <button type="button" role="tab" className="tab-btn" aria-selected={tab === 'teams'} onClick={() => setTab('teams')}>{c.tabTeams}</button>
              <button type="button" role="tab" className="tab-btn" aria-selected={tab === 'payments'} onClick={() => setTab('payments')}>{c.tabPayments}</button>
              <button type="button" role="tab" className="tab-btn" aria-selected={tab === 'audit'} onClick={() => setTab('audit')}>{c.tabAudit}</button>
            </div>
            <div className="admin-main">
            {ov ? (
              <div className="kpi-grid">
                <div className="kpi">
                  <span className="kpi-label">{c.kpiServers}</span>
                  <div className="kpi-val">{num(ov.hostsReachable)} / {num(ov.hostsCount)}</div>
                  <div className="kpi-sub">COMPUTE_PROVIDER: {computeProvider || 'host'}</div>
                </div>
                <div className="kpi">
                  <span className="kpi-label">{c.kpiComputers}</span>
                  <div className="kpi-val">{num(ov.overview.computers)}</div>
                  <div className="kpi-sub">{lang === 'ar' ? `يعمل الآن: ${num(ov.overview.computersRunning)}` : `Running now: ${num(ov.overview.computersRunning)}`}</div>
                </div>
                <div className="kpi">
                  <span className="kpi-label">{c.kpiCustomers}</span>
                  <div className="kpi-val">{num(ov.overview.customers)}</div>
                  <div className="kpi-sub">{lang === 'ar' ? `دافعون: ${num(ov.overview.payingCustomers)} · جدد (30 يوم): ${num(ov.overview.newCustomers30)}` : `Paying: ${num(ov.overview.payingCustomers)} · New 30d: ${num(ov.overview.newCustomers30)}`}</div>
                </div>
                <div className="kpi">
                  <span className="kpi-label">{c.kpiMrr}</span>
                  <div className="kpi-val">{fmtSar(ov.overview.monthlyHalalas, lang)}</div>
                  <div className="kpi-sub">{c.kpiReceived}: {fmtSar(ov.overview.received30Halalas, lang)}</div>
                </div>
              </div>
            ) : null}

            {tab === 'servers' ? (
              <div>
                <div className="server-grid" style={{ marginBottom: 20 }}>
                  {servers.map((s) => (
                    <div key={s.name} className="server-card">
                      <div className="server-card-top">
                        <div>
                          <h3 className="mono" style={{ fontSize: 19 }}>{s.name}</h3>
                          <div className="field-hint mono">{s.url}</div>
                        </div>
                        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                          <span className={s.reachable ? 'pill pill-ok' : 'pill pill-danger'}>{s.reachable ? c.reachable : c.unreachable}</span>
                          <span className={s.state === 'active' ? 'pill pill-ok' : 'pill pill-warn'}>{s.state === 'active' ? c.active : c.draining}</span>
                        </div>
                      </div>
                      <div className="spec-list" style={{ marginBlock: 4 }}>
                        <div className="spec-item"><small>{lang === 'ar' ? 'السعة' : 'Capacity'}</small><strong>{s.computers ?? '—'} / {s.maxComputers ?? '—'}</strong></div>
                        <div className="spec-item"><small>{lang === 'ar' ? 'الذاكرة المتاحة' : 'Free RAM'}</small><strong>{s.memAvailableMb !== null ? `${num(s.memAvailableMb)} MB` : '—'}</strong></div>
                        <div className="spec-item"><small>{lang === 'ar' ? 'الأجهزة الموزعة' : 'Placed'}</small><strong>{num(s.placed)} ({lang === 'ar' ? 'تعمل:' : 'running:'} {s.running ?? '—'})</strong></div>
                        <div className="spec-item"><small>{c.region}</small><strong>{s.region} · {s.provider}</strong></div>
                      </div>
                      <div className="field-hint">
                        {lang === 'ar' ? 'النطاق:' : 'Domain:'} <span className="mono">*.{s.computerDomain}</span> · {lang === 'ar' ? 'الصورة:' : 'Image:'} <span className="mono">{s.image ?? '—'}</span>
                      </div>
                      <div className="server-actions">
                        <button type="button" className="button button-outline button-sm" disabled={busy} onClick={() => void handleTestServer(s.name)}>{c.testBtn}</button>
                        {session.role === 'owner' ? (
                          <>
                            <button type="button" className="button button-outline button-sm" disabled={busy} onClick={() => void handleServerState(s.name, s.state === 'active' ? 'draining' : 'active')}>
                              {s.state === 'active' ? c.drainBtn : c.activateBtn}
                            </button>
                            {s.placed === 0 ? (
                              <button type="button" className="button button-danger button-sm" disabled={busy} onClick={() => void handleServerState(s.name, 'removed')}>{c.removeBtn}</button>
                            ) : null}
                          </>
                        ) : null}
                      </div>
                    </div>
                  ))}
                </div>

                <MoveComputers lang={lang} call={callMoves} isOwner={session.role === 'owner'} />

                {session.role === 'owner' ? (
                  <div className="panel-card">
                    <div className="panel-card-head">
                      <div>
                        <h2>{c.addServerTitle}</h2>
                        <p className="field-hint" style={{ marginTop: 4 }}>{c.addServerSub}</p>
                      </div>
                    </div>
                    <div className="auth-tabs" style={{ maxWidth: 540 }}>
                      <button type="button" className="auth-tab" aria-selected={addMode === 'direct'} onClick={() => setAddMode('direct')}>{c.modeDirect}</button>
                      <button type="button" className="auth-tab" aria-selected={addMode === 'enrol'} onClick={() => setAddMode('enrol')}>{c.modeEnrol}</button>
                    </div>
                    <form onSubmit={(e) => void handleAddServer(e)}>
                      <div className="panel-grid-2">
                        <div className="field">
                          <label htmlFor="srv-name">{c.hostName}</label>
                          <input id="srv-name" dir="ltr" required value={srvName} onChange={(e) => handleHostNameChange(e.target.value)} placeholder="host2" />
                        </div>
                        <div className="field">
                          <label htmlFor="srv-dom">{c.computerDomain}</label>
                          <input id="srv-dom" dir="ltr" required value={srvDomain} onChange={(e) => setSrvDomain(e.target.value)} placeholder="host2.c.labib.bot" />
                        </div>
                        <div className="field">
                          <label htmlFor="srv-region">{c.region}</label>
                          <input id="srv-region" dir="ltr" value={srvRegion} onChange={(e) => setSrvRegion(e.target.value)} placeholder="riyadh-1" />
                        </div>
                        <div className="field">
                          <label htmlFor="srv-prov">{c.provider}</label>
                          <input id="srv-prov" dir="ltr" value={srvProvider} onChange={(e) => setSrvProvider(e.target.value)} placeholder="hostinger / contabo / hetzner" />
                        </div>
                      </div>

                      {addMode === 'direct' ? (
                        <div className="panel-grid-2">
                          <div className="field">
                            <label htmlFor="srv-url">{c.hostUrl}</label>
                            <input id="srv-url" type="url" dir="ltr" required value={srvUrl} onChange={(e) => setSrvUrl(e.target.value)} placeholder="https://host2.labib.bot" />
                          </div>
                          <div className="field">
                            <label htmlFor="srv-tok">{c.hostToken}</label>
                            <input id="srv-tok" type="password" dir="ltr" required minLength={32} value={srvToken} onChange={(e) => setSrvToken(e.target.value)} placeholder="64-hex token from /srv/labib/hostd.env" />
                          </div>
                        </div>
                      ) : null}

                      {addMode === 'direct' ? (
                        <label style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 14, fontSize: 14, color: 'var(--muted)', cursor: 'pointer' }}>
                          <input type="checkbox" checked={skipProbe} onChange={(e) => setSkipProbe(e.target.checked)} />
                          {c.skipProbe}
                        </label>
                      ) : null}

                      <div className="alert alert-warn" style={{ marginBottom: 16 }}>
                        <strong>{c.dnsTitle}</strong>
                        <div className="mono" style={{ marginTop: 6, direction: 'ltr', textAlign: 'left' }}>
                          A &nbsp;{srvName || 'host2'}.labib.bot &nbsp;→ &lt;VPS_IP&gt;<br />
                          A &nbsp;*.{srvDomain || 'host2.c.labib.bot'} &nbsp;→ &lt;VPS_IP&gt;
                        </div>
                      </div>

                      <button type="submit" className="button" disabled={busy}>
                        {addMode === 'direct' ? c.addBtn : c.enrolBtn}
                      </button>
                    </form>

                    {enrolCmd ? (
                      <div style={{ marginTop: 20 }}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
                          <strong>{lang === 'ar' ? `أمر التثبيت التلقائي لـ ${enrolCmd.hostName}` : `One-command setup for ${enrolCmd.hostName}`}</strong>
                          <button type="button" className="button button-outline button-sm" onClick={() => void copyText('enrol', enrolCmd.command)}>
                            {copiedKey === 'enrol' ? c.copied : c.copy}
                          </button>
                        </div>
                        <pre className="code-box">{enrolCmd.command}</pre>
                        <p className="field-hint" style={{ marginTop: 6 }}>
                          {lang === 'ar' ? `ينتهي هذا الرمز في: ${fmtDateTime(enrolCmd.expiresAt, lang)}` : `Token expires: ${fmtDateTime(enrolCmd.expiresAt, lang)}`}
                        </p>
                      </div>
                    ) : null}
                  </div>
                ) : null}
              </div>
            ) : null}

            {tab === 'overview' && ov ? (
              <div className="panel-card">
                <div className="panel-card-head"><h2>{c.tabOverview}</h2></div>
                <div className="spec-list">
                  <div className="spec-item"><small>{c.kpiCustomers}</small><strong>{num(ov.overview.customers)}</strong></div>
                  <div className="spec-item"><small>{c.kpiPaying}</small><strong>{num(ov.overview.payingCustomers)}</strong></div>
                  <div className="spec-item"><small>{lang === 'ar' ? 'باقات مجانية' : 'Free plans'}</small><strong>{num(ov.overview.freePlans ?? 0)}</strong></div>
                  <div className="spec-item"><small>{lang === 'ar' ? 'تجريبي' : 'Trials'}</small><strong>{num(ov.overview.trials)}</strong></div>
                  <div className="spec-item"><small>{lang === 'ar' ? 'متأخر الدفع' : 'Past due'}</small><strong>{num(ov.overview.pastDue)}</strong></div>
                  <div className="spec-item"><small>{lang === 'ar' ? 'الدخل الصافي (بدون ضريبة)' : 'Net MRR (ex-VAT)'}</small><strong>{fmtSar(ov.overview.monthlyNetHalalas, lang)}</strong></div>
                  <div className="spec-item"><small>{lang === 'ar' ? 'الحسابات الموقوفة' : 'Suspended'}</small><strong>{num(ov.overview.suspended)}</strong></div>
                  <div className="spec-item"><small>{c.tabTeams}</small><strong>{num(ov.overview.teams)}</strong></div>
                </div>
              </div>
            ) : null}

            {tab === 'customers' ? (
              <div>
                {session.role === 'owner' ? (
                  <div className="panel-card">
                    <FreeComputer lang={lang} servers={servers} call={(path, body) => callAdmin(session, path, body)} onDone={async (id) => { await loadAll(session); await openCustomer(id); }} />
                  </div>
                ) : null}
                <div className="panel-card">
                  <form onSubmit={(e) => void handleSearchCustomers(e)} style={{ display: 'flex', gap: 10, marginBottom: 16 }}>
                    <input
                      style={{ flex: 1, padding: '10px 14px', borderRadius: 11, border: '1px solid var(--line-strong)', background: '#fff' }}
                      placeholder={c.searchPlaceholder}
                      value={searchQ}
                      onChange={(e) => setSearchQ(e.target.value)}
                    />
                    <button type="submit" className="button button-sm" disabled={busy}>{c.searchBtn}</button>
                  </form>
                  <div className="data-table-wrap">
                    <table className="data-table">
                      <thead>
                        <tr>
                          <th>{c.email}</th>
                          <th>{lang === 'ar' ? 'الاسم' : 'Name'}</th>
                          <th>{lang === 'ar' ? 'الباقة' : 'Plan'}</th>
                          <th>{lang === 'ar' ? 'الحالة' : 'Status'}</th>
                          <th>{lang === 'ar' ? 'التسجيل' : 'Joined'}</th>
                        </tr>
                      </thead>
                      <tbody>
                        {customers.map((u) => (
                          <tr key={u.id} style={{ cursor: 'pointer' }} onClick={() => void openCustomer(u.id)}>
                            <td>
                              <strong className="mono">{u.email}</strong>
                              {u.emailVerified === false && !u.deleted ? <> <span className="pill pill-neutral">{c.notVerified}</span></> : null}
                            </td>
                            <td>{u.name ?? '—'}</td>
                            <td>{u.plan ? `${u.plan.plan.toUpperCase()} (${u.plan.free ? (lang === 'ar' ? 'مجانية' : 'Free') : fmtSar(u.plan.monthlyHalalas, lang)})` : '—'}</td>
                            <td><span className={u.suspended ? 'pill pill-danger' : 'pill pill-ok'}>{u.status}</span></td>
                            <td>{fmtDateTime(u.createdAt, lang)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>

                {selectedCustomer ? (
                  <div className="panel-card" style={{ borderColor: 'var(--moss)' }}>
                    <div className="panel-card-head">
                      <div>
                        <h2 className="mono">{selectedCustomer.line.email}</h2>
                        <p className="field-hint">{selectedCustomer.line.name ?? '—'} · ID: {selectedCustomer.line.id}</p>
                      </div>
                      <button type="button" className="button button-outline button-sm" onClick={() => setSelectedCustomer(null)}>×</button>
                    </div>
                    <div className="spec-list">
                      <div className="spec-item"><small>{c.emailVerified}</small><strong>{selectedCustomer.emailVerified ? c.yes : c.no}</strong></div>
                      <div className="spec-item"><small>{lang === 'ar' ? 'الجلسات النشطة' : 'Active sessions'}</small><strong>{num(selectedCustomer.devices)}</strong></div>
                      <div className="spec-item"><small>{lang === 'ar' ? 'الكمبيوتر السحابي' : 'Cloud computer'}</small><strong>{selectedCustomer.computer ? `${selectedCustomer.computer.state} (${selectedCustomer.computer.host ?? '—'})` : '—'}</strong></div>
                      <div className="spec-item"><small>{lang === 'ar' ? 'الموارد' : 'Specs'}</small><strong>{selectedCustomer.computer ? `${selectedCustomer.computer.cpu}C / ${selectedCustomer.computer.memoryGb}G / ${selectedCustomer.computer.diskGb}G` : '—'}</strong></div>
                      <div className="spec-item"><small>{lang === 'ar' ? 'الجوال' : 'Phone'}</small><strong className="mono">{selectedCustomer.phone ?? '—'}</strong></div>
                    </div>

                    {session.role === 'owner' ? (
                      <div style={{ marginTop: 16, display: 'flex', flexDirection: 'column', gap: 14 }}>
                        <div style={{ paddingTop: 14, borderTop: '1px solid var(--line)' }}>
                          <FreeComputer
                            key={selectedCustomer.line.id}
                            lang={lang}
                            servers={servers}
                            person={{ id: selectedCustomer.line.id, email: selectedCustomer.line.email, plan: selectedCustomer.line.plan, computer: selectedCustomer.computer }}
                            call={(path, body) => callAdmin(session, path, body)}
                            onDone={async (id) => { await loadAll(session); await openCustomer(id); }}
                          />
                        </div>
                        <div>
                          <button type="button" className="button button-outline button-sm" disabled={busy} onClick={() => void handleResetLink(selectedCustomer.line.id)}>
                            {c.resetLinkBtn}
                          </button>
                          {resetUrl ? (
                            <div style={{ marginTop: 10 }}>
                              <pre className="code-box">{resetUrl}</pre>
                              <button type="button" className="button button-outline button-sm" style={{ marginTop: 6 }} onClick={() => void copyText('reset', resetUrl)}>
                                {copiedKey === 'reset' ? c.copied : c.copy}
                              </button>
                            </div>
                          ) : null}
                        </div>

                        {!selectedCustomer.isOperator ? (
                          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center', paddingTop: 12, borderTop: '1px solid var(--line)' }}>
                            <input style={{ flex: 1, minWidth: 200, padding: '8px 12px', borderRadius: 9, border: '1px solid var(--line-strong)' }} placeholder={c.reasonPlaceholder} value={suspReason} onChange={(e) => setSuspReason(e.target.value)} />
                            <input style={{ flex: 1, minWidth: 200, padding: '8px 12px', borderRadius: 9, border: '1px solid var(--line-strong)' }} dir={suspConfirm ? 'ltr' : 'auto'} placeholder={c.confirmPlaceholder} value={suspConfirm} onChange={(e) => setSuspConfirm(e.target.value)} />
                            <button type="button" className={selectedCustomer.line.suspended ? 'button button-sm' : 'button button-danger button-sm'} disabled={busy} onClick={() => void handleSuspend(selectedCustomer.line.id, !selectedCustomer.line.suspended)}>
                              {selectedCustomer.line.suspended ? c.unsuspendBtn : c.suspendBtn}
                            </button>
                          </div>
                        ) : null}
                      </div>
                    ) : null}
                  </div>
                ) : null}
              </div>
            ) : null}

            {tab === 'teams' ? (
              <div className="panel-card">
                <div className="panel-card-head"><h2>{c.tabTeams}</h2></div>
                <div className="data-table-wrap">
                  <table className="data-table">
                    <thead><tr><th>{lang === 'ar' ? 'الفريق' : 'Team'}</th><th>{lang === 'ar' ? 'الأعضاء' : 'Members'}</th><th>{lang === 'ar' ? 'الباقة' : 'Plan'}</th><th>{lang === 'ar' ? 'التاريخ' : 'Created'}</th></tr></thead>
                    <tbody>
                      {teams.map((tm) => (
                        <tr key={tm.id}>
                          <td><strong>{tm.name}</strong></td>
                          <td>{num(tm.members)}</td>
                          <td>{tm.plan ? `${tm.plan.plan.toUpperCase()} (${fmtSar(tm.plan.monthlyHalalas, lang)})` : '—'}</td>
                          <td>{fmtDateTime(tm.createdAt, lang)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            ) : null}

            {tab === 'payments' ? (
              <div className="panel-card">
                <div className="panel-card-head"><h2>{c.tabPayments}</h2></div>
                <div className="data-table-wrap">
                  <table className="data-table">
                    <thead><tr><th>{lang === 'ar' ? 'التاريخ' : 'Date'}</th><th>{c.email}</th><th>{lang === 'ar' ? 'الغرض' : 'Purpose'}</th><th>{lang === 'ar' ? 'المبلغ' : 'Amount'}</th><th>{lang === 'ar' ? 'الحالة' : 'Status'}</th></tr></thead>
                    <tbody>
                      {payments.map((p) => (
                        <tr key={p.id}>
                          <td>{fmtDateTime(p.at, lang)}</td>
                          <td className="mono">{p.email ?? '—'}</td>
                          <td>{p.purpose} {p.plan ? `(${p.plan})` : ''}</td>
                          <td><strong>{fmtSar(p.amount, lang)}</strong></td>
                          <td><span className={p.status === 'approved' ? 'pill pill-ok' : 'pill pill-warn'}>{p.status}</span></td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            ) : null}

            {tab === 'audit' ? (
              <div className="panel-card">
                <div className="panel-card-head"><h2>{c.tabAudit}</h2></div>
                <div className="data-table-wrap">
                  <table className="data-table">
                    <thead><tr><th>{lang === 'ar' ? 'الوقت' : 'Time'}</th><th>{lang === 'ar' ? 'المشغّل' : 'Operator'}</th><th>{lang === 'ar' ? 'الإجراء' : 'Action'}</th><th>{lang === 'ar' ? 'الهدف' : 'Target'}</th><th>IP</th></tr></thead>
                    <tbody>
                      {audit.map((a) => (
                        <tr key={a.id}>
                          <td>{fmtDateTime(a.at, lang)}</td>
                          <td className="mono">{a.operator}</td>
                          <td><span className="pill pill-neutral mono">{a.action}</span></td>
                          <td className="mono">{a.targetId ?? '—'}</td>
                          <td className="mono">{a.ip ?? '—'}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            ) : null}
            </div>
          </div>
        )}
      </main>
      <Footer lang={lang} />
    </>
  );
}
