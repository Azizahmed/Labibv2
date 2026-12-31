// LABIB: Jadawel's own page, from the rail (the owner, 2026-12-31): how Labib and Jadawel make an app together, and the
// one button that connects them. The page is Labib's (@labib/ui/jadawel), joined here to this window like the Apps page's
// panel (JadawelPanel.tsx).
import { useEffect, useState } from 'react';
import { APP_ICONS, AppFrame, JadawelPage as Page, appKind, type AppView, type OpenApp } from '@labib/ui/jadawel';
import { Button, EmptyState, Icon, Spinner } from '../../components/ui';
import { AppWindow, ArrowLeft, ExternalLink, RotateCw, type IconComponent } from '../../components/ui/icons';
import { PageFrame } from '../../components/layout/PageHeader';
import { escapeClosesPage, useEscapeClosesPage } from '../../components/layout/pageEscape';
import { openBot } from '../../lib/actions';
import { useT } from '../../lib/i18n';
import { native } from '../../lib/native';
import { getState, ui, useStore } from '../../lib/store';
import { drafts } from '../chat/attachments';
import { signInToCloud, useCloud } from '../cloud/cloudAccount';
import { useAppsLive } from './appsData';
import { onCloud } from './cloudApps';
import { useJadawel } from './JadawelPanel';
import { leaveApp, openApp, useMadeApps, useMadeAppsLive } from './madeApps';

/** An app to ask for: its words wait in the chat of the agent last open, after what is already typed there, for the person to send. */
export function askForApp(words: string): void {
  const s = getState();
  const botId = s.selectedBotId ?? s.bots[0]?.id;
  ui.closePage();
  if (!botId) return;
  openBot(botId);
  const thread = getState().selectedThreadId;
  const key = thread ? `thread:${thread}` : `bot:${botId}`;
  const typed = (drafts.get(key) ?? '').trimEnd();
  drafts.set(key, typed ? `${typed}\n\n${words}` : words);
}

/** One control of the open app's bar: named by the system's own hint, as the page would cover Labib's. */
function BarButton({ label, icon, mirror, onClick }: { label: string; icon: IconComponent; mirror?: boolean; onClick: () => void }) {
  return <button type="button" aria-label={label} title={label} onClick={onClick} className="page-top-icon no-drag" {...(mirror ? { 'data-rtl-mirror': '' } : {})}><Icon icon={icon} size={17} /></button>;
}

/** An app an agent made, as a page of Labib's: its name in the bar, the app under it. */
function OpenAppPage({ app, view }: { app: OpenApp; view: AppView }) {
  const t = useT();
  const [reloads, setReloads] = useState(0);
  const covered = useStore((s) => s.modal !== null || s.quitPrompt !== null);
  const signedIn = useCloud((s) => s.view?.signedIn);
  const inBrowser = () => void native().openExternal(app.url);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (escapeClosesPage(e)) { e.preventDefault(); leaveApp(); } };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
  return (
    <PageFrame
      title={app.name}
      icon={APP_ICONS[appKind(app.name, app.table)] as IconComponent}
      lead={<div className="page-top-nav no-drag"><BarButton label={t('common.back')} icon={ArrowLeft} mirror onClick={leaveApp} /></div>}
      actions={<><BarButton label={t('labib.jadawel.apps.reload')} icon={RotateCw} onClick={() => setReloads((n) => n + 1)} /><BarButton label={t('labib.jadawel.apps.browser')} icon={ExternalLink} onClick={inBrowser} /></>}
    >
      <AppFrame key={`${app.url} ${String(signedIn)}`} app={app} view={view} covered={covered} reloads={reloads} Button={Button} onBrowser={inBrowser} onSignIn={() => void signInToCloud()} />
    </PageFrame>
  );
}

export function JadawelPage() {
  const view = native().appView;
  const open = useMadeApps((s) => s.open);
  return open && view ? <OpenAppPage app={open} view={view} /> : <AllApps />;
}

function AllApps() {
  const t = useT();
  useAppsLive();
  useEscapeClosesPage();
  const it = useJadawel();
  const apps = useMadeApps((s) => s.apps);
  // a page left stays drawn out of sight: its list rests
  const shown = useStore((s) => s.sideView === 'jadawel');
  useMadeAppsLive(shown && typeof it === 'object' && (it.state === 'connected' || it.state === 'reading'));
  // the last one used is made ready out of sight, so the sign-in is over by the time an app is pressed
  const first = Array.isArray(apps) ? apps[0]?.url : undefined;
  useEffect(() => { if (shown && first) native().appView?.call({ op: 'warm', url: first }); }, [shown, first]);
  const signedOut = useCloud((s) => s.view?.signedIn === false) && !onCloud();
  return (
    <PageFrame title={t('labib.jadawel.name')} computer>
      <div className="flex min-h-0 flex-1 flex-col overflow-y-auto">
        {it === 'loading' ? <div className="flex justify-center py-16 text-[var(--page-muted)]"><Spinner size={16} /></div>
          : it === 'missing' ? <EmptyState icon={AppWindow} title={t('labib.jadawel.page.old')} />
            : <Page {...it} signedOut={signedOut} onIdea={askForApp} apps={apps} onApp={openApp} />}
      </div>
    </PageFrame>
  );
}
