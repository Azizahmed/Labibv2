// LABIB: Jadawel's own page, from the rail (the owner, 2026-12-31): how Labib and Jadawel make an app together, and the
// one button that connects them. The page is Labib's (@labib/ui/jadawel), joined here to this window like the Apps page's
// panel (JadawelPanel.tsx).
import { useEffect, useState } from 'react';
import { APP_ICONS, AppBuilding, AppFrame, JadawelPage as Page, appKind, type AppView, type OpenApp } from '@labib/ui/jadawel';
import { Button, EmptyState, Icon, Spinner } from '../../components/ui';
import { AppWindow, ArrowLeft, ExternalLink, RotateCw, type IconComponent } from '../../components/ui/icons';
import { PageFrame } from '../../components/layout/PageHeader';
import { escapeClosesPage } from '../../components/layout/pageEscape';
import { useT } from '../../lib/i18n';
import { native } from '../../lib/native';
import { ui, useStore } from '../../lib/store';
import { signInToCloud, useCloud } from '../cloud/cloudAccount';
import { useAppsLive } from './appsData';
import { onCloud } from './cloudApps';
import { useJadawel } from './JadawelPanel';
import { AppChat, AppChatButton, useAppTalk } from './AppChat';
import { askForApp, leaveApp, openApp, useMadeApps, useMadeAppsLive } from './madeApps';

/** One control of the open app's bar: named by the system's own hint, as the page would cover Labib's. */
function BarButton({ label, icon, mirror, onClick }: { label: string; icon: IconComponent; mirror?: boolean; onClick: () => void }) {
  return <button type="button" aria-label={label} title={label} onClick={onClick} className="page-top-icon no-drag" {...(mirror ? { 'data-rtl-mirror': '' } : {})}><Icon icon={icon} size={17} /></button>;
}

/** An app open in this window: Escape goes back, as its button does. */
function OpenAppArea({ app, view, reloads, onBrowser }: { app: OpenApp; view: AppView; reloads: number; onBrowser: () => void }) {
  const covered = useStore((s) => s.modal !== null || s.quitPrompt !== null);
  const signedIn = useCloud((s) => s.view?.signedIn);
  return <AppFrame key={`${app.url} ${String(signedIn)}`} app={app} view={view} covered={covered} reloads={reloads} Button={Button} onBrowser={onBrowser} onSignIn={() => void signInToCloud()} />;
}

/** back to all the apps; the agent goes on with the one it is building */
const leaveBuilding = () => useMadeApps.setState((s) => ({ asked: s.asked ? { ...s.asked, watching: false } : null, chat: false }));

export function JadawelPage() {
  const t = useT();
  useAppsLive();
  const view = native().appView;
  const it = useJadawel();
  const { apps, open: opened, chat } = useMadeApps();
  // a page left stays drawn out of sight: its list rests
  const shown = useStore((s) => s.sideView === 'jadawel');
  const connected = typeof it === 'object' && it.state === 'connected';
  useMadeAppsLive(shown && typeof it === 'object' && (connected || it.state === 'reading'));
  const listed = Array.isArray(apps) ? apps : [];
  // named as it is now: an agent may have given it another name since
  const open = opened && view ? { ...opened, ...listed.find((a) => a.url === opened.url) } : null;
  const talk = useAppTalk(open, shown);
  const building = open ? null : talk.building;
  const back = open ? leaveApp : building ? leaveBuilding : null;
  const [reloads, setReloads] = useState(0);
  const inBrowser = () => { if (open) void native().openExternal(open.url); };

  // the last one used is made ready out of sight, so the sign-in is over by the time an app is pressed
  const first = listed[0]?.url;
  const idle = !open && !building;
  useEffect(() => { if (shown && idle && first) native().appView?.call({ op: 'warm', url: first }); }, [shown, idle, first]);
  useEffect(() => {
    if (!shown) return;
    const onKey = (e: KeyboardEvent) => { if (escapeClosesPage(e)) { e.preventDefault(); if (back) back(); else ui.closePage(); } };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [shown, back]);

  const signedOut = useCloud((s) => s.view?.signedIn === false) && !onCloud();
  const name = building ? building.at.name ?? t('labib.jadawel.build.new') : open?.name;
  return (
    <PageFrame
      className="pages-root"
      title={name ?? t('labib.jadawel.name')}
      computer={!open}
      {...(name ? { icon: APP_ICONS[appKind(name, open?.table)] as IconComponent } : {})}
      {...(back ? { lead: <div className="page-top-nav no-drag"><BarButton label={t('common.back')} icon={ArrowLeft} mirror onClick={back} /></div> } : {})}
      {...(open ? { actions: <>
        {connected && !chat ? <AppChatButton talk={talk} /> : null}
        <BarButton label={t('labib.jadawel.apps.reload')} icon={RotateCw} onClick={() => setReloads((n) => n + 1)} />
        <BarButton label={t('labib.jadawel.apps.browser')} icon={ExternalLink} onClick={inBrowser} />
      </> } : {})}
    >
      <div className="pages-anchor apps-anchor" data-over={open ? 'app' : building ? 'building' : undefined} data-chat={chat && connected ? '' : undefined}>
        <div className="apps-main">
          {open && view ? <OpenAppArea app={open} view={view} reloads={reloads} onBrowser={inBrowser} />
            : building ? <AppBuilding {...building} agent={talk.bot?.name} Button={Button} onOpen={() => { if (building.app) { openApp(building.app); leaveBuilding(); } }} />
              : (
                <div className="apps-list">
                  {it === 'loading' ? <div className="flex justify-center py-16 text-[var(--page-muted)]"><Spinner size={16} /></div>
                    : it === 'missing' ? <EmptyState icon={AppWindow} title={t('labib.jadawel.page.old')} />
                      : <Page {...it} signedOut={signedOut} onIdea={askForApp} apps={apps} onApp={openApp} />}
                </div>
              )}
        </div>
        {connected ? <AppChat app={open} talk={talk} /> : null}
      </div>
    </PageFrame>
  );
}
