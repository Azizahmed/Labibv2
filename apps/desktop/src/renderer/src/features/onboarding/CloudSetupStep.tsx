import { useEffect, useRef, type ReactNode } from 'react';
import { motion } from 'motion/react';
// LABIB: setup in the window's language (labib.setup.*)
import { iso, machinePhrase } from '@labib/ui/onboarding';
import { useT } from '../../lib/i18n';
import { trialTerms } from './ComputerStep';
import { MIRROR_ARROW } from './StepShell';
import { ArrowRight, Check, Cloud, ExternalLink, type IconComponent } from '../../components/ui/icons';
import { Button, Icon, Spinner } from '../../components/ui';
import { MACHINE } from '../../lib/platform';
import { buyCloud, loadCloud, signInToCloud, useCloud } from '../cloud/cloudAccount';
import type { PlanPick } from './PlansStep';
import type { CloudStage } from './setupFlow';
import { StepShell } from './StepShell';

/** how often the account is read while the browser has the sign-in or the checkout, or the computer is being made */
const WATCH_MS = 4000;
/** a computer that turned ready while this screen waited opens by itself, after a moment to read that it is */
const OPEN_AFTER_MS = 1100;

function Mark({ icon, tone = 'accent', spin }: { icon?: IconComponent; tone?: 'accent' | 'success' | 'quiet'; spin?: boolean }) {
  const look = tone === 'success' ? 'bg-success-soft text-success' : tone === 'quiet' ? 'bg-surface-3 text-fg-2' : 'bg-accent-soft text-accent';
  return (
    <motion.span
      initial={{ opacity: 0, scale: 0.92 }} animate={{ opacity: 1, scale: 1 }} transition={{ duration: 0.4, ease: [0.25, 1, 0.5, 1] }}
      className={`ab-pill mb-6 flex size-16 items-center justify-center rounded-[20px] ${look}`}
    >
      {spin ? <Spinner size={24} /> : icon ? <Icon icon={icon} size={28} /> : null}
    </motion.span>
  );
}

interface Screen { mark: ReactNode; title: string; body: ReactNode; note?: string; primary?: ReactNode; second?: ReactNode; /** a quiet link under the note: the way on with this computer, where the footer's buttons are taken */ quiet?: boolean }

/**
 * Setup's cloud path after a plan is picked: the browser has the sign-in, then the checkout, then the computer is
 * made and opened. One screen that says where things stand and moves on by itself as the account changes (the Mac's
 * `cloudAccount.updated`, plus a read every few seconds while it waits), with the way to open the browser's page
 * again and, always, the way on with this computer instead.
 */
export function CloudSetupStep({ stage, pick, trialDays, offerNote, opening, onOpen, onPlans, onOwn, onBack }: {
  stage: CloudStage;
  /** the plan picked on the screen before (none after a relaunch, or for someone who came to sign in) */
  pick: PlanPick | null;
  trialDays: number;
  /** LABIB: the picked plan starts under an offer: what it costs, for how long, and the price after (said before paying) */
  offerNote?: string;
  opening: boolean;
  onOpen: (team?: string) => void;
  onPlans: () => void;
  onOwn: () => void;
  onBack: () => void;
}) {
  const busy = useCloud((s) => s.busy);
  const t = useT(); // LABIB
  const waiting = stage.kind === 'loading' || stage.kind === 'sign-in' || stage.kind === 'making' || (stage.kind === 'plans' && !!pick);
  useEffect(() => {
    if (!waiting) return;
    const t = setInterval(() => { if (document.visibilityState === 'visible') void loadCloud(true); }, WATCH_MS);
    return () => clearInterval(t);
  }, [waiting]);

  // it turned ready while this screen was waiting for it: open it
  const waited = useRef(false);
  if (stage.kind === 'making' || (stage.kind === 'plans' && pick)) waited.current = true;
  const ready = stage.kind === 'ready' ? stage : null;
  useEffect(() => {
    if (!ready || !waited.current) return;
    const t = setTimeout(() => onOpen(ready.team), OPEN_AFTER_MS);
    return () => clearTimeout(t);
    // `onOpen` is the caller's latest; the computer is what this follows
  }, [ready?.team, ready?.name]);

  const own = t('labib.setup.useOwn', { machine: machinePhrase('this', MACHINE) });
  const thisOne = machinePhrase('this', MACHINE);
  const useOwn = <Button size="lg" variant="ghost" onClick={onOwn}>{own}</Button>;
  const screen = ((): Screen => {
    switch (stage.kind) {
      case 'loading':
        return { mark: <Mark spin />, title: t('labib.setup.cloud.loading'), body: t('labib.setup.cloud.loadingLine'), second: useOwn };
      case 'sign-in':
        return {
          mark: <Mark icon={ExternalLink} />,
          title: t('labib.setup.cloud.signIn'),
          body: t('labib.setup.cloud.signInLine'),
          primary: <Button size="lg" variant="primary" loading={!!busy.signIn} onClick={() => void signInToCloud()}>{t('labib.setup.cloud.signInAgain')}</Button>,
          second: useOwn,
        };
      case 'plans':
        return pick ? {
          mark: <Mark icon={ExternalLink} />,
          title: t('labib.setup.cloud.checkout'),
          body: t('labib.setup.cloud.checkoutLine'),
          note: [trialTerms(trialDays), offerNote].filter(Boolean).join(' '), // LABIB: and the offer's price, months and later price
          primary: <Button size="lg" variant="primary" loading={!!busy.checkout} onClick={() => void buyCloud(pick.plan, pick.interval, pick.members, pick.company)}>{t('labib.setup.cloud.checkoutAgain')}</Button>,
          second: <Button size="lg" variant="ghost" onClick={onPlans}>{t('labib.setup.cloud.otherPlan')}</Button>,
          quiet: true,
        } : {
          mark: <Mark icon={Cloud} tone="quiet" />,
          title: t('labib.setup.cloud.none'),
          body: t(stage.invites.length ? 'labib.setup.cloud.noneInvited' : 'labib.setup.cloud.noneLine'),
          primary: <Button size="lg" variant="primary" iconRight={ArrowRight} onClick={onPlans} className={MIRROR_ARROW} autoFocus>{t('labib.setup.seePlans')}</Button>,
          second: useOwn,
        };
      case 'making':
        return {
          mark: <Mark spin />,
          title: t('labib.setup.cloud.making'),
          // the backend's progress line ("Starting Labib…", Arabic by its words in phaseWords), else how long it takes
          body: stage.line || t('labib.setup.cloud.makingLine'),
          note: t('labib.setup.cloud.makingNote', { machine: thisOne }),
          // paid for and on its way: this computer is as well, not instead
          second: <Button size="lg" variant="ghost" onClick={onOwn}>{t('labib.setup.cloud.meanwhile', { machine: thisOne })}</Button>,
        };
      case 'ready':
        return {
          mark: <Mark icon={Check} tone="success" />,
          title: t('labib.setup.cloud.ready', { name: iso(stage.name) }),
          body: t('labib.setup.cloud.readyLine', { machine: thisOne }),
          primary: <Button size="lg" variant="primary" iconRight={ArrowRight} loading={opening} onClick={() => onOpen(stage.team)} className={MIRROR_ARROW} autoFocus>{t('labib.setup.cloud.openIt')}</Button>,
        };
      case 'held': {
        return {
          mark: <Mark icon={Cloud} tone="quiet" />,
          // Billing's own words for the phase (cloudView `phaseWords`, Arabic with its dates)
          title: stage.label,
          body: stage.line,
          note: t('labib.setup.cloud.heldNote'),
          primary: <Button size="lg" variant="primary" iconRight={ArrowRight} onClick={onOwn} className={MIRROR_ARROW} autoFocus>{t('labib.setup.cloud.forNow', { machine: thisOne })}</Button>,
        };
      }
      case 'sold-out':
        return {
          mark: <Mark icon={Cloud} tone="quiet" />,
          title: t('labib.setup.cloud.soldOut'),
          body: t('labib.setup.cloud.soldOutLine'),
          primary: <Button size="lg" variant="primary" iconRight={ArrowRight} onClick={onOwn} className={MIRROR_ARROW} autoFocus>{t('labib.setup.cloud.setUp', { machine: thisOne })}</Button>,
        };
    }
  })();

  return (
    <StepShell
      hero={screen.mark}
      title={screen.title}
      body={screen.body}
      width="sm"
      onBack={opening ? undefined : onBack}
      actions={<>{screen.second}{screen.primary}</>}
    >
      {screen.note ? <p className="text-center text-ui leading-relaxed text-balance text-muted">{screen.note}</p> : null}
      {screen.quiet ? (
        <button type="button" onClick={onOwn} className="ab-pill squircle no-drag mx-auto mt-3 block rounded-control-sm px-3 py-1.5 text-ui text-muted hover:text-fg focus-visible:outline-none focus-visible:shadow-[0_0_0_2px_var(--ab-ring)]">
          {own}
        </button>
      ) : null}
    </StepShell>
  );
}
