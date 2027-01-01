/**
 * The side panel's first tab, Threads: every thread of the bot on screen, the latest activity first, each with its
 * last message, time, unread dot and state; a click opens it, and it renames in place or deletes (asked first) on
 * hover (the header switcher's own row, `ThreadRow`). New thread is the tab's one action, at its top start (LABIB: the
 * left in English and the right in Arabic, where a row's reading begins: owner, wave 2 #13).
 */
import { useEffect, useMemo, useState } from 'react';
import { botThreads, voiceThread } from '@appubot/protocol';
import { AudioLines, MessageSquare, SquarePen, Trash2 } from '../../components/ui/icons';
import { Icon, cn } from '../../components/ui';
import { deleteConversation, openConversation } from './conversationTab'; // LABIB: the Voice conversation row (wave 4)
import { Button, EmptyState, Tooltip } from '../../components/ui';
import { NEW_CHAT_ROW, PanelHeader } from '../../components/layout/PanelChrome'; // LABIB: New chat at the start
import { openThread, startThread } from '../../lib/actions';
import { rpc } from '../../lib/gateway';
import { useNow } from '../../lib/hooks';
import { selectSelectedBot, upsertThreads, useStore } from '../../lib/store';
import { ThreadRow } from './ThreadSwitcher';
import { t as say } from '../../lib/i18n'; // LABIB: the words in the interface's language (labib.app.c.*)
import { iso } from '@labib/ui/appWords'; // LABIB: names kept whole in Arabic

export function ThreadsPanel() {
  const bot = useStore(selectSelectedBot);
  const all = useStore((s) => s.threads);
  const onScreenId = useStore((s) => s.selectedThreadId);
  const unread = useStore((s) => s.unread);
  const pending = useStore((s) => s.pendingPermissions);
  const botId = bot?.id;
  const threads = useMemo(() => (botId ? botThreads(all, botId) : []), [all, botId]);
  const waiting = useMemo(() => new Set(pending.map((p) => p.threadId)), [pending]);
  const now = useNow();
  const [renaming, setRenaming] = useState<string | null>(null);
  const [starting, setStarting] = useState(false);

  // the bot's whole list (the snapshot carries 200 threads in all), as the header's switcher asks on opening
  useEffect(() => {
    setRenaming(null);
    if (!botId) return;
    rpc('threads.list', { botId, limit: 200 }).then((list) => upsertThreads(list)).catch(() => undefined);
  }, [botId]);

  if (!bot) return <EmptyState title={say('labib.app.c.noBot') /* LABIB: Arabic */} body={say('labib.app.c.pickBot')} />;
  const newThread = async () => {
    if (starting) return;
    setStarting(true);
    await startThread(bot.id);
    setStarting(false);
  };

  return (
    <div className="flex h-full flex-col">
      <PanelHeader className={NEW_CHAT_ROW} actions={<Button variant="secondary" size="sm" icon={SquarePen} loading={starting} onClick={() => void newThread()}>{say('labib.app.c.newThread') /* LABIB: Arabic */}</Button>} />
      {/* room under the last row for the support bubble in the window's corner */}
      <div className="min-h-0 flex-1 overflow-y-auto px-2.5 pb-24">
        {/* LABIB: the agent's voice conversation, its own tab in the chat (wave 4): opened again from here */}
        <VoiceConversationRow botId={bot.id} />
        {threads.length ? (
          <div role="listbox" aria-label={say('labib.app.c.threadsOf', { name: bot.name }) /* LABIB: Arabic */}>
            {threads.map((t) => (
              <ThreadRow
                key={t.id}
                t={t} now={now}
                active={false} onScreen={t.id === onScreenId} unread={!!unread[t.id]}
                waiting={t.status === 'waiting' || waiting.has(t.id)}
                renaming={renaming === t.id}
                onHover={() => undefined}
                onOpen={() => void openThread(t.id)}
                onRename={() => setRenaming(t.id)}
                onRenamed={() => setRenaming(null)}
              />
            ))}
          </div>
        ) : (
          <EmptyState icon={MessageSquare} title={say('labib.app.c.noThreads')} body={say('labib.app.c.firstMessage', { name: iso(bot.name) }) /* LABIB: Arabic */} />
        )}
      </div>
    </div>
  );
}

/**
 * LABIB: the agent's voice conversation (wave 4): the row that opens the chat's Conversation tab, what was said in its
 * calls (no call starts from here: the tab's own button starts one). In full ink while that tab is on screen. Deletes on
 * hover like a thread's row, once there is a conversation and no call is on.
 */
export function VoiceConversationRow({ botId }: { botId: string }) {
  const onScreen = useStore((s) => s.selectedBotId === botId && !!s.threads.find((t) => t.id === s.selectedThreadId)?.voice);
  const live = useStore((s) => s.voiceMode?.botId === botId);
  const made = useStore((s) => !!voiceThread(s.threads, botId));
  return (
    <div className="group/voice relative mb-1">
      <button
        type="button"
        data-voice-conversation=""
        aria-current={onScreen || undefined}
        onClick={() => void openConversation(botId)}
        className={cn(
          'squircle flex h-10 w-full min-w-0 items-center gap-2 rounded-row px-2.5 text-start text-copy outline-none hover:bg-[color-mix(in_srgb,var(--ab-fg)_4.5%,transparent)] focus-visible:shadow-[0_0_0_2px_var(--ab-ring)]',
          onScreen ? 'bg-[color-mix(in_srgb,var(--ab-fg)_8%,transparent)] text-fg' : 'text-fg-2',
        )}
      >
        <Icon icon={AudioLines} size={16} className="shrink-0 text-muted" />
        <span className="min-w-0 flex-1 truncate">{say('labib.chatTabs.panelRow')}</span>
        {live ? <span role="img" aria-label={say('labib.chatTabs.live')} className="size-2 shrink-0 animate-pulse rounded-full bg-danger" /> : null}
      </button>
      {made && !live ? (
        <span className="pointer-events-none absolute top-1/2 end-1 -translate-y-1/2 opacity-0 transition-opacity focus-within:pointer-events-auto focus-within:opacity-100 group-hover/voice:pointer-events-auto group-hover/voice:opacity-100">
          <Tooltip label={say('common.delete')}>
            <Button size="icon-xs" variant="ghost" icon={Trash2} aria-label={say('labib.chatTabs.delete')} onClick={() => deleteConversation(botId)} className="hover:text-danger" />
          </Tooltip>
        </span>
      ) : null}
    </div>
  );
}
