'use client';
import { useState } from 'react';
import { apiFetch } from '@/lib/api';
import type { Lang } from '@/lib/strings';

export function OtpPasswordReset({
  lang,
  defaultEmail = '',
  onDone,
  onCancel,
}: {
  lang: Lang;
  defaultEmail?: string;
  onDone: (email: string) => void;
  onCancel: () => void;
}) {
  const ar = lang === 'ar';
  const [email, setEmail] = useState(defaultEmail);
  const [step, setStep] = useState<'email' | 'verify'>('email');
  const [code, setCode] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');

  const requestCode = async (e: React.FormEvent) => {
    e.preventDefault();
    setErr('');
    setBusy(true);
    try {
      await apiFetch('/v1/auth/otp/request', { body: { identifier: email.trim() } });
      setStep('verify');
    } catch (x) {
      setErr(x instanceof Error ? x.message : String(x));
    } finally {
      setBusy(false);
    }
  };

  const resetPw = async (e: React.FormEvent) => {
    e.preventDefault();
    setErr('');
    setBusy(true);
    try {
      await apiFetch('/v1/auth/otp/reset-password', {
        body: { email: email.trim(), code: code.trim(), newPassword },
      });
      onDone(email.trim());
    } catch (x) {
      setErr(x instanceof Error ? x.message : String(x));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div>
      <h2 style={{ fontSize: 22, marginBottom: 6 }}>
        {ar ? 'إعادة تعيين كلمة المرور برمز التحقق' : 'Reset password with 6-digit code'}
      </h2>
      <p className="field-hint" style={{ marginBottom: 16 }}>
        {step === 'email'
          ? (ar
            ? 'أدخل بريدك الإلكتروني لإرسال رمز تحقق من 6 أرقام (في وضع التطوير يظهر الرمز فورًا في CranL › labib-api › Logs).'
            : 'Enter your email to request a 6-digit code (in dev mode, the code appears immediately in CranL › labib-api › Logs).')
          : (ar
            ? 'افتح CranL › Labib › labib-api › Logs وانسخ رمز التحقق المكوّن من 6 أرقام ثم اختر كلمة مرور جديدة (10 أحرف على الأقل).'
            : 'Open CranL › Labib › labib-api › Logs, copy the 6-digit code, and set a new password (10+ characters).')}
      </p>
      {err ? <div className="alert alert-err" role="alert">{err}</div> : null}

      {step === 'email' ? (
        <form onSubmit={(e) => void requestCode(e)}>
          <div className="field">
            <label htmlFor="rst-email">{ar ? 'البريد الإلكتروني' : 'Email address'}</label>
            <input id="rst-email" type="email" dir="ltr" required value={email} onChange={(e) => setEmail(e.target.value)} />
          </div>
          <div style={{ display: 'flex', gap: 8 }}>
            <button type="submit" className="button" style={{ flex: 1 }} disabled={busy}>
              {ar ? 'أرسل رمز التحقق' : 'Send 6-digit code'}
            </button>
            <button type="button" className="button button-outline" onClick={onCancel}>
              {ar ? 'رجوع' : 'Back'}
            </button>
          </div>
        </form>
      ) : (
        <form onSubmit={(e) => void resetPw(e)}>
          <div className="field">
            <label htmlFor="rst-code">{ar ? 'رمز التحقق (6 أرقام)' : 'Verification code (6 digits)'}</label>
            <input id="rst-code" inputMode="numeric" dir="ltr" required maxLength={6} pattern="[0-9]{6}" autoFocus value={code} onChange={(e) => setCode(e.target.value)} />
          </div>
          <div className="field">
            <label htmlFor="rst-pw">{ar ? 'كلمة المرور الجديدة' : 'New password'}</label>
            <input id="rst-pw" type="password" dir="ltr" required minLength={10} autoComplete="new-password" value={newPassword} onChange={(e) => setNewPassword(e.target.value)} />
            <span className="field-hint">{ar ? '10 أحرف على الأقل.' : 'At least 10 characters.'}</span>
          </div>
          <div style={{ display: 'flex', gap: 8 }}>
            <button type="submit" className="button" style={{ flex: 1 }} disabled={busy}>
              {ar ? 'حفظ كلمة المرور الجديدة' : 'Save new password'}
            </button>
            <button type="button" className="button button-outline" onClick={() => setStep('email')}>
              {ar ? 'رجوع' : 'Back'}
            </button>
          </div>
        </form>
      )}
    </div>
  );
}
