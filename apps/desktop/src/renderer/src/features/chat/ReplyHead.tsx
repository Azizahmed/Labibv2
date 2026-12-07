// LABIB: whole file. The chat's look of wave 3 (owner's reference wave3-01): an agent's reply is plain text on the page,
// with no bubble, and a quiet line over it: the agent's small picture, its name and what the turn took ("worked 3.2 sec ·
// 1 tool action ›", @labib/ui/chatLook), which opens the turn's steps (the chat's own tool rows) when it ran any. Your
// own messages sit in a quiet bubble of the theme's surface tone, not the accent. The sides are wave 2's
// (chatSides.ts): your messages on the right and the agents' on the left, in Arabic too; the words keep their own
// direction. The Messages theme keeps its bubbles (it exists to look like a messaging app).
import type { CSSProperties } from 'react';
import type { Bot } from '@appubot/protocol';
import { BotAvatar, cn } from '../../components/ui';
import { ChevronRight } from '../../components/ui/icons';
import { t as say } from '../../lib/i18n';
import { AGENT_SIDE_BLOCK, SIDE_ROW } from './chatSides';
import './chatLook.css';

/**
 * Your message's bubble outside the Messages theme: the theme's raised surface tone (`--ab-surface-2`, a step above the
 * page in light and dark, the Labib theme's own in its look) and the page's ink, round all over. A team's room uses it too.
 */
export const QUIET_BUBBLE = 'chat-bubble-quiet squircle w-max min-w-9 rounded-[18px] bg-surface-2 px-3 py-[7px] text-lead leading-5 text-fg';

/** An agent's name in its own colour (a team's room, a task handed to another agent): mixed into the ink to stay legible. */
export function nameColor(bot: Pick<Bot, 'color'> | undefined): CSSProperties | undefined {
  return bot ? { color: `color-mix(in srgb, ${bot.color} 82%, var(--ab-fg))` } : undefined;
}

/**
 * The line itself: a row on the agent's side, laid out as in English in either language (the picture at the left edge,
 * the chevron at the right, as wave 2 keeps the agent's picture beside its reply); each piece of text reads in its own
 * direction.
 */
export const REPLY_HEAD = 'flex w-fit max-w-full min-w-0 items-center gap-1.5 pb-1.5 text-note leading-5';

export function ReplyHead({ bot, name, colored, meta, open, onToggle, className }: {
  bot: Bot | undefined;
  /** the agent's name, on the first reply of its run; none: the line carries only what the turn took */
  name?: string;
  /** the name in the agent's colour (a team's room, another agent's answer) */
  colored?: boolean;
  /** "worked 3.2 sec · 1 tool action" (settled turns) */
  meta?: string;
  /** whether the turn's steps are open under the line */
  open?: boolean;
  /** the turn ran steps: the line opens and closes them */
  onToggle?: () => void;
  className?: string;
}) {
  const metaText = meta ? <span className="min-w-0 truncate text-muted">{meta}</span> : null;
  return (
    <div className={cn(REPLY_HEAD, SIDE_ROW, AGENT_SIDE_BLOCK, className)}>
      {name ? <BotAvatar bot={bot} size={16} still compact /> : null}
      {name ? <span dir="auto" className="max-w-[16rem] shrink-0 truncate font-semibold text-fg" style={colored ? nameColor(bot) : undefined}>{name}</span> : null}
      {onToggle && meta ? (
        <button
          type="button"
          aria-expanded={!!open}
          aria-label={`${meta}. ${say(open ? 'labib.chatLook.hideSteps' : 'labib.chatLook.showSteps')}`}
          onClick={onToggle}
          className={cn('inline-flex min-w-0 items-center gap-0.5 rounded-md text-muted hover:text-fg focus-visible:outline-none focus-visible:shadow-[0_0_0_2px_var(--ab-ring)]', SIDE_ROW)}
        >
          <span className="min-w-0 truncate">{meta}</span>
          {/* the line keeps English's order in Arabic too, so its chevron keeps pointing right (the shared Icon would turn it) */}
          <ChevronRight size={14} aria-hidden className={cn('shrink-0 transition-transform duration-200 motion-reduce:transition-none', open && 'rotate-90')} />
        </button>
      ) : metaText}
    </div>
  );
}
