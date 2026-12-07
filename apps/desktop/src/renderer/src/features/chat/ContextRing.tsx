import { memo, useRef, useState } from 'react';
import type { Bot, Thread } from '@appubot/protocol';
import { formatTokens } from '@appubot/chat-core';
import { Button, Popover, cn } from '../../components/ui';
import { call } from '../../lib/actions';
import { wantCommands } from './threadCommands';
import { t as say, useLocale } from '../../lib/i18n'; // LABIB: the words in the interface's language (labib.app.c.*)
import { iso } from '@labib/ui/appWords'; // LABIB: names kept whole in Arabic
import { t as lo } from '../../lib/i18n'; // LABIB: in the interface's language (labib.lo.*)

/*
 * How full the chat's context is (Synara's ring beside the model): the agent's own count (`Thread.context`, from ACP
 * `usage_update`). It fills as the conversation grows; near the top the agent compacts it (sums up the earlier turns to
 * make room). Clicking it says how full, and offers "Compact now" where the agent has a /compact command.
 */

const R = 7;
const C = 2 * Math.PI * R;

export const ContextRing = memo(function ContextRing({ thread, bot }: { thread?: Thread; bot?: Bot }) {
  useLocale(); // LABIB: a memo'd row draws again when the language changes (its props alone wouldn't)
  const [open, setOpen] = useState(false);
  const anchor = useRef<HTMLSpanElement>(null);
  const ctx = thread?.context;
  if (!thread || !ctx) return null;
  const share = Math.min(1, ctx.used / ctx.size);
  const pct = Math.round(share * 100);
  const tone = share >= 0.95 ? 'text-danger' : share >= 0.8 ? 'text-warning' : 'text-fg-2';
  const canCompact = thread.commands.some((c) => c.name === 'compact');
  const busy = thread.status === 'running' || thread.status === 'waiting';
  const name = bot?.name ?? lo('labib.lo.chat.theBot');

  const compact = async () => {
    setOpen(false);
    await call('chat.send', { threadId: thread.id, text: '/compact', attachments: [], images: [] }, { errorTitle: lo('labib.lo.chat.compactFailed') });
  };

  return (
    <>
      <span ref={anchor} className="inline-flex">
        <button
          type="button"
          aria-label={say('labib.app.c.ctxFull', { pct }) /* LABIB: Arabic */}
          aria-expanded={open}
          title={say('labib.app.c.ctxFull', { pct })}
          onClick={() => { if (!open) wantCommands(thread.id); setOpen((o) => !o); }}
          className={cn('flex size-7 items-center justify-center rounded-full hover:bg-surface-2 focus-visible:outline-none focus-visible:shadow-[0_0_0_2px_var(--ab-ring)]', tone)}
        >
          <svg width="18" height="18" viewBox="0 0 18 18" aria-hidden>
            <circle cx="9" cy="9" r={R} fill="none" stroke="currentColor" strokeOpacity="0.18" strokeWidth="2.2" />
            <circle
              cx="9" cy="9" r={R} fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round"
              strokeDasharray={`${Math.max(share * C, share > 0 ? 1.5 : 0)} ${C}`} transform="rotate(-90 9 9)"
              className="transition-[stroke-dasharray] duration-500"
            />
          </svg>
        </button>
      </span>
      <Popover open={open} onClose={() => setOpen(false)} anchor={anchor} side="top" align="end" label={say('labib.app.c.ctx') /* LABIB: Arabic */} className="w-[280px] rounded-card">
        <div className="flex flex-col gap-2.5 p-3.5">
          <div className="flex items-baseline justify-between gap-2">
            <span className="text-copy font-medium text-fg">{say('labib.app.c.ctx')}</span>
            <span className={cn('text-note tabular-nums', tone)}>{say('labib.app.c.pctFull', { pct })}</span>
          </div>
          <div className="h-1.5 overflow-hidden rounded-full bg-surface-3">
            <div className={cn('h-full rounded-full bg-current', tone)} style={{ width: `${Math.max(2, pct)}%` }} />
          </div>
          <p className="text-note tabular-nums text-muted">{say('labib.app.c.tokens', { used: iso(formatTokens(ctx.used)), size: iso(formatTokens(ctx.size)) }) /* LABIB: Arabic */}</p>
          <p className="text-note leading-snug text-muted">
            {say('labib.app.c.compactWhy', { name: iso(name) }) /* LABIB: Arabic */}
          </p>
          {canCompact ? (
            <Button size="sm" variant="secondary" disabled={busy} onClick={() => void compact()} title={busy ? say('labib.app.c.onceDone', { name: iso(name) }) : undefined}>
              {say('labib.app.c.compactNow') /* LABIB: Arabic */}
            </Button>
          ) : null}
        </div>
      </Popover>
    </>
  );
});
