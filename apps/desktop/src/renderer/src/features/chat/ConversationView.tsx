// LABIB: whole file. The Conversation tab with no call on (wave 4): the agent's voice conversation as it stands, what
// was said in earlier calls in the transcript every chat has (each spoken turn with its recording), an approval of
// that thread docked at the bottom, and one button that starts a call there. While a call is on the tab shows the call
// itself (VoiceView), as voice mode did over the chat before.
import type { Bot, PermissionRequest, Thread } from '@appubot/protocol';
import { AudioLines } from '../../components/ui/icons';
import { Button, EmptyState } from '../../components/ui';
import { useStore } from '../../lib/store';
import { t, useT } from '../../lib/i18n';
import { iso } from '@labib/ui/appWords';
import { ApprovalBar } from './ApprovalBar';
import { Transcript } from './Transcript';
import { openConversation } from './conversationTab';

export function ConversationView({ bot, thread, docked, hears }: {
  bot: Bot;
  thread: Thread;
  /** the thread's approvals (a call that ended while one waited) */
  docked: PermissionRequest[];
  /** voice can be heard here (the header's voice button shows) */
  hears: boolean;
}) {
  useT(); // drawn again in the other language
  const empty = useStore((s) => { const c = s.convo[thread.id]; return !!c && c.loaded && c.ids.length === 0; });
  return (
    <section aria-label={t('labib.chatTabs.region', { name: bot.name })} className="relative flex min-h-0 flex-1 flex-col">
      {empty ? (
        <EmptyState
          className="flex-1 pb-20"
          icon={AudioLines}
          title={t('labib.chatTabs.empty.title', { name: iso(bot.name) })}
          body={t('labib.chatTabs.empty.body', { name: iso(bot.name) })}
        />
      ) : (
        <Transcript key={thread.id} threadId={thread.id} botName={bot.name} cwd={thread.cwd || bot.workspace} />
      )}
      <div className="relative shrink-0 px-5 pb-4">
        <div className="chat-column flex flex-col items-center gap-3">
          {docked.length ? <div className="w-full"><ApprovalBar requests={docked} botName={bot.name} /></div> : null}
          {hears ? (
            <Button variant="primary" icon={AudioLines} onClick={() => void openConversation(bot.id, { call: true })} data-start-call="">
              {t('labib.chatTabs.start')}
            </Button>
          ) : (
            <p className="text-note text-muted">{t('labib.chatTabs.noVoice')}</p>
          )}
        </div>
      </div>
    </section>
  );
}
