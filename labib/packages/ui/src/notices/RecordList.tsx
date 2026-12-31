/**
 * What agents sent, posted, paid or deleted (labib/packages/outward `OutwardRecord`), the newest first: which agent,
 * what it did in the person's language, when, and what became of it. A press opens the chat it happened in.
 */
import type { MethodResult } from '@appubot/protocol';
import { clockHours, getLocale, intlLocale, t } from '@appubot/chat-core';
import { holdLabels } from './outward';

export type RecordEntry = MethodResult<'outward.history'>['items'][number];

/** what became of it, in the words the countdown's card used */
export const outcomeLabel = (e: Pick<RecordEntry, 'kind' | 'outcome'>): string => t(e.outcome === 'done' ? `labib.outward.done.${e.kind}` : `labib.outward.${e.outcome}`);
const TONE: Record<RecordEntry['outcome'], string> = { done: 'text-fg', failed: 'text-danger', undone: 'text-muted', stopped: 'text-muted' };
const when = (at: number): string => new Date(at).toLocaleString(intlLocale(), { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', ...clockHours() });

export function RecordList({ items, botName, onOpen }: {
  items: RecordEntry[];
  /** the agent's name now; undefined once it is gone (then the name it had) */
  botName: (botId: string) => string | undefined;
  onOpen: (e: RecordEntry) => void;
}) {
  if (!items.length) return <p className="py-6 text-center text-copy text-muted">{t('labib.record.empty')}</p>;
  const comma = getLocale() === 'ar' ? '، ' : ', ';
  return (
    <ul className="flex flex-col divide-y divide-border/60">
      {items.map((e) => {
        const here = botName(e.botId);
        const body = (
          <>
            <span className="flex min-w-0 flex-1 flex-col gap-0.5">
              <span className="text-copy break-words text-fg">{holdLabels(e).join(comma)}</span>
              <span className="text-note text-muted"><bdi>{here ?? e.bot ?? t('labib.outward.aBot')}</bdi> · <time dateTime={new Date(e.at).toISOString()}>{when(e.at)}</time></span>
            </span>
            <span className={`shrink-0 text-note font-medium ${TONE[e.outcome]}`}>{outcomeLabel(e)}</span>
          </>
        );
        return (
          <li key={e.id}>
            {here
              ? <button type="button" className="flex w-full items-center gap-3 rounded-control px-2 py-2.5 text-start hover:bg-surface-2" onClick={() => onOpen(e)}>{body}</button>
              : <div className="flex items-center gap-3 px-2 py-2.5">{body}</div>}
          </li>
        );
      })}
    </ul>
  );
}
