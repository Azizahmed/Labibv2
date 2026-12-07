/**
 * The side panel's first tab, Threads: every thread of the bot on screen, the latest activity first, each with its
 * last message, time, unread dot and state; a click opens it, and it renames in place or deletes (asked first) on
 * hover (the header switcher's own row, `ThreadRow`). New thread is the tab's one action, at its top start (LABIB: the
 * left in English and the right in Arabic, where a row's reading begins: owner, wave 2 #13).
 */
import { useEffect, useMemo, useState } from 'react';
import { botThreads } from '@appubot/protocol';
import { MessageSquare, SquarePen } from '../../components/ui/icons';
import { Button, EmptyState } from '../../components/ui';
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
