'use client';
import { useCallback, useEffect, useState } from 'react';
import { Footer, Header } from '../Chrome';
import { OtpPasswordReset } from '../OtpPasswordReset';
import { EmailStatus, VerifyEmail } from '../VerifyEmail';
import { EMAIL_WORDS, type AccountEmail } from '@/lib/verifyEmail';
import { PERSONAL, yearly } from '@/lib/plans';
import {
  apiFetch, ApiClientError, fmtDate, fmtDateTime, fmtSar, loadCustomerToken, saveCustomerToken,
} from '@/lib/api';
import { href, SUPPORT_EMAIL } from '@/lib/site';
import { num, type Lang } from '@/lib/strings';

interface OverviewResponse {
  account: AccountEmail & {
    id: string;
    name?: string | null;
    phone?: string | null;
    plan?: string | null;
    status?: string;
    subscription?: {
      plan: string;
      interval: 'monthly' | 'yearly';
      status: string;
      periodEnd?: number;
      cancelAtPeriodEnd?: boolean;
      trialEndsAt?: number;
      /** given for nothing by Labib's owner: nothing to pay, cancel or change */
      free?: boolean;
      offer?: { priceHalalas: number; regularHalalas: number; monthsLeft: number | null };
    } | null;
  };
  computer?: {
    state: string;
    plan?: { id: string; name: string };
    computer?: {
      id: string;
      region?: string;
      shape?: { cpu: number; memory: number; disk: number };
      publicUrl?: string;
      version?: string;
    };
  };
  teams?: Array<{
    team: { id: string; name: string; role: string; members?: number; plan?: string };
    computer?: { state: string; computer?: { id: string; region?: string; shape?: { cpu: number; memory: number; disk: number } } };
  }>;
}

interface PaymentItem {
  id: string;
  at: number;
  purpose: string;
  amount: number;
  currency: string;
  status: string;
  plan: string | null;
  refundedHalalas: number;
}

interface VoiceAllowance {
  remainingSeconds?: number;
  freeRemainingSeconds?: number;
  planRemainingSeconds?: number;
  boughtRemainingSeconds?: number;
}

interface BackupItem {
  id: string;
  kind: string;
  createdAt: number;
  sizeBytes?: number;
}

interface PlanPreview {
  immediate?: boolean;
  amountDueHalalas?: number;
  amountDue?: number;
  effectiveAt?: number;
  message?: string;
}

const COPY = {
  ar: {
    kicker: 'بوابة المشتركين',
    title: 'حسابك في لبيب',
    subtitle: 'أدر اشتراكك، وكمبيوتراتك السحابية، وترقية الباقة، وسجل الفواتير، وأمان حسابك من مكان واحد.',
    signIn: 'تسجيل الدخول',
    signUp: 'إنشاء حساب جديد',
    name: 'الاسم الكامل',
    email: 'البريد الإلكتروني',
    phone: 'رقم الجوال (اختياري)',
    password: 'كلمة المرور',
    passwordHint: '10 أحرف على الأقل، غير شائعة.',
    signInBtn: 'دخول إلى حسابي',
    signUpBtn: 'إنشاء الحساب والدخول',
    forgotNote: 'نسيت كلمة المرور؟ تواصل معنا على',
    signOut: 'تسجيل الخروج',
    tabOverview: 'الكمبيوترات والملخص',
    tabPlan: 'الباقة والترقية',
    tabBilling: 'سجل الفواتير',
    tabSecurity: 'الملف والأمان',
    kpiPlan: 'الباقة الحالية',
    kpiComputer: 'الكمبيوتر السحابي',
    kpiVoice: 'رصيد الصوت المتبقي',
    kpiTeams: 'مساحات الفِرق',
    noPlan: 'مجاني (على جهازك)',
    minutes: 'دقيقة',
    personalComputer: 'كمبيوترك السحابي الشخصي',
    teamComputers: 'كمبيوترات الفِرق',
    noComputer: 'لا يوجد كمبيوتر سحابي فعّال بعد. يمكنك الترقية إلى إحدى الباقات السحابية من تبويب «الباقة والترقية».',
    cpu: 'المعالج',
    ram: 'الذاكرة',
    disk: 'التخزين',
    region: 'المنطقة',
    wake: 'إيقاظ الكمبيوتر',
    waking: 'جار الإيقاظ…',
    repairUpdate: 'تحديث النظام',
    repairRecover: 'استعادة سريعة',
    loadBackups: 'عرض النسخ الاحتياطية',
    backupsTitle: 'النسخ الاحتياطية',
    noBackups: 'لا توجد نسخ احتياطية مسجلة بعد.',
    currentSub: 'تفاصيل الاشتراك الحالي',
    renewsOn: 'يتجدد في',
    endsOn: 'ينتهي في',
    cancelRenewal: 'إلغاء التجديد التلقائي',
    keepPlan: 'إبقاء التجديد التلقائي',
    cancelConfirm: 'سيبقى كمبيوترك وباقتك يعملان حتى نهاية الفترة المدفوعة.',
    choosePlan: 'تغيير أو ترقية الباقة',
    monthly: 'شهري',
    yearly: 'سنوي (وفر شهرين)',
    currentTag: 'باقتك الحالية',
    previewBtn: 'معاينة الترقية',
    subscribeBtn: 'اشترك الآن',
    confirmChange: 'تأكيد تغيير الباقة',
    cancelPreview: 'إلغاء',
    billingTitle: 'سجل المدفوعات والفواتير',
    billingEmpty: 'لا توجد مدفوعات مسجّلة على هذا الحساب حتى الآن.',
    colDate: 'التاريخ',
    colOrder: 'رقم الطلب',
    colPurpose: 'الوصف',
    colPlan: 'الباقة',
    colAmount: 'المبلغ',
    colStatus: 'الحالة',
    profileTitle: 'المعلومات الشخصية',
    saveProfile: 'حفظ التغييرات',
    profileSaved: 'تم تحديث بيانات ملفك الشخصي بنجاح.',
    passwordTitle: 'تغيير كلمة المرور',
    currentPassword: 'كلمة المرور الحالية',
    newPassword: 'كلمة المرور الجديدة',
    confirmPassword: 'تأكيد كلمة المرور الجديدة',
    changePasswordBtn: 'تحديث كلمة المرور',
    passwordMismatch: 'كلمة المرور الجديدة وتأكيدها غير متطابقين.',
    passwordChanged: 'تم تحديث كلمة المرور بنجاح.',
    refresh: 'تحديث',
    states: {
      running: 'يعمل الآن',
      asleep: 'نائم (يستيقظ تلقائيا)',
      stopped: 'متوقف',
      provisioning: 'جار التجهيز',
      waking: 'جار الاستيقاظ',
      none: 'غير مفعّل',
      active: 'فعّالة',
      approved: 'مقبول',
      pending: 'قيد الانتظار',
      declined: 'مرفوض',
      checkout: 'اشتراك جديد',
      renewal: 'تجديد',
      upgrade: 'ترقية',
      past_due: 'متأخر الدفع',
      on_hold: 'معلّق',
      cancelling: 'ملغي بنهاية الفترة',
    } as Record<string, string>,
  },
  en: {
    kicker: 'Subscriber Portal',
    title: 'Your Labib Account',
    subtitle: 'Manage your subscription, cloud computers, plan upgrades, billing history, and account security in one place.',
    signIn: 'Sign in',
    signUp: 'Create account',
    name: 'Full name',
    email: 'Email address',
    phone: 'Mobile number (optional)',
    password: 'Password',
    passwordHint: 'At least 10 characters, not a common password.',
    signInBtn: 'Sign in to my account',
    signUpBtn: 'Create account & sign in',
    forgotNote: 'Forgot your password? Email us at',
    signOut: 'Sign out',
    tabOverview: 'Overview & Computers',
    tabPlan: 'Plan & Upgrades',
    tabBilling: 'Billing History',
    tabSecurity: 'Profile & Security',
    kpiPlan: 'Current plan',
    kpiComputer: 'Cloud computer',
    kpiVoice: 'Voice remaining',
    kpiTeams: 'Team workspaces',
    noPlan: 'Free (Local PC)',
    minutes: 'min',
    personalComputer: 'Your Personal Cloud Computer',
    teamComputers: 'Team Cloud Computers',
    noComputer: 'No active cloud computer yet. Subscribe to a cloud plan from the Plan & Upgrades tab.',
    cpu: 'CPU',
    ram: 'Memory',
    disk: 'Storage',
    region: 'Region',
    wake: 'Wake computer',
    waking: 'Waking…',
    repairUpdate: 'Update image',
    repairRecover: 'Quick recover',
    loadBackups: 'View backups',
    backupsTitle: 'Backups',
    noBackups: 'No backups recorded yet.',
    currentSub: 'Current Subscription',
    renewsOn: 'Renews on',
    endsOn: 'Ends on',
    cancelRenewal: 'Cancel auto-renewal',
    keepPlan: 'Resume auto-renewal',
    cancelConfirm: 'Your plan and cloud computer stay active until the end of the paid period.',
    choosePlan: 'Change or Upgrade Plan',
    monthly: 'Monthly',
    yearly: 'Yearly (2 months free)',
    currentTag: 'Current plan',
    previewBtn: 'Preview change',
    subscribeBtn: 'Subscribe now',
    confirmChange: 'Confirm plan change',
    cancelPreview: 'Cancel',
    billingTitle: 'Billing & Payments History',
    billingEmpty: 'No payments recorded on this account yet.',
    colDate: 'Date',
    colOrder: 'Order ID',
    colPurpose: 'Purpose',
    colPlan: 'Plan',
    colAmount: 'Amount',
    colStatus: 'Status',
    profileTitle: 'Personal Information',
    saveProfile: 'Save changes',
    profileSaved: 'Your profile has been updated.',
    passwordTitle: 'Change Password',
    currentPassword: 'Current password',
    newPassword: 'New password',
    confirmPassword: 'Confirm new password',
    changePasswordBtn: 'Update password',
    passwordMismatch: 'New password and confirmation do not match.',
    passwordChanged: 'Password updated successfully.',
    refresh: 'Refresh',
    states: {
      running: 'Running',
      asleep: 'Asleep (auto-wakes)',
      stopped: 'Stopped',
      provisioning: 'Provisioning',
      waking: 'Waking',
      none: 'Not active',
      active: 'Active',
      approved: 'Approved',
      pending: 'Pending',
      declined: 'Declined',
      checkout: 'New subscription',
      renewal: 'Renewal',
      upgrade: 'Upgrade',
      past_due: 'Past due',
      on_hold: 'On hold',
      cancelling: 'Cancelling',
    } as Record<string, string>,
  },
};

function pillClass(state?: string): string {
  if (!state) return 'pill pill-neutral';
  if (['running', 'active', 'approved'].includes(state)) return 'pill pill-ok';
  if (['waking', 'provisioning', 'asleep', 'pending', 'cancelling'].includes(state)) return 'pill pill-warn';
  if (['declined', 'past_due', 'on_hold', 'suspended'].includes(state)) return 'pill pill-danger';
  return 'pill pill-neutral';
}

export function AccountPortal({ lang }: { lang: Lang }) {
  const c = COPY[lang];
  const [token, setToken] = useState<string | null>(null);
  const [booting, setBooting] = useState(true);
  const [authMode, setAuthMode] = useState<'sign-in' | 'sign-up'>('sign-in');
  const [resetMode, setResetMode] = useState(false);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [nameInput, setNameInput] = useState('');
  const [authBusy, setAuthBusy] = useState(false);
  const [authError, setAuthError] = useState('');

  const [tab, setTab] = useState<'overview' | 'plan' | 'billing' | 'security'>('overview');
  const [overview, setOverview] = useState<OverviewResponse | null>(null);
  const [payments, setPayments] = useState<PaymentItem[]>([]);
  const [voice, setVoice] = useState<VoiceAllowance | null>(null);
  const [backups, setBackups] = useState<BackupItem[] | null>(null);
  const [loading, setLoading] = useState(false);
  const [banner, setBanner] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);

  // Plan change state
  const [interval, setInterval] = useState<'monthly' | 'yearly'>('monthly');
  const [preview, setPreview] = useState<{ plan: string; interval: 'monthly' | 'yearly'; data: PlanPreview } | null>(null);
  const [actionBusy, setActionBusy] = useState(false);

  // Profile & password state
  const [profName, setProfName] = useState('');
  const [profPhone, setProfPhone] = useState('');
  const [curPw, setCurPw] = useState('');
  const [newPw, setNewPw] = useState('');
  const [confirmPw, setConfirmPw] = useState('');

  const labelState = (s?: string) => (s ? c.states[s] ?? s : '—');

  const refresh = useCallback(async (tok: string) => {
    setLoading(true);
    try {
      const [ov, pay, vc] = await Promise.all([
        apiFetch<OverviewResponse>('/v1/overview', { token: tok }),
        apiFetch<{ items: PaymentItem[] }>('/v1/billing/payments', { token: tok }).catch(() => ({ items: [] })),
        apiFetch<VoiceAllowance>('/v1/voice/allowance', { token: tok }).catch(() => null),
      ]);
      setOverview(ov);
      setPayments(pay.items ?? []);
      setVoice(vc);
      setProfName(ov.account.name ?? '');
      setProfPhone(ov.account.phone ?? '');
    } catch (e) {
      if (e instanceof ApiClientError && e.status === 401) {
        saveCustomerToken(null);
        setToken(null);
        setOverview(null);
      } else {
        setBanner({ kind: 'err', text: e instanceof Error ? e.message : String(e) });
      }
    } finally {
      setLoading(false);
      setBooting(false);
    }
  }, []);

  useEffect(() => {
    const saved = loadCustomerToken();
    if (saved) {
      setToken(saved);
      void refresh(saved);
    } else {
      setBooting(false);
    }
  }, [refresh]);

  const handleAuth = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError('');
    setAuthBusy(true);
    try {
      const path = authMode === 'sign-up' ? '/v1/auth/password/sign-up' : '/v1/auth/password/sign-in';
      const r = await apiFetch<{ token: string }>(path, {
        body: {
          email: email.trim(),
          password,
          ...(authMode === 'sign-up' && nameInput.trim() ? { name: nameInput.trim() } : {}),
          device: { name: 'Labib Web Portal', platform: 'web' },
        },
      });
      saveCustomerToken(r.token);
      setToken(r.token);
      setPassword('');
      await refresh(r.token);
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : String(err));
    } finally {
      setAuthBusy(false);
    }
  };

  const handleSignOut = async () => {
    if (token) await apiFetch('/v1/auth/signout', { method: 'POST', token }).catch(() => undefined);
    saveCustomerToken(null);
    setToken(null);
    setOverview(null);
    setPayments([]);
    setBackups(null);
    setBanner(null);
  };

  const handleWake = async () => {
    if (!token) return;
    setActionBusy(true);
    setBanner(null);
    try {
      await apiFetch('/v1/computer/start', { method: 'POST', token });
      setBanner({ kind: 'ok', text: lang === 'ar' ? 'تم إرسال أمر تشغيل الكمبيوتر السحابي.' : 'Wake command sent to your cloud computer.' });
      await refresh(token);
    } catch (e) {
      setBanner({ kind: 'err', text: e instanceof Error ? e.message : String(e) });
    } finally {
      setActionBusy(false);
    }
  };

  const handleRepair = async (kind: 'update' | 'recover') => {
    if (!token) return;
    setActionBusy(true);
    setBanner(null);
    try {
      await apiFetch('/v1/computer/repair', { method: 'POST', token, body: { kind } });
      setBanner({ kind: 'ok', text: lang === 'ar' ? 'تمت جدولة عملية الإصلاح بنجاح.' : 'Repair job has been queued.' });
      await refresh(token);
    } catch (e) {
      setBanner({ kind: 'err', text: e instanceof Error ? e.message : String(e) });
    } finally {
      setActionBusy(false);
    }
  };

  const handleLoadBackups = async () => {
    if (!token) return;
    setActionBusy(true);
    try {
      const r = await apiFetch<{ backups?: BackupItem[]; items?: BackupItem[] }>('/v1/computer/backups', { token });
      setBackups(r.backups ?? r.items ?? []);
    } catch (e) {
      setBanner({ kind: 'err', text: e instanceof Error ? e.message : String(e) });
    } finally {
      setActionBusy(false);
    }
  };

  const handlePlanAction = async (planId: string) => {
    if (!token) return;
    setActionBusy(true);
    setBanner(null);
    const hasSub = !!overview?.account.subscription && overview.account.subscription.status !== 'expired' && overview.account.subscription.status !== 'cancelled';
    try {
      if (!hasSub) {
        const r = await apiFetch<{ checkoutUrl: string }>('/v1/billing/checkout', {
          method: 'POST', token, body: { plan: planId, interval },
        });
        window.open(r.checkoutUrl, '_blank', 'noopener,noreferrer');
        setBanner({ kind: 'ok', text: lang === 'ar' ? 'تم فتح صفحة الدفع في نافذة جديدة.' : 'Checkout opened in a new tab.' });
      } else {
        const data = await apiFetch<PlanPreview>('/v1/billing/change-plan/preview', {
          method: 'POST', token, body: { plan: planId, interval },
        });
        setPreview({ plan: planId, interval, data });
      }
    } catch (e) {
      const unverified = e instanceof ApiClientError && e.code === 'email_unverified' && !!overview?.account.confirmEmail;
      setBanner({ kind: 'err', text: unverified ? EMAIL_WORDS[lang].said.needed : e instanceof Error ? e.message : String(e) });
    } finally {
      setActionBusy(false);
    }
  };

  const handleConfirmPlanChange = async () => {
    if (!token || !preview) return;
    setActionBusy(true);
    setBanner(null);
    try {
      await apiFetch('/v1/billing/change-plan', {
        method: 'POST', token, body: { plan: preview.plan, interval: preview.interval },
      });
      setPreview(null);
      setBanner({ kind: 'ok', text: lang === 'ar' ? 'تم تحديث باقتك بنجاح.' : 'Your subscription plan has been updated.' });
      await refresh(token);
    } catch (e) {
      setBanner({ kind: 'err', text: e instanceof Error ? e.message : String(e) });
    } finally {
      setActionBusy(false);
    }
  };

  const handleToggleRenewal = async (cancel: boolean) => {
    if (!token) return;
    setActionBusy(true);
    setBanner(null);
    try {
      await apiFetch('/v1/billing/subscription', { method: 'POST', token, body: { cancelAtPeriodEnd: cancel } });
      setBanner({ kind: 'ok', text: cancel ? c.cancelConfirm : (lang === 'ar' ? 'تمت إعادة تفعيل التجديد التلقائي.' : 'Auto-renewal resumed.') });
      await refresh(token);
    } catch (e) {
      setBanner({ kind: 'err', text: e instanceof Error ? e.message : String(e) });
    } finally {
      setActionBusy(false);
    }
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!token) return;
    setActionBusy(true);
    setBanner(null);
    try {
      await apiFetch('/v1/account/profile', { method: 'PATCH', token, body: { name: profName.trim(), phone: profPhone.trim() || null } });
      setBanner({ kind: 'ok', text: c.profileSaved });
      await refresh(token);
    } catch (err) {
      setBanner({ kind: 'err', text: err instanceof Error ? err.message : String(err) });
    } finally {
      setActionBusy(false);
    }
  };

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!token) return;
    if (newPw !== confirmPw) {
      setBanner({ kind: 'err', text: c.passwordMismatch });
      return;
    }
    setActionBusy(true);
    setBanner(null);
    try {
      await apiFetch('/v1/account/password', {
        method: 'POST', token, body: { currentPassword: curPw || undefined, newPassword: newPw },
      });
      setCurPw('');
      setNewPw('');
      setConfirmPw('');
      setBanner({ kind: 'ok', text: c.passwordChanged });
    } catch (err) {
      setBanner({ kind: 'err', text: err instanceof Error ? err.message : String(err) });
    } finally {
      setActionBusy(false);
    }
  };

  const sub = overview?.account.subscription;
  const freeNow = !!sub?.free && sub.status === 'active';
  const comp = overview?.computer;
  const voiceSec = voice?.remainingSeconds ?? ((voice?.freeRemainingSeconds ?? 0) + (voice?.planRemainingSeconds ?? 0) + (voice?.boughtRemainingSeconds ?? 0));
  const voiceMins = Math.max(0, Math.round(voiceSec / 60));

  return (
    <>
      <Header lang={lang} path="/account/" />
      <main id="main" className="portal-shell">
        <div className="portal-hero">
          <div>
            <p className="kicker">{c.kicker}</p>
            <h1>{overview ? (overview.account.name || overview.account.email) : c.title}</h1>
            <p>{overview ? <><bdi dir="ltr">{overview.account.email}</bdi> <EmailStatus lang={lang} account={overview.account} /></> : c.subtitle}</p>
          </div>
          {token ? (
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              <button type="button" className="button button-outline button-sm" disabled={loading} onClick={() => void refresh(token)}>{c.refresh}</button>
              <button type="button" className="button button-outline button-sm" onClick={() => void handleSignOut()}>{c.signOut}</button>
            </div>
          ) : null}
        </div>

        {banner ? <div className={`alert ${banner.kind === 'ok' ? 'alert-ok' : 'alert-err'}`} role="status">{banner.text}</div> : null}

        {booting ? (
          <div className="panel-card center" style={{ padding: 48 }}><p>{lang === 'ar' ? 'جار تحميل حسابك…' : 'Loading your account…'}</p></div>
        ) : !token || !overview ? (
          <div className="auth-wrap">
            {resetMode ? (
              <OtpPasswordReset
                lang={lang}
                defaultEmail={email}
                onCancel={() => setResetMode(false)}
                onDone={(em) => {
                  setEmail(em);
                  setResetMode(false);
                  setAuthMode('sign-in');
                  setBanner({ kind: 'ok', text: lang === 'ar' ? 'تم تعيين كلمة المرور الجديدة بنجاح. سجّل الدخول الآن.' : 'New password saved. You can sign in now.' });
                }}
              />
            ) : (
              <>
                <div className="auth-tabs" role="tablist">
                  <button type="button" role="tab" className="auth-tab" aria-selected={authMode === 'sign-in'} onClick={() => { setAuthMode('sign-in'); setAuthError(''); }}>{c.signIn}</button>
                  <button type="button" role="tab" className="auth-tab" aria-selected={authMode === 'sign-up'} onClick={() => { setAuthMode('sign-up'); setAuthError(''); }}>{c.signUp}</button>
                </div>
                {authError ? <div className="alert alert-err" role="alert">{authError}</div> : null}
                <form onSubmit={(e) => void handleAuth(e)}>
                  {authMode === 'sign-up' ? (
                    <div className="field">
                      <label htmlFor="acc-name">{c.name}</label>
                      <input id="acc-name" value={nameInput} onChange={(e) => setNameInput(e.target.value)} autoComplete="name" maxLength={120} />
                    </div>
                  ) : null}
                  <div className="field">
                    <label htmlFor="acc-email">{c.email}</label>
                    <input id="acc-email" type="email" dir="ltr" required autoComplete={authMode === 'sign-up' ? 'email' : 'username'} value={email} onChange={(e) => setEmail(e.target.value)} />
                  </div>
                  <div className="field">
                    <label htmlFor="acc-pw">{c.password}</label>
                    <input id="acc-pw" type="password" dir="ltr" required minLength={authMode === 'sign-up' ? 10 : 1} autoComplete={authMode === 'sign-up' ? 'new-password' : 'current-password'} value={password} onChange={(e) => setPassword(e.target.value)} />
                    {authMode === 'sign-up' ? <span className="field-hint">{c.passwordHint}</span> : null}
                  </div>
                  <button type="submit" className="button button-lg" style={{ width: '100%', marginTop: 6 }} disabled={authBusy}>
                    {authMode === 'sign-up' ? c.signUpBtn : c.signInBtn}
                  </button>
                </form>
                <div style={{ marginTop: 16, textAlign: 'center', display: 'flex', flexDirection: 'column', gap: 8 }}>
                  <button type="button" className="button button-outline button-sm" onClick={() => setResetMode(true)}>
                    {lang === 'ar' ? 'نسيت كلمة المرور؟ إعادة تعيين برمز التحقق' : 'Forgot password? Reset with 6-digit code'}
                  </button>
                  <p className="field-hint">
                    {c.forgotNote} <a href={`mailto:${SUPPORT_EMAIL}`} dir="ltr" className="email">{SUPPORT_EMAIL}</a>
                  </p>
                </div>
              </>
            )}
          </div>
        ) : (
          <>
            <VerifyEmail
              key={overview.account.id}
              lang={lang}
              token={token}
              account={overview.account}
              onVerified={() => { setBanner({ kind: 'ok', text: EMAIL_WORDS[lang].said.verified }); void refresh(token); }}
              onEnded={() => void refresh(token)}
            />
            <div className="kpi-grid">
              <div className="kpi">
                <span className="kpi-label">{c.kpiPlan}</span>
                <div className="kpi-val">{sub?.plan ? sub.plan.toUpperCase() : c.noPlan}</div>
                <div className="kpi-sub">{sub ? labelState(sub.cancelAtPeriodEnd ? 'cancelling' : sub.status) : '—'}</div>
              </div>
              <div className="kpi">
                <span className="kpi-label">{c.kpiComputer}</span>
                <div className="kpi-val">{labelState(comp?.state ?? 'none')}</div>
                <div className="kpi-sub">{comp?.computer?.region ?? '—'}</div>
              </div>
              <div className="kpi">
                <span className="kpi-label">{c.kpiVoice}</span>
                <div className="kpi-val">{num(voiceMins)} {c.minutes}</div>
                <div className="kpi-sub">{lang === 'ar' ? 'مكالمات صوتية بالعربية والإنجليزية' : 'Arabic & English voice'}</div>
              </div>
              <div className="kpi">
                <span className="kpi-label">{c.kpiTeams}</span>
                <div className="kpi-val">{num(overview.teams?.length ?? 0)}</div>
                <div className="kpi-sub">{lang === 'ar' ? 'فِرق مشتركة' : 'Shared workspaces'}</div>
              </div>
            </div>

            <div className="tabs-bar" role="tablist">
              <button type="button" role="tab" className="tab-btn" aria-selected={tab === 'overview'} onClick={() => setTab('overview')}>{c.tabOverview}</button>
              <button type="button" role="tab" className="tab-btn" aria-selected={tab === 'plan'} onClick={() => setTab('plan')}>{c.tabPlan}</button>
              <button type="button" role="tab" className="tab-btn" aria-selected={tab === 'billing'} onClick={() => setTab('billing')}>{c.tabBilling}</button>
              <button type="button" role="tab" className="tab-btn" aria-selected={tab === 'security'} onClick={() => setTab('security')}>{c.tabSecurity}</button>
            </div>

            {tab === 'overview' ? (
              <div>
                <div className="panel-card">
                  <div className="panel-card-head">
                    <h2>{c.personalComputer}</h2>
                    <span className={pillClass(comp?.state)}>{labelState(comp?.state ?? 'none')}</span>
                  </div>
                  {comp?.computer ? (
                    <>
                      <div className="spec-list">
                        <div className="spec-item"><small>{c.cpu}</small><strong>{num(comp.computer.shape?.cpu ?? 0)} vCPU</strong></div>
                        <div className="spec-item"><small>{c.ram}</small><strong>{num(comp.computer.shape?.memory ?? 0)} GB</strong></div>
                        <div className="spec-item"><small>{c.disk}</small><strong>{num(comp.computer.shape?.disk ?? 0)} GB</strong></div>
                        <div className="spec-item"><small>{c.region}</small><strong>{comp.computer.region ?? 'riyadh-1'}</strong></div>
                      </div>
                      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, marginTop: 14 }}>
                        <button type="button" className="button button-sm" disabled={actionBusy} onClick={() => void handleWake()}>{actionBusy ? c.waking : c.wake}</button>
                        <button type="button" className="button button-outline button-sm" disabled={actionBusy} onClick={() => void handleRepair('update')}>{c.repairUpdate}</button>
                        <button type="button" className="button button-outline button-sm" disabled={actionBusy} onClick={() => void handleRepair('recover')}>{c.repairRecover}</button>
                        <button type="button" className="button button-outline button-sm" disabled={actionBusy} onClick={() => void handleLoadBackups()}>{c.loadBackups}</button>
                      </div>
                      {backups ? (
                        <div style={{ marginTop: 18 }}>
                          <h3 style={{ fontSize: 16, marginBottom: 8 }}>{c.backupsTitle}</h3>
                          {backups.length === 0 ? <p className="field-hint">{c.noBackups}</p> : (
                            <div className="data-table-wrap">
                              <table className="data-table">
                                <thead><tr><th>ID</th><th>{c.colPurpose}</th><th>{c.colDate}</th></tr></thead>
                                <tbody>
                                  {backups.map((b) => (
                                    <tr key={b.id}><td className="mono">{b.id}</td><td>{b.kind}</td><td>{fmtDateTime(b.createdAt, lang)}</td></tr>
                                  ))}
                                </tbody>
                              </table>
                            </div>
                          )}
                        </div>
                      ) : null}
                    </>
                  ) : (
                    <div>
                      <p style={{ color: 'var(--muted)', marginBottom: 14 }}>{c.noComputer}</p>
                      <button type="button" className="button button-sm" onClick={() => setTab('plan')}>{c.choosePlan}</button>
                    </div>
                  )}
                </div>

                {overview.teams && overview.teams.length > 0 ? (
                  <div className="panel-card">
                    <div className="panel-card-head"><h2>{c.teamComputers}</h2></div>
                    <div className="data-table-wrap">
                      <table className="data-table">
                        <thead><tr><th>{c.name}</th><th>{c.colPlan}</th><th>{c.colStatus}</th></tr></thead>
                        <tbody>
                          {overview.teams.map((tm) => (
                            <tr key={tm.team.id}>
                              <td><strong>{tm.team.name}</strong></td>
                              <td>{tm.team.plan ?? '—'}</td>
                              <td><span className={pillClass(tm.computer?.state)}>{labelState(tm.computer?.state ?? 'none')}</span></td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                ) : null}
              </div>
            ) : null}

            {tab === 'plan' ? (
              <div>
                {sub ? (
                  <div className="panel-card">
                    <div className="panel-card-head">
                      <h2>{c.currentSub}</h2>
                      <span className={pillClass(sub.cancelAtPeriodEnd ? 'cancelling' : sub.status)}>{labelState(sub.cancelAtPeriodEnd ? 'cancelling' : sub.status)}</span>
                    </div>
                    <div className="spec-list">
                      <div className="spec-item"><small>{c.colPlan}</small><strong>{sub.plan.toUpperCase()} ({sub.interval === 'yearly' ? c.yearly : c.monthly})</strong></div>
                      {freeNow ? <div className="spec-item"><small>{lang === 'ar' ? 'السعر' : 'Price'}</small><strong>{lang === 'ar' ? 'مجانا' : 'Free'}</strong></div> : null}
                      {!freeNow || sub.cancelAtPeriodEnd ? <div className="spec-item"><small>{sub.cancelAtPeriodEnd ? c.endsOn : c.renewsOn}</small><strong>{fmtDate(sub.periodEnd, lang)}</strong></div> : null}
                      {sub.offer ? <div className="spec-item"><small>{lang === 'ar' ? 'سعر العرض' : 'Offer price'}</small><strong>{fmtSar(sub.offer.priceHalalas, lang)}</strong></div> : null}
                    </div>
                    {freeNow ? <p className="field-hint" style={{ marginTop: 12 }}>{lang === 'ar' ? 'باقتك مجانية، فلا شيء تدفعه أو تلغيه. راسل الدعم لتغييرها.' : 'Your plan is free, so there’s nothing to pay or cancel. Write to support to change it.'}</p> : <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, alignItems: 'center', marginTop: 12 }}>
                      <button type="button" className={sub.cancelAtPeriodEnd ? 'button button-sm' : 'button button-outline button-sm'} disabled={actionBusy} onClick={() => void handleToggleRenewal(!sub.cancelAtPeriodEnd)}>
                        {sub.cancelAtPeriodEnd ? c.keepPlan : c.cancelRenewal}
                      </button>
                      <span className="field-hint">{c.cancelConfirm}</span>
                    </div>}
                  </div>
                ) : null}

                {preview ? (
                  <div className="panel-card" style={{ borderColor: 'var(--moss)' }}>
                    <div className="panel-card-head">
                      <h2>{c.confirmChange}: {preview.plan.toUpperCase()}</h2>
                    </div>
                    <p style={{ marginBottom: 14, color: 'var(--ink-2)' }}>
                      {preview.data.message || (preview.data.amountDueHalalas !== undefined
                        ? `${lang === 'ar' ? 'المبلغ المستحق الآن:' : 'Amount due now:'} ${fmtSar(preview.data.amountDueHalalas, lang)}`
                        : lang === 'ar' ? 'سيتم تطبيق تغيير الباقة على اشتراكك.' : 'The plan change will be applied to your subscription.')}
                    </p>
                    <div style={{ display: 'flex', gap: 10 }}>
                      <button type="button" className="button button-sm" disabled={actionBusy} onClick={() => void handleConfirmPlanChange()}>{c.confirmChange}</button>
                      <button type="button" className="button button-outline button-sm" onClick={() => setPreview(null)}>{c.cancelPreview}</button>
                    </div>
                  </div>
                ) : null}

                <div className="panel-card">
                  <div className="panel-card-head">
                    <h2>{c.choosePlan}</h2>
                    <div className="auth-tabs" style={{ margin: 0, minWidth: 260 }}>
                      <button type="button" className="auth-tab" aria-selected={interval === 'monthly'} onClick={() => setInterval('monthly')}>{c.monthly}</button>
                      <button type="button" className="auth-tab" aria-selected={interval === 'yearly'} onClick={() => setInterval('yearly')}>{c.yearly}</button>
                    </div>
                  </div>
                  <div className="kpi-grid" style={{ marginBottom: 0 }}>
                    {PERSONAL.map((p) => {
                      const isCur = sub?.plan === p.id && sub?.interval === interval;
                      const priceSar = interval === 'yearly' ? yearly(p.monthly) : p.monthly;
                      return (
                        <div key={p.id} className={p.recommended ? 'plan plan-pop' : 'plan'}>
                          <h3>{p.id.toUpperCase()}</h3>
                          <p className="price">
                            <b>{num(priceSar)}</b>
                            <span>{lang === 'ar' ? 'ر.س' : 'SAR'}</span>
                            <small>{interval === 'yearly' ? (lang === 'ar' ? 'سنويا' : 'per year') : (lang === 'ar' ? 'شهريا' : 'per month')}</small>
                          </p>
                          <p className="field-hint">{p.shape.cpu} vCPU · {p.shape.memory} GB · {p.shape.disk} GB</p>
                          <p className="field-hint">{num(p.voiceHours)} {lang === 'ar' ? 'ساعات صوت شهريا' : 'voice hrs/mo'}</p>
                          <div className="plan-cta">
                            {isCur ? (
                              <span className="pill pill-ok">{c.currentTag}</span>
                            ) : freeNow ? null : (
                              <button type="button" className={p.recommended ? 'button button-sm' : 'button button-outline button-sm'} style={{ width: '100%' }} disabled={actionBusy} onClick={() => void handlePlanAction(p.id)}>
                                {sub ? c.previewBtn : c.subscribeBtn}
                              </button>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                  <p className="field-hint" style={{ marginTop: 14 }}>
                    <a href={href(lang, '/pricing/')} className="arrow-link">{lang === 'ar' ? 'مقارنة جميع الباقات والفرق بالتفصيل' : 'Compare all personal & team plans'}</a>
                  </p>
                </div>
              </div>
            ) : null}

            {tab === 'billing' ? (
              <div className="panel-card">
                <div className="panel-card-head"><h2>{c.billingTitle}</h2></div>
                {payments.length === 0 ? (
                  <p style={{ color: 'var(--muted)' }}>{c.billingEmpty}</p>
                ) : (
                  <div className="data-table-wrap">
                    <table className="data-table">
                      <thead>
                        <tr>
                          <th>{c.colDate}</th>
                          <th>{c.colOrder}</th>
                          <th>{c.colPurpose}</th>
                          <th>{c.colPlan}</th>
                          <th>{c.colAmount}</th>
                          <th>{c.colStatus}</th>
                        </tr>
                      </thead>
                      <tbody>
                        {payments.map((p) => (
                          <tr key={p.id}>
                            <td>{fmtDateTime(p.at, lang)}</td>
                            <td className="mono">{p.id}</td>
                            <td>{labelState(p.purpose)}</td>
                            <td>{p.plan ? p.plan.toUpperCase() : '—'}</td>
                            <td>
                              <strong>{fmtSar(p.amount, lang)}</strong>
                              {p.refundedHalalas > 0 ? <div className="field-hint">-{fmtSar(p.refundedHalalas, lang)}</div> : null}
                            </td>
                            <td><span className={pillClass(p.status)}>{labelState(p.status)}</span></td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            ) : null}

            {tab === 'security' ? (
              <div className="panel-grid-2">
                <form className="panel-card" onSubmit={(e) => void handleSaveProfile(e)}>
                  <div className="panel-card-head"><h2>{c.profileTitle}</h2></div>
                  <div className="field">
                    <label htmlFor="prof-email">{c.email}</label>
                    <input id="prof-email" dir="ltr" value={overview.account.email} disabled />
                  </div>
                  <div className="field">
                    <label htmlFor="prof-name">{c.name}</label>
                    <input id="prof-name" value={profName} onChange={(e) => setProfName(e.target.value)} maxLength={120} />
                  </div>
                  <div className="field">
                    <label htmlFor="prof-phone">{c.phone}</label>
                    <input id="prof-phone" dir="ltr" placeholder="05xxxxxxxx" value={profPhone} onChange={(e) => setProfPhone(e.target.value)} maxLength={40} />
                  </div>
                  <button type="submit" className="button button-sm" disabled={actionBusy}>{c.saveProfile}</button>
                </form>

                <form className="panel-card" onSubmit={(e) => void handleChangePassword(e)}>
                  <div className="panel-card-head"><h2>{c.passwordTitle}</h2></div>
                  <div className="field">
                    <label htmlFor="pw-cur">{c.currentPassword}</label>
                    <input id="pw-cur" type="password" dir="ltr" autoComplete="current-password" value={curPw} onChange={(e) => setCurPw(e.target.value)} />
                  </div>
                  <div className="field">
                    <label htmlFor="pw-new">{c.newPassword}</label>
                    <input id="pw-new" type="password" dir="ltr" required minLength={10} autoComplete="new-password" value={newPw} onChange={(e) => setNewPw(e.target.value)} />
                    <span className="field-hint">{c.passwordHint}</span>
                  </div>
                  <div className="field">
                    <label htmlFor="pw-conf">{c.confirmPassword}</label>
                    <input id="pw-conf" type="password" dir="ltr" required minLength={10} autoComplete="new-password" value={confirmPw} onChange={(e) => setConfirmPw(e.target.value)} />
                  </div>
                  <button type="submit" className="button button-sm" disabled={actionBusy}>{c.changePasswordBtn}</button>
                </form>
              </div>
            ) : null}
          </>
        )}
      </main>
      <Footer lang={lang} />
    </>
  );
}
