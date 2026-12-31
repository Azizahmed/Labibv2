// LABIB: Jadawel's own page, from the rail (the owner, 2026-12-31): how Labib and Jadawel make an app together, and the
// one button that connects them. The page is Labib's (@labib/ui/jadawel), joined here to this window like the Apps page's
// panel (JadawelPanel.tsx).
import { JadawelPage as Page } from '@labib/ui/jadawel';
import { EmptyState, Spinner } from '../../components/ui';
import { AppWindow } from '../../components/ui/icons';
import { PageFrame } from '../../components/layout/PageHeader';
import { useEscapeClosesPage } from '../../components/layout/pageEscape';
import { openBot } from '../../lib/actions';
import { useT } from '../../lib/i18n';
import { getState, ui } from '../../lib/store';
import { drafts } from '../chat/attachments';
import { useCloud } from '../cloud/cloudAccount';
import { useAppsLive } from './appsData';
import { onCloud } from './cloudApps';
import { useJadawel } from './JadawelPanel';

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

export function JadawelPage() {
  const t = useT();
  useAppsLive();
  useEscapeClosesPage();
  const it = useJadawel();
  const signedOut = useCloud((s) => s.view?.signedIn === false) && !onCloud();
  return (
    <PageFrame title={t('labib.jadawel.name')} computer>
      <div className="flex min-h-0 flex-1 flex-col overflow-y-auto">
        {it === 'loading' ? <div className="flex justify-center py-16 text-[var(--page-muted)]"><Spinner size={16} /></div>
          : it === 'missing' ? <EmptyState icon={AppWindow} title={t('labib.jadawel.page.old')} />
            : <Page {...it} signedOut={signedOut} onIdea={askForApp} />}
      </div>
    </PageFrame>
  );
}
