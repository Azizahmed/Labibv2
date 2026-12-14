import { useState, type ReactNode } from 'react';
import { Check, ChevronDown, ExternalLink, Wifi } from '../../components/ui/icons';
import { Badge, Button, Icon, cn } from '../../components/ui';
import { native } from '../../lib/native';
import { IS_MAC, PLATFORM } from '../../lib/platform'; // LABIB: the machine's words from settingsWords
import { useStore } from '../../lib/store';
import { TailscaleMark } from './brandLogos';
import { keepAwakeTitle, settingAnchorId } from './nav';
// LABIB: the guide in the interface's language (labib.set.ts.*, العربية 6)
import { here, rich, st, thisMachineCap, titleWords } from './settingsWords';

const DOWNLOAD = 'https://tailscale.com/download';

export function GuideStep({ n, title, done, children }: { n: number; title: ReactNode; done?: boolean; children?: ReactNode }) {
  return (
    <li className="flex gap-3">
      <span
        className={cn(
          'mt-px flex size-5 shrink-0 items-center justify-center rounded-full text-[11px] font-medium tabular-nums',
          done ? 'bg-success-soft text-success' : 'bg-surface-2 text-fg-2 shadow-[inset_0_0_0_.5px_var(--ab-hairline)]',
        )}
        aria-hidden
      >
        {done ? <Icon icon={Check} size={12} /> : n}
      </span>
      <div className="min-w-0 flex-1 space-y-1">
        <div className="flex flex-wrap items-center gap-2 text-copy font-medium text-fg">
          {title}
          {done ? <Badge tone="success">{st('done') /* LABIB: in the interface's language */}</Badge> : null}
        </div>
        <div className="text-ui leading-relaxed text-muted">{children}</div>
      </div>
    </li>
  );
}
const Step = GuideStep;

/** The steps themselves: this computer's own Tailscale status ticks off what's already done. */
export function TailscaleGuideSteps({ onPair }: { onPair?: () => void }) {
  const ts = useStore((s) => s.system?.tailscale);
  const signedIn = !!ts?.loginName || !!ts?.running;
  return (
    <div className="space-y-4">
      <ol className="space-y-3.5">
        {/* LABIB: the steps in the interface's language; names, addresses and commands kept whole */}
        <Step n={1} title={st('ts.install', here())} done={ts?.installed}>
          {st(IS_MAC ? 'ts.freeMac' : 'ts.free')}
          {!ts?.installed ? (
            <div className="mt-1.5">
              {/* LABIB: in the interface's language (العربية 6) */}
              <Button size="xs" variant="secondary" icon={ExternalLink} onClick={() => void native().openExternal(DOWNLOAD)}>{st('getTailscale')}</Button>
            </div>
          ) : null}
        </Step>
        {/* LABIB: in the interface's language (العربية 6) */}
        <Step n={2} title={st('ts.signIn', here())} done={signedIn}>
          {rich('ts.click', { where: IS_MAC ? st('ts.menuBar') : PLATFORM === 'win32' ? st('ts.tray') : rich('ts.trayLinux', { cmd: <bdi className="font-mono">tailscale up</bdi> }) })}
          {ts?.loginName ? <> {rich('ts.signedInAs', { name: <bdi className="selectable font-mono text-fg-2">{ts.loginName}</bdi> })}</> : null}
        </Step>
        {/* LABIB: in the interface's language (العربية 6) */}
        <Step n={3} title={st('ts.phone')}>
          {rich('ts.phoneBody', { same: <span className="text-fg-2">{st('ts.sameAccount')}</span> }, here())}
        </Step>
        {/* LABIB: in the interface's language (العربية 6) */}
        <Step n={4} title={st('ts.on')} done={ts?.running}>
          {st('ts.onBody')}
          {ts?.running && ts.dnsName ? <> {rich('ts.dns', { dns: <bdi className="selectable font-mono text-fg-2">{ts.dnsName}</bdi> }, { computer: thisMachineCap() })}</> : null}
        </Step>
        {/* LABIB: in the interface's language (العربية 6) */}
        <Step n={5} title={st('ts.pair')}>
          {onPair ? (
            // LABIB: in the interface's language (العربية 6)
            rich('ts.pairScan', { pair: <button type="button" className="text-fg-2 underline decoration-[var(--ab-hairline)] underline-offset-2 hover:text-fg" onClick={onPair}>{st('pairPhone')}</button> })
          ) : st('ts.scan')}{' '}
          {st('ts.carries')}
        </Step>
      </ol>

      <div className="flex items-start gap-2.5 rounded-card bg-surface-2 px-3.5 py-2.5 text-ui leading-snug text-fg-2 shadow-[inset_0_0_0_.5px_var(--ab-hairline)]">
        <Icon icon={Wifi} size={15} className="mt-px shrink-0 text-muted" />
        {/* LABIB: in the interface's language; the list's bullets on the side it starts */}
        <span>{st('ts.wifi', here())}</span>
      </div>

      <div className="space-y-1.5">
        {/* LABIB: in the interface's language (العربية 6) */}
        <div className="text-note font-medium text-muted">{st('ts.stuck')}</div>
        <ul className="list-disc space-y-1 ps-4 text-ui leading-relaxed text-muted marker:text-muted/60">
          <li>{st('ts.tip.connected')}</li>
          <li>{st('ts.tip.awake', { computer: thisMachineCap(), keepAwake: keepAwakeTitle() })}</li>
          <li>{st('ts.tip.away', here())}</li>
          <li>{st('ts.tip.guest')}</li>
          <li>{st('ts.tip.again', here())}</li>
        </ul>
      </div>
    </div>
  );
}

/** "How to set up Tailscale": a disclosure that opens the step-by-step guide in place. */
export function TailscaleGuide({ className, defaultOpen = false, onPair, compact }: {
  className?: string; defaultOpen?: boolean; onPair?: () => void;
  /** a quiet link-style toggle (inside the pairing view) instead of a settings row */
  compact?: boolean;
}) {
  const [open, setOpen] = useState(defaultOpen);
  if (compact) {
    return (
      <div className={cn('w-full', className)}>
        <button
          type="button"
          aria-expanded={open}
          className="mx-auto flex items-center gap-1 text-ui text-fg-2 underline decoration-[var(--ab-hairline)] underline-offset-2 hover:text-fg"
          onClick={() => setOpen((v) => !v)}
        >
          {titleWords('How to set up Tailscale') /* LABIB: in the interface's language */}
          <Icon icon={ChevronDown} size={13} className={cn('transition-transform duration-200', open && 'rotate-180')} />
        </button>
        {open ? <div className="mt-3 squircle rounded-[14px] bg-surface-2 p-3.5 text-start"><TailscaleGuideSteps onPair={onPair} /></div> : null /* LABIB: text-start */}
      </div>
    );
  }
  return (
    <div id={settingAnchorId('How to set up Tailscale')} className={cn('scroll-mt-24', className)}>
      {/* LABIB: in the interface's language, laid out on logical sides */}
      <button type="button" aria-expanded={open} className="flex w-full items-center gap-3 px-3 py-2.5 text-start" onClick={() => setOpen((v) => !v)}>
        <TailscaleMark />
        <div className="min-w-0 flex-1">
          {/* LABIB: in the interface's language (العربية 6) */}
          <div className="text-copy font-medium text-fg">{titleWords('How to set up Tailscale')}</div>
          <div className="text-copy text-muted">{st('ts.reach', here())}</div>
        </div>
        <Icon icon={ChevronDown} size={16} className={cn('shrink-0 text-muted transition-transform duration-200', open && 'rotate-180')} />
      </button>
      {/* LABIB: in the interface's language (العربية 6) */}
      {open ? <div className="px-3 pt-1 pb-4 ps-[60px]"><TailscaleGuideSteps onPair={onPair} /></div> : null}
    </div>
  );
}
