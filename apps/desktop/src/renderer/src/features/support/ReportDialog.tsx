/**
 * LABIB: report a problem from the app (labib/server ops: `/support/reports`). It goes to Labib's own support under the
 * person's account; what it says about the app is shown first, and left out if they switch it off. Signed out there is
 * no account to answer, so it is an email.
 */
import { useEffect, useState } from 'react';
import { getLocale, t } from '@appubot/chat-core';
import { CLOUD_REPORT_KINDS, type CloudReportKind } from '@appubot/protocol';
import { iso } from '@labib/ui/accountPages';
import { appFacts } from '@labib/ui/support';
import { Button, Dialog, FIELD_HINT, Field, Select, Switch, Textarea } from '../../components/ui';
import { errorMessage } from '../../lib/gateway';
import { native } from '../../lib/native';
import { IS_WEB, PLATFORM } from '../../lib/platform';
import { getState, useStore } from '../../lib/store';
import { cloudCall, useCloud } from '../cloud/cloudAccount';
import { SUPPORT_EMAIL, emailSupport } from './support';

const SYSTEM: Record<string, string> = { darwin: 'Mac', win32: 'Windows', linux: 'Linux' };

/** the app as it is now, in the lines that go with the report */
function factsNow(): string {
  const s = getState();
  return appFacts({
    version: native().version, system: SYSTEM[PLATFORM] ?? PLATFORM, web: IS_WEB, language: getLocale(),
    cloud: s.system?.cloud ? { version: s.system.version } : undefined,
    engines: s.providers.filter((p) => p.enabled && p.installed).map((p) => ({ name: p.name, ready: p.authStatus === 'authenticated' })),
    agents: s.bots.length, paused: !!s.settings?.agentsPaused,
  });
}

function ReportForm({ onClose }: { onClose: () => void }) {
  const [kind, setKind] = useState<CloudReportKind>('problem');
  const [text, setText] = useState('');
  const [withApp, setWithApp] = useState(true);
  const [facts] = useState(factsNow);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState<string | null>(null);
  const [sent, setSent] = useState<string | null>(null);
  if (sent) {
    return (
      <div className="flex flex-col items-start gap-4 pb-1">
        <p role="status" className="text-copy leading-normal text-fg">{t('labib.report.sent', { ref: iso(sent) })}</p>
        <Button size="sm" variant="primary" onClick={onClose} data-autofocus="">{t('common.done')}</Button>
      </div>
    );
  }
  const send = async (): Promise<void> => {
    if (busy || !text.trim()) return;
    setBusy(true);
    setFailed(null);
    try { setSent((await cloudCall('cloudAccount.report', { category: kind, text: text.trim(), ...(withApp ? { app: facts } : {}) }, { timeoutMs: 40_000 })).ref); }
    catch (e) { setFailed(errorMessage(e)); } finally { setBusy(false); }
  };
  return (
    <form className="flex flex-col gap-4 pb-1" onSubmit={(e) => { e.preventDefault(); void send(); }}>
      <Field label={t('labib.report.kind')}>
        <Select value={kind} onChange={(e) => setKind(e.target.value as CloudReportKind)}>
          {CLOUD_REPORT_KINDS.map((k) => <option key={k} value={k}>{t(`labib.report.kind.${k}`)}</option>)}
        </Select>
      </Field>
      <Field label={t('labib.report.text')}>
        <Textarea minRows={5} maxLength={5000} autoFocus dir="auto" value={text} onChange={(e) => setText(e.target.value)} />
      </Field>
      <p className={FIELD_HINT}>{t('labib.report.hint')}</p>
      <div className="flex flex-col gap-2">
        <div className="flex items-center justify-between gap-4">
          <span className="text-copy text-fg">{t('labib.report.app')}</span>
          <Switch checked={withApp} onChange={setWithApp} label={t('labib.report.app')} />
        </div>
        {withApp ? <pre dir="ltr" className="selectable rounded-control-lg bg-surface-2 px-3 py-2.5 text-start font-mono text-note leading-relaxed whitespace-pre-wrap text-fg-2">{facts}</pre> : null}
      </div>
      {failed ? <p role="alert" className="text-note leading-normal text-danger">{failed}</p> : null}
      <div className="flex flex-wrap items-center gap-2">
        <Button type="submit" size="sm" variant="primary" loading={busy} disabled={!text.trim()}>{t('labib.report.send')}</Button>
        <Button size="sm" variant="ghost" onClick={emailSupport}>{t('labib.report.byEmail')}</Button>
      </div>
    </form>
  );
}

export function ReportDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const signedIn = useCloud((s) => !!s.view?.signedIn);
  const shown = useStore((s) => s.modal?.kind === 'report');
  // signed out (here, or while it was open): nobody to answer to
  useEffect(() => { if (open && shown && !signedIn) onClose(); }, [open, shown, signedIn, onClose]);
  return (
    <Dialog open={open && signedIn} onClose={onClose} title={t('labib.report.title')} description={t('labib.report.lead', { email: iso(SUPPORT_EMAIL) })}>
      {open ? <ReportForm onClose={onClose} /> : null}
    </Dialog>
  );
}
