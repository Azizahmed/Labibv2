import { useEffect, type ReactNode } from 'react';
import { motion } from 'motion/react';
import { ArrowRight, Check, RefreshCw, ShieldCheck, Smartphone } from '../../components/ui/icons';
import { Button, Card, Icon, Spinner, cn } from '../../components/ui';
import { PhoneAppCodes } from '../settings/PhoneApps';
import { MACHINE } from '../../lib/platform';
import { useStore } from '../../lib/store';
// LABIB: #14 (Jadawel 1171): pairing a phone
import { useT } from '../../lib/i18n'; // LABIB
import { countdown, usePairingSession } from '../settings/PairingView';
import { PairSignIn } from '../settings/PairSignIn';
import { loadSystemInfo } from '../settings/TailscaleSettingRow';
import { MIRROR_ARROW, StepShell } from './StepShell';
import { machinePhrase } from '@labib/ui/onboarding'; // LABIB: setup in the window's language (labib.setup.pair.*)

/**
 * Pair a phone: the pairing QR big, the code under it, and three plain steps (get the app, tap Pair, scan). Later
 * goes on without; Settings › Devices pairs any time. Once a phone pairs, the code turns into a check.
 */
export function PairStep({ onNext, onBack }: { onNext: () => void; onBack: () => void }) {
  // LABIB: #14 (Jadawel 1171): pairing a phone
  const { pairing, qr, loading, regenerate, remaining, expired, connected, needsSignIn, remote } = usePairingSession();
  const t = useT(); // LABIB
  const tailscale = useStore((s) => s.system?.tailscale);
  const systemLoaded = useStore((s) => !!s.system);
  useEffect(() => { if (!systemLoaded) void loadSystemInfo(); }, [systemLoaded]);
  const code = pairing?.code ?? '';

  const reach = remote ? t('labib.pair.cloud.reach') // LABIB: a cloud computer
    : pairing?.connectId ? t('labib.setup.pair.e2e')
    : tailscale?.running ? t('labib.setup.pair.tailscale')
      : t('labib.setup.pair.wifi', { machine: machinePhrase('this', MACHINE) });

  return (
    <StepShell
      title={t('labib.setup.pair.title')}
      body={t('labib.setup.pair.body')}
      onBack={onBack}
      note={connected ? undefined : t('labib.setup.pair.note')}
      actions={connected
        ? <Button size="lg" variant="primary" iconRight={ArrowRight} onClick={onNext} className={MIRROR_ARROW} autoFocus>{t('labib.setup.continue')}</Button>
        : <Button size="lg" variant="secondary" onClick={onNext}>{t('labib.setup.later')}</Button>}
    >
      {needsSignIn ? <PairSignIn className="mx-auto max-w-[560px] text-start" /> : (
      <div className="mx-auto grid max-w-[680px] grid-cols-1 items-center gap-10 min-[760px]:grid-cols-[272px_minmax(0,1fr)]">
        {/* the code */}
        <Card className="!rounded-[22px] mx-auto flex w-[272px] flex-col items-center px-5 pt-5 pb-4">
          {connected ? (
            <motion.div
              className="flex h-[232px] w-[232px] flex-col items-center justify-center gap-3 text-center"
              initial={{ opacity: 0, scale: 0.96 }} animate={{ opacity: 1, scale: 1 }} transition={{ duration: 0.4, ease: [0.25, 1, 0.5, 1] }}
            >
              <span className="flex size-16 items-center justify-center rounded-full bg-success text-white"><Icon icon={Check} size={30} strokeWidth={2.4} /></span>
              <div>
                <div className="text-lead font-medium text-fg">{t('labib.setup.pair.paired')}</div>
                <div className="mt-0.5 flex items-center justify-center gap-1.5 text-ui text-muted"><Icon icon={Smartphone} size={14} />{connected.name}</div>
              </div>
            </motion.div>
          ) : (
            <div className="relative flex size-[232px] items-center justify-center rounded-[14px] bg-white p-2 shadow-[0_0_0_.5px_rgba(0,0,0,.12)]">
              {qr && pairing ? (
                <img src={qr} alt={t('labib.setup.pair.qr')} width={216} height={216} draggable={false} className={cn('size-[216px] transition-[filter,opacity] duration-200', expired && 'opacity-20 blur-[3px]')} />
              ) : (
                <Spinner size={20} className="text-[#999]" />
              )}
              {expired ? (
                <div className="absolute inset-0 flex flex-col items-center justify-center gap-2">
                  <span className="text-ui font-medium text-[#3d3d3d]">{t('labib.setup.pair.expired')}</span>
                  <Button size="sm" variant="primary" icon={RefreshCw} loading={loading} onClick={() => void regenerate()} className="!bg-[#0d0d0d] !text-white">{t('labib.setup.pair.newCode')}</Button>
                </div>
              ) : null}
            </div>
          )}
          <div className="mt-3.5 flex h-5 items-center gap-1.5 text-note text-muted">
            {connected ? <span>{t('labib.setup.pair.reachNow')}</span>
              : pairing && !expired ? (
                <>
                  {/* LABIB: #14 (Jadawel 1171): pairing a phone */}
                  {/* LABIB: the code and the time left read left to right in Arabic too: "123 456" would otherwise show as "456 123" */}
                  {remote ? null : <><span dir="ltr" className="selectable font-mono text-copy font-medium tracking-[.12em] text-fg" aria-label={t('labib.setup.pair.code', { code })}>{code.slice(0, 3)} {code.slice(3)}</span>
                  <span aria-hidden>·</span></>}
                  <span dir="ltr" className="tabular-nums">{countdown(remaining)}</span>
                </>
              ) : !pairing && !loading ? (
                <button type="button" onClick={() => void regenerate()} className="underline underline-offset-2 hover:text-fg">{t('labib.setup.pair.make')}</button>
              ) : expired ? <span>{t('labib.setup.pair.used')}</span> : <span>{t('labib.setup.pair.making')}</span>}
          </div>
        </Card>

        {/* how */}
        <div className="flex flex-col">
          <ol className="flex flex-col gap-5">
            <Step n={1} done={!!connected} title={t('labib.setup.pair.get')}>
              <div className="mt-0.5 text-ui text-muted">{t('labib.setup.pair.point')}</div>
              <PhoneAppCodes size={72} className="mt-2 justify-start" />
            </Step>
            <Step n={2} done={!!connected} title={<OpenAndTap />} />
            <Step n={3} done={!!connected} title={t('labib.setup.pair.scan')}>
              {/* LABIB: #14 (Jadawel 1171): pairing a phone */}
              {remote ? null : <div className="mt-0.5 text-ui text-muted">{t('labib.setup.pair.digits')}</div>}
            </Step>
          </ol>
          <div className="mt-7 flex items-start gap-2 text-note leading-snug text-muted">
            <Icon icon={ShieldCheck} size={15} className="mt-px shrink-0 text-success" />
            <span>{reach}</span>
          </div>
        </div>
      </div>
      )}
    </StepShell>
  );
}

/** LABIB: "Open it and tap **Pair**", the button's name in bold where each language puts it */
function OpenAndTap() {
  const t = useT();
  const word = t('labib.setup.pair.pairWord');
  const [before, after = ''] = t('labib.setup.pair.tap', { pair: '§' }).split('§');
  return <>{before}<b className="font-semibold">{word}</b>{after}</>;
}

function Step({ n, title, done, children }: { n: number; title: ReactNode; done: boolean; children?: ReactNode }) {
  return (
    <li className="flex items-start gap-3.5">
      <span className={cn('flex size-[26px] shrink-0 items-center justify-center rounded-full text-ui font-semibold tabular-nums transition-colors', done ? 'bg-success text-white' : 'bg-surface-2 text-fg')}>
        {done ? <Icon icon={Check} size={13} strokeWidth={2.6} /> : n}
      </span>
      <div className="min-w-0 pt-[3px]">
        <div className="text-lead leading-snug text-fg">{title}</div>
        {children}
      </div>
    </li>
  );
}
