// Side threads in the chat (protocol `Thread.task`, chat-core sideThreads.ts): the threads a turn started, as one live
// card that leaves once they're all done. A side thread's report draws nothing: its agent reads it and answers in its
// own words.
import { useMemo } from 'react';
import type { Part, TaskState, Thread } from '@appubot/protocol';
import { hiddenThreadLine, isLiveState, taskState, threadTitle } from '@appubot/chat-core';
import { contextMenu, StatusOrb, type OrbState } from '../../components/ui';
import { call, deleteThread, openThread } from '../../lib/actions';
import { t, tn, useT } from '../../lib/i18n';
import { ui, useStore } from '../../lib/store';
import { ModelGlyph } from '../providers/ModelPicker';

type SystemPart = Extract<Part, { type: 'system' }>;

function orbFor(s: TaskState): OrbState {
  switch (s) {
    case 'queued':
    case 'working': return 'working';
    case 'waiting':
    case 'blocked': return 'waiting';
    case 'done': return 'done';
    case 'failed':
    case 'stopped': return 'stopped';
  }
}

export function StartedCard({ part }: { part: SystemPart }) {
  useT();
  const ids = part.started!.threadIds;
  const all = useStore((s) => s.threads);
  const pending = useStore((s) => s.pendingPermissions);
  const rows = useMemo(() => ids.map((id) => all.find((x) => x.id === id)).filter((x): x is Thread => !!x), [ids, all]);
  const providers = useStore((s) => s.providers);
  if (hiddenThreadLine({ parts: [part] }, all)) return null;
  return (
    <section aria-label={tn('chat.task.started', ids.length)} className="chat-generative glass-raised squircle w-full max-w-[34rem] rounded-card">
      <div className="flex flex-col px-1.5 pt-2.5 pb-1.5">
        <span className="px-2.5 pb-1 text-ui leading-snug text-muted">{tn('chat.task.started', ids.length)}</span>
        {rows.map((k) => {
          const waiting = pending.some((p) => p.threadId === k.id);
          const st: TaskState = waiting ? 'waiting' : (taskState(k) ?? 'working');
          const agent = providers.find((p) => p.id === k.providerId);
          const modelObj = k.models.find((m) => m.id === k.modelId);
          const model = modelObj?.name;
          const live = isLiveState(st);
          return (
            <button
              key={k.id}
              type="button"
              data-thread-id={k.id}
              onClick={() => void openThread(k.id)}
              onContextMenu={contextMenu(() => [
                { label: t('common.open'), onSelect: () => void openThread(k.id) },
                ...(live ? [{ label: t('composer.stop'), onSelect: () => void call('threads.task', { id: k.id, action: 'stop' }, { errorTitle: t('composer.stopFailed') }) }] : []),
                ...(st === 'failed' ? [{ label: t('cloud.tryAgain'), onSelect: () => void call('threads.task', { id: k.id, action: 'retry' }) }] : []),
                { label: t('common.delete'), danger: true, separatorBefore: true, onSelect: () => { void deleteThread(k.id); ui.markRead(k.id); } },
              ])}
              className="ab-press flex h-9 w-full items-center gap-2.5 rounded-[calc(var(--radius-card)-6px)] px-2.5 text-start outline-none hover:bg-[color-mix(in_srgb,var(--ab-fg)_5%,transparent)] active:bg-[color-mix(in_srgb,var(--ab-fg)_8%,transparent)] focus-visible:shadow-[inset_0_0_0_2px_var(--ab-ring)]"
            >
              <span data-mark={st} className="inline-flex shrink-0 items-center justify-center">
                <StatusOrb state={orbFor(st)} size={10} />
              </span>
              <span className="min-w-0 flex-1 truncate text-copy text-fg">{threadTitle(k)}</span>
              {agent || model ? (
                <span className="flex shrink-0 items-center gap-1.5 text-note text-muted">
                  {agent ? <ModelGlyph agent={agent} model={modelObj ?? (k.modelId ? { id: k.modelId } : undefined)} size={13} /> : null}
                  {model ? <span className="max-w-32 truncate">{model}</span> : null}
                </span>
              ) : null}
            </button>
          );
        })}
      </div>
    </section>
  );
}
