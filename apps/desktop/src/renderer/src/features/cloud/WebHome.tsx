/**
 * LABIB: the web version's front (docs/HOME-DESIGN.md, "The web"): the window on a cloud computer, or what a signed-in
 * person sees while there is none to open: the plans, a plan that stopped, Labib on their computer (webRules.ts).
 */
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { CLOUD_ENDED_KEEP_DAYS, CLOUD_KEEP_DAYS } from '@appubot/chat-core';
import { dateWords, keepDaysWords } from '@labib/ui/accountPages';
import { iso } from '@labib/ui/appWords';
import { setChatsPanelOpen } from '@labib/ui/rail';
import { PAIRED_DEVICES_MAX, type CloudAccountView, type CloudInterval, type CloudPlanId } from '@appubot/protocol';
import { Button, Logo, Spinner } from '../../components/ui';
import { t } from '../../lib/i18n';
import { native } from '../../lib/native';
import { pushToast, useStore } from '../../lib/store';
import { emailSupport } from '../support/support';
import { buyCloud, forgetCloudLink, loadCloud, signOutOfCloud, useCloud } from './cloudAccount';
import { switchComputer, useCloudLink } from './cloudClient';
import { PlanCards, usePlanChoice } from './Paywall';
import { webScreen, type WebScreen } from './webRules';

const DOWNLOAD_PAGE = 'https://labib.azoz.cloud/download';
const download = (): void => { void native().openExternal(DOWNLOAD_PAGE); };

/** what the payment page sent the browser back with, read once; the address is then cleaned */
function takeCheckout(): 'success' | 'failure' | null {
  const url = new URL(location.href);
  const came = url.searchParams.get('checkout');
  if (came === null) return null;
  url.searchParams.delete('checkout');
  history.replaceState(null, '', url);
  return came === 'success' ? 'success' : 'failure';
}

const savedComputer = (): string | null => { try { return localStorage.getItem('appubot:lastComputer'); } catch { return null; } };
/** how long after a payment the screen says the computer is being set up, before the plans show again */
const PAID_WAIT_MS = 3 * 60_000;

export function WebHome({ children }: { children: ReactNode }) {
  const view = useCloud((s) => s.view);
  const computer = useCloudLink((s) => s.computer);
  const team = useCloudLink((s) => s.team);
  const switching = useCloudLink((s) => s.switching);
  const repairing = useCloudLink((s) => !!s.repairing);
  const [paid, setPaid] = useState(false);
  const screen = webScreen(view, { computer, team }, { saved: savedComputer(), paid });

  useEffect(() => {
    const came = takeCheckout();
    if (!came) return;
    if (came === 'success') { setPaid(true); setTimeout(() => setPaid(false), PAID_WAIT_MS); }
    pushToast({ title: t(came === 'success' ? 'labib.web.paid' : 'labib.web.notPaid'), level: came === 'success' ? 'success' : 'error' });
    void loadCloud(true);
  }, []);

  // a computer being made is asked about more often than the window otherwise would
  const settingUp = screen.kind === 'setting-up';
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

  if (screen.kind === 'app') return <>{children}<NarrowWindow /><Disconnected team={team} /></>;
  return (
    <div className="h-full overflow-y-auto">
      <div className="mx-auto flex min-h-full w-full max-w-[1100px] flex-col px-4 py-4">
        <header className="flex items-center justify-between gap-3">
          <Logo size={28} />
          {view?.account ? (
            <div className="flex min-w-0 items-center gap-1">
              <span dir="ltr" className="min-w-0 truncate text-ui text-muted max-sm:hidden">{view.account.email}</span>
              <Button size="sm" variant="ghost" onClick={() => window.open('/account', '_blank', 'noopener')}>{t('labib.web.account')}</Button>
              <Button size="sm" variant="ghost" onClick={() => void signOutOfCloud()}>{t('labib.web.signOut')}</Button>
            </div>
          ) : null}
        </header>
        <main className="flex flex-1 flex-col items-center justify-center gap-5 py-8 text-center">
          <Screen screen={screen} view={view} opening={repairing || (target !== null && (switching || done !== target))} onRetry={() => { if (target !== null) void open(target); }} />
        </main>
      </div>
    </div>
  );
}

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

const Title = ({ children }: { children: ReactNode }) => <h1 className="font-display text-[24px] font-medium tracking-display text-fg">{children}</h1>;
const Line = ({ children }: { children: ReactNode }) => <p className="max-w-[460px] text-copy leading-relaxed text-muted">{children}</p>;
const Waiting = ({ title, line }: { title?: string; line?: string }) => (
  <div role="status" className="flex flex-col items-center gap-3">
    <Spinner size={18} className="text-muted" />
    {title ? <Title>{title}</Title> : null}
    {line ? <Line>{line}</Line> : null}
  </div>
);
const Actions = ({ children }: { children: ReactNode }) => <div className="flex flex-wrap items-center justify-center gap-2">{children}</div>;
const Support = () => <Button variant="ghost" onClick={emailSupport}>{t('labib.web.support')}</Button>;

function Screen({ screen, view, opening, onRetry }: { screen: Exclude<WebScreen, { kind: 'app' }>; view: CloudAccountView | null; opening: boolean; onRetry: () => void }) {
  switch (screen.kind) {
    case 'wait': return <Waiting />;
    case 'error': return (
      <>
        <Title>{t('labib.web.cantRead')}</Title>
        <Line>{view?.error}</Line>
        <Button variant="primary" onClick={() => void loadCloud(true)}>{t('labib.web.tryAgain')}</Button>
      </>
    );
    case 'open': return opening ? <Waiting title={t('labib.web.opening')} /> : (
      <>
        <Title>{t('labib.web.notOpened')}</Title>
        <Actions><Button variant="primary" onClick={onRetry}>{t('labib.web.tryAgain')}</Button><Support /></Actions>
      </>
    );
    case 'setting-up': return <Waiting title={t('labib.web.settingUp')} line={t('labib.web.settingUpLine')} />;
    case 'on-computer': return (
      <>
        <Title>{screen.name ? t('labib.web.onNamed', { name: iso(screen.name) }) : t('labib.web.onComputer')}</Title>
        <Line>{t('labib.web.onComputerLine')}</Line>
        <Button variant="secondary" onClick={download}>{t('labib.web.download')}</Button>
      </>
    );
    case 'suspended': return (<><Title>{t('labib.web.suspended')}</Title><Actions><Support /></Actions></>);
    case 'failed': return (
      <>
        <Title>{t('labib.web.failed')}</Title>
        <Actions><Button variant="primary" onClick={() => void loadCloud(true)}>{t('labib.web.tryAgain')}</Button><Support /></Actions>
      </>
    );
    case 'stopped': return <Stopped screen={screen} view={view!} />;
    case 'plans': return (
      <>
        <div className="flex flex-col items-center gap-2">
          <Title>{t('labib.web.plans')}</Title>
          <Line>{t(screen.onComputer ? 'labib.web.plansMoves' : 'labib.web.plansLine')}</Line>
        </div>
        <Plans view={view!} soldOut={screen.soldOut} />
        {screen.onComputer ? null : (
          <p className="text-copy text-muted">
            {t('labib.web.free')} <a className="text-fg underline underline-offset-4" href={DOWNLOAD_PAGE} target="_blank" rel="noopener noreferrer">{t('labib.web.download')}</a>
          </p>
        )}
      </>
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
  return (
    <>
      <div className="flex flex-col items-center gap-2">
        <Title>{title}</Title>
        {hold ? <Line>{t('labib.web.holdLine')}</Line> : null}
        <Line>{kept} {t(where)}</Line>
      </div>
      {/* a held plan has no card to change: paying again through a checkout takes a new one and wakes the computer */}
      <Plans view={view} />
      <Button variant="ghost" onClick={download}>{t('labib.web.download')}</Button>
    </>
  );
}

function Plans({ view, soldOut }: { view: CloudAccountView; soldOut?: boolean }) {
  const choice = usePlanChoice();
  const busy = useCloud((s) => !!s.busy.checkout);
  const [asked, setAsked] = useState<string | null>(null);
  if (!view.catalog) return <Button variant="secondary" onClick={() => void loadCloud(true)}>{t('labib.web.tryAgain')}</Button>;
  const pick = (id: CloudPlanId, interval: CloudInterval, members: number) => { setAsked(id); void buyCloud(id, interval, choice.kind === 'work' ? members : undefined); };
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
    <div role="alertdialog" aria-modal="true" className="fixed inset-0 z-[80] flex items-center justify-center bg-[var(--ab-coat)] p-6 backdrop-blur-2xl">
      <div className="flex max-w-[420px] flex-col items-center gap-3 text-center">
        <Title>{t('labib.web.disconnected')}</Title>
        <Line>{t('labib.web.disconnectedLine', { count: PAIRED_DEVICES_MAX })}</Line>
        <Button variant="primary" onClick={() => void again()}>{t('labib.web.connect')}</Button>
      </div>
    </div>
  );
}
