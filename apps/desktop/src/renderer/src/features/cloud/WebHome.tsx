/**
 * LABIB: the web version's front (docs/HOME-DESIGN.md, "The web"): the window on a cloud computer, or what a signed-in
 * person sees while there is none to open: the plans, a plan that stopped, Labib on their computer (webRules.ts).
 */
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { create } from 'zustand';
import { CLOUD_ENDED_KEEP_DAYS, CLOUD_KEEP_DAYS, getLocale } from '@appubot/chat-core';
import { dateWords, keepDaysWords } from '@labib/ui/accountPages';
import { iso } from '@labib/ui/appWords';
import { sitePage } from '@labib/ui/chatWordsCore';
import { setChatsPanelOpen } from '@labib/ui/rail';
import { FrontButton, FrontGround, WebFront } from '@labib/ui/webFront';
import { PAIRED_DEVICES_MAX, type CloudAccountView, type CloudInterval, type CloudPlanId } from '@appubot/protocol';
import { Button, Logo } from '../../components/ui';
import { t } from '../../lib/i18n';
import { native } from '../../lib/native';
import { pushToast, useStore } from '../../lib/store';
import { useHeldFor } from '../../lib/connectionQuiet';
import { emailSupport } from '../support/support';
import { buyCloud, forgetCloudLink, loadCloud, signOutOfCloud, useCloud } from './cloudAccount';
import { switchComputer, useCloudLink } from './cloudClient';
import { cloudPhase, teamAsView, type CloudPhase } from './cloudView';
import { InviteCard } from './CloudTeams';
import { PlanCards, usePlanChoice } from './Paywall';
import { comingUp, webScreen, type WebScreen } from './webRules';

const downloadPage = (): string => sitePage(getLocale(), 'download');
const download = (): void => { void native().openExternal(downloadPage()); };

/** what the payment page sent the browser back with, read once; the address is then cleaned */
function takeCheckout(): 'success' | 'confirming' | 'failure' | null {
  const url = new URL(location.href);
  const came = url.searchParams.get('checkout');
  if (came === null) return null;
  const confirming = url.searchParams.get('confirming') === '1';
  url.searchParams.delete('checkout');
  url.searchParams.delete('confirming');
  history.replaceState(null, '', url);
  return came !== 'success' ? 'failure' : confirming ? 'confirming' : 'success';
}

const savedComputer = (): string | null => { try { return localStorage.getItem('appubot:lastComputer'); } catch { return null; } };
/** how long after a payment the screen says the computer is being set up, before the plans show again */
const PAID_WAIT_MS = 3 * 60_000;
/** the same while the payment service hasn't confirmed it: as long as its words say, and the backend asks about it meanwhile (labib/server billing.ts, `RETURN_LOOKS_MS`) */
const CONFIRM_WAIT_MS = 60 * 60_000;

export function WebHome({ children }: { children: ReactNode }) {
  const view = useCloud((s) => s.view);
  const computer = useCloudLink((s) => s.computer);
  const team = useCloudLink((s) => s.team);
  const switching = useCloudLink((s) => s.switching);
  const repairing = useCloudLink((s) => !!s.repairing);
  const [paid, setPaid] = useState<boolean | 'confirming'>(false);
  const [notNow, setNotNow] = useState(false);
  const screen = webScreen(view, { computer, team }, { saved: savedComputer(), paid, notNow });

  useEffect(() => {
    const came = takeCheckout();
    if (!came) return;
    if (came !== 'failure') { setPaid(came === 'success' || came); setTimeout(() => setPaid(false), came === 'success' ? PAID_WAIT_MS : CONFIRM_WAIT_MS); }
    // (still being confirmed: the page itself says so)
    if (came !== 'confirming') pushToast({ title: t(came === 'success' ? 'labib.web.paid' : 'labib.web.notPaid'), level: came === 'success' ? 'success' : 'error' });
    void loadCloud(true);
  }, []);

  // a computer being made is asked about more often than the window otherwise would
  const settingUp = screen.kind === 'setting-up' || screen.kind === 'confirming';
  useEffect(() => {
    if (!settingUp) return;
    const every = setInterval(() => { if (document.visibilityState === 'visible') void loadCloud(true); }, 10_000);
    return () => clearInterval(every);
  }, [settingUp]);

  // the window goes to the cloud computer by itself, once each time there is one to go to: a failure waits for the person
  // (not while a computer that dropped this browser is being paired with again: cloudClient `pairAgainOnce` reopens it)
  const target = screen.kind === 'open' && !repairing ? screen.team ?? '' : null;
  const tried = useRef<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const open = async (to: string) => {
    setDone(null);
    await switchComputer('cloud', to || undefined);
    setDone(to);
  };
  const onApp = screen.kind === 'app';
  useEffect(() => {
    if (onApp) { tried.current = null; return; }
    if (target === null || tried.current === target) return;
    tried.current = target;
    void open(target);
  }, [target, onApp]);

  // the window opens once the computer answers: until then (a sleeping one takes a minute or two) it is this page's to say
  const waiting = useComingUp(team);
  if (screen.kind === 'app') {
    if (!waiting) return <>{children}<NarrowWindow /><Disconnected team={team} /></>;
    return waiting === 'failed'
      ? <WebFront head={<Head view={view} />} pair="failed" title={t('labib.web.notOpened')} line={t('labib.web.notOpenedLine')} actions={<><Again onClick={() => location.reload()} /><Support /><FrontButton onClick={() => useSeen.setState({ look: true })}>{t('labib.web.moreFixes')}</FrontButton></>} />
      : <Opening view={view} waking={waiting === 'waking'} />;
  }
  return <Screen screen={screen} view={view} opening={repairing || (target !== null && (switching || done !== target))} onRetry={() => { if (target !== null) void open(target); }} onPlans={() => { setPaid(false); setNotNow(true); }} />;
}

/** before the window has started at all: the page's own first paint, with words (App.tsx) */
export function WebSplash({ error }: { error?: string }) {
  return error
    ? <WebFront eyes="closed" title={t('labib.web.cantStart')} line={t('labib.app.c.gatewayFailed', { error })} actions={<FrontButton main onClick={() => native().relaunch()}>{t('labib.web.tryAgain')}</FrontButton>} />
    : <WebFront live title={t('labib.web.starting')} />;
}

/** `up`: the computer answered in this tab, so its own drops are the window's to say; `look`: the person asked for the other fixes (CloudPane) */
const useSeen = create<{ up?: string; look: boolean }>()(() => ({ look: false }));
const ASLEEP: ReadonlySet<CloudPhase> = new Set(['asleep', 'waking', 'stopped']);
/** a sleeping computer is given this long before the page says it didn't open */
const WAKE_MS = 150_000;

function asleep(view: CloudAccountView | null, team?: string): boolean {
  if (!view) return false;
  const own = team ? view.teams?.find((x) => x.team.id === team) : undefined;
  return ASLEEP.has(cloudPhase(own ? teamAsView(view, own) : view));
}

/** what the page says while the cloud computer on screen hasn't answered yet; null: the window itself */
function useComingUp(team?: string): ReturnType<typeof comingUp> {
  const link = useCloudLink();
  const view = useCloud((s) => s.view);
  const seen = useSeen();
  const key = `cloud:${team ?? ''}`;
  const on = link.computer === 'cloud';
  const there = on && (link.ready || link.cached);
  const slept = useRef(false);
  if (asleep(view, team)) slept.current = true;
  const late = useHeldFor(on && !there), veryLate = useHeldFor(on && !there, WAKE_MS);
  useEffect(() => { if (there) useSeen.setState({ up: key, look: false }); }, [there, key]);
  return comingUp({ on, there: there || seen.up === key || seen.look, conn: link.conn, asleep: slept.current, late, veryLate });
}

function Head({ view }: { view: CloudAccountView | null }) {
  return (
    <>
      <Logo size={28} />
      {view?.account ? (
        <div className="flex min-w-0 items-center gap-1">
          <span dir="ltr" className="min-w-0 truncate text-ui text-muted max-sm:hidden">{view.account.email}</span>
          <Button size="sm" variant="ghost" onClick={() => window.open(`/account/plan?lang=${getLocale()}`, '_blank', 'noopener')}>{t('labib.web.account')}</Button>
          <Button size="sm" variant="ghost" onClick={() => void signOutOfCloud()}>{t('labib.web.signOut')}</Button>
        </div>
      ) : null}
    </>
  );
}

const Opening = ({ view, waking }: { view: CloudAccountView | null; waking?: boolean }) => (
  <WebFront live head={<Head view={view} />} pair={waking ? 'waking' : 'opening'} title={t(waking ? 'labib.web.waking' : 'labib.web.opening')} line={t(waking ? 'labib.web.wakingLine' : 'labib.web.openingLine')} />
);

/** a phone's browser: the list of agents beside the chat would leave the chat no room */
const NARROW = '(max-width: 720px)';

/** In a narrow window the list starts closed, and closes again once something in it is opened (the header's button brings it back). */
function NarrowWindow() {
  useEffect(() => {
    const narrow = matchMedia(NARROW);
    const close = () => { if (narrow.matches) setChatsPanelOpen(false); };
    // the row already open, pressed again: nothing in the store changes, and the person wants its chat
    const pressed = (e: MouseEvent) => { if (e.target instanceof Element && e.target.closest('.app-shell > aside nav button[aria-current]')) close(); };
    close();
    narrow.addEventListener('change', close);
    document.addEventListener('click', pressed);
    const unsubscribe = useStore.subscribe((s, was) => {
      if (s.selectedBotId !== was.selectedBotId || s.selectedGroupId !== was.selectedGroupId || s.selectedThreadId !== was.selectedThreadId) close();
    });
    return () => { narrow.removeEventListener('change', close); document.removeEventListener('click', pressed); unsubscribe(); };
  }, []);
  return null;
}

const Title = ({ children }: { children: ReactNode }) => <h1 className="lb-title text-[28px] font-medium tracking-display text-fg">{children}</h1>;
const Line = ({ children }: { children: ReactNode }) => <p className="max-w-[460px] text-copy leading-relaxed text-muted">{children}</p>;
const Support = () => <FrontButton onClick={emailSupport}>{t('labib.web.support')}</FrontButton>;
const Again = ({ onClick = () => void loadCloud(true) }: { onClick?: () => void }) => <FrontButton main onClick={onClick}>{t('labib.web.tryAgain')}</FrontButton>;

function Screen({ screen, view, opening, onRetry, onPlans }: { screen: Exclude<WebScreen, { kind: 'app' }>; view: CloudAccountView | null; opening: boolean; onRetry: () => void; /** the payment didn't go through, and the person knows */ onPlans: () => void }) {
  const head = <Head view={view} />;
  switch (screen.kind) {
    case 'wait': return <WebFront live head={head} title={t('labib.web.starting')} />;
    case 'error': return <WebFront head={head} eyes="closed" title={t('labib.web.cantRead')} line={view?.error} actions={<><Again /><Support /></>} />;
    case 'open': return opening ? <Opening view={view} waking={asleep(view, screen.team)} /> : <WebFront head={head} pair="failed" title={t('labib.web.notOpened')} line={t('labib.web.notOpenedLine')} actions={<><Again onClick={onRetry} /><Support /></>} />;
    case 'setting-up': return <WebFront live head={head} pair="setting-up" title={t('labib.web.settingUp')} line={t('labib.web.settingUpLine')} />;
    case 'confirming': return <WebFront live head={head} title={t('labib.web.confirming')} line={t('labib.web.confirmingLine')} actions={<><FrontButton onClick={onPlans}>{t('labib.web.seePlans')}</FrontButton><Support /></>} />;
    case 'on-computer': return (
      <WebFront head={head} title={screen.name ? t('labib.web.onNamed', { name: iso(screen.name) }) : t('labib.web.onComputer')} line={t('labib.web.onComputerLine')}
        actions={<FrontButton onClick={download}>{t('labib.web.download')}</FrontButton>} />
    );
    case 'suspended': return <WebFront head={head} pair="paused" title={t('labib.web.suspended')} line={t('labib.web.suspendedLine')} actions={<Support />} />;
    case 'failed': return <WebFront head={head} pair="failed" title={t('labib.web.failed')} line={t('labib.web.notOpenedLine')} actions={<><Again /><Support /></>} />;
    case 'stopped': return <Stopped screen={screen} view={view!} />;
    case 'invited': return (
      <FrontGround>
        <div className="mx-auto flex min-h-full w-full max-w-[640px] flex-col px-4 py-4">
          <header className="flex items-center justify-between gap-3">{head}</header>
          <main className="flex flex-1 flex-col items-center justify-center gap-6 py-8 text-center">
            <div className="flex flex-col items-center gap-2">
              <Title>{t('labib.web.invited')}</Title>
              <Line>{t('labib.web.invitedLine')}</Line>
            </div>
            <div className="flex w-full flex-col gap-2.5 text-start">{(view?.account?.invites ?? []).map((i) => <InviteCard key={i.id} invite={i} />)}</div>
            <FrontButton onClick={onPlans}>{t('labib.web.ownPlan')}</FrontButton>
          </main>
        </div>
      </FrontGround>
    );
    case 'plans': return (
      <FrontGround>
        <div className="mx-auto flex min-h-full w-full max-w-[1100px] flex-col px-4 py-4">
          <header className="flex items-center justify-between gap-3">{head}</header>
          <main className="flex flex-1 flex-col items-center justify-center gap-5 py-8 text-center">
            <div className="flex flex-col items-center gap-2">
              <Title>{t('labib.web.plans')}</Title>
              {screen.leftTeam ? <p role="status" className="max-w-[460px] rounded-card bg-surface-2 px-4 py-3 text-copy leading-relaxed text-fg">{t('labib.web.leftTeam')}</p> : null}
              <Line>{t(screen.onComputer ? 'labib.web.plansMoves' : 'labib.web.plansLine')}</Line>
            </div>
            <Plans view={view!} soldOut={screen.soldOut} />
            {screen.onComputer ? null : (
              <p className="text-copy text-muted">
                {t('labib.web.free')} <a className="text-fg underline underline-offset-4" href={downloadPage()} target="_blank" rel="noopener noreferrer">{t('labib.web.download')}</a>
              </p>
            )}
          </main>
        </div>
      </FrontGround>
    );
  }
}

/** a plan that ended or a payment that didn't go through: until when everything is kept, how it comes back, the plans again */
function Stopped({ screen, view }: { screen: Extract<WebScreen, { kind: 'stopped' }>; view: CloudAccountView }) {
  const hold = screen.why === 'hold';
  const title = hold ? t('labib.web.hold') : screen.planName ? t('labib.acct.ended.lead', { plan: iso(screen.planName) }) : t('labib.acct.ended.leadNoName');
  const kept = screen.until
    ? t('labib.web.keptUntil', { date: dateWords(screen.until) })
    : t('labib.web.keptFor', { days: keepDaysWords(hold ? CLOUD_KEEP_DAYS : CLOUD_ENDED_KEEP_DAYS) });
  // moved back already, moving back when their computer's Labib opens, coming to the first one they install it on, or taken from there by hand
  const where = screen.home === 'computer' ? 'labib.web.movedBack' : screen.home === 'cloud' ? 'labib.web.movesBack' : screen.comes ? 'labib.web.comesDown' : 'labib.web.takeIt';
  const plans = useRef<HTMLDivElement>(null);
  const rest = `${kept} ${t(where)}`;
  return (
    <FrontGround>
      <WebFront short head={<Head view={view} />} pair="paused" title={title} line={hold ? t('labib.web.holdLine') : rest} hint={hold ? rest : undefined}
        actions={<><FrontButton main onClick={() => plans.current?.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' })}>{t('labib.web.seePlans')}</FrontButton><FrontButton onClick={download}>{t('labib.web.download')}</FrontButton></>} />
      {/* a held plan has no card to change: paying again through a checkout takes a new one and wakes the computer */}
      <div ref={plans} className="mx-auto flex w-full max-w-[1100px] flex-col items-center px-4 py-8"><Plans view={view} /></div>
    </FrontGround>
  );
}

function Plans({ view, soldOut }: { view: CloudAccountView; soldOut?: boolean }) {
  const choice = usePlanChoice();
  const busy = useCloud((s) => !!s.busy.checkout);
  const [asked, setAsked] = useState<string | null>(null);
  if (!view.catalog) return <Button variant="secondary" onClick={() => void loadCloud(true)}>{t('labib.web.tryAgain')}</Button>;
  const pick = (id: CloudPlanId, interval: CloudInterval, members: number) => { setAsked(id); void buyCloud(id, interval, choice.kind === 'work' ? members : undefined, choice.company.trim()); };
  return (
    <div className="w-full text-start">
      <PlanCards view={view} choice={choice} mode="buy" soldOut={soldOut} loadingId={busy ? asked : null}
        onPick={(c, i, m) => pick(c.id as CloudPlanId, i, m)} onFree={download} freeLabel={t('labib.web.download')} />
    </div>
  );
}

/**
 * The computer no longer takes this browser (it keeps a few devices, so another may have taken its place) and pairing
 * again by itself didn't settle it (cloudClient `pairAgainOnce`): said plainly, and one press to connect again.
 */
function Disconnected({ team }: { team?: string }) {
  const refused = useCloudLink((s) => s.computer === 'cloud' && s.conn === 'unauthorized');
  const [show, setShow] = useState(false);
  useEffect(() => {
    if (!refused) { setShow(false); return; }
    const later = setTimeout(() => setShow(true), 5000);
    return () => clearTimeout(later);
  }, [refused]);
  if (!show) return null;
  const again = async () => {
    await forgetCloudLink(team).catch(() => undefined);
    location.reload();
  };
  return (
    <div role="alertdialog" aria-modal="true" aria-label={t('labib.web.disconnected')} className="fixed inset-0 z-[80] overflow-y-auto">
      <WebFront pair="cut" title={t('labib.web.disconnected')} line={t('labib.web.disconnectedLine', { count: PAIRED_DEVICES_MAX })} actions={<FrontButton main onClick={() => void again()}>{t('labib.web.connect')}</FrontButton>} />
    </div>
  );
}
