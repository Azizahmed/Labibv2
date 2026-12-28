// LABIB: whole file. The chat's look of wave 3 (owner's reference wave3-01): an agent's reply is plain text on the page,
// with no bubble, and a quiet line over it: the agent's small picture, its name and what the turn took ("worked 3.2 sec ·
// 1 tool action ›", @labib/ui/chatLook), which opens the turn's steps (the chat's own tool rows) when it ran any. Your
// own messages sit in a solid bubble (chatLook.css). The agents sit where reading starts (the right in Arabic) and you
// opposite them (owner, 2026-12-28, in place of wave 2's fixed sides), so every row here is logical. The type and the
// room around it are the owner's too: a face of 40px, words of 16px on open lines, both chats alike. The Messages theme
// keeps its bubbles (it exists to look like a messaging app).
import type { CSSProperties } from 'react';
import type { Bot } from '@appubot/protocol';
import type { BotMood } from '@appubot/chat-core';
import { BotAvatar, Icon, cn } from '../../components/ui';
import { ChevronRight } from '../../components/ui/icons';
import { t as say } from '../../lib/i18n';
import './chatLook.css';

/**
 * Your message's bubble outside the Messages theme: solid in the theme's main colour in light, its raised surface tone in
 * dark (chatLook.css), so it never reads as an agent's words. A team's room uses it too.
 */
export const QUIET_BUBBLE = 'chat-bubble-quiet squircle w-max min-w-9 rounded-[20px] px-[18px] py-[11px]';

/** An agent's name in its own colour (a team's room, a task handed to another agent): mixed into the ink to stay legible. */
export function nameColor(bot: Pick<Bot, 'color'> | undefined): CSSProperties | undefined {
  return bot ? { color: `color-mix(in srgb, ${bot.color} 82%, var(--ab-fg))` } : undefined;
}

/**
 * The line itself: the picture where reading starts, then the name and what the turn took. The reply stands under the
 * name, not under the picture (`.chat-reply-body`).
 */
export const REPLY_HEAD = 'flex w-fit max-w-full min-w-0 items-center gap-2 pb-1.5 text-ui leading-6';
/** an agent's picture beside its name, in a chat and a team's room */
export const FACE = 40;

export function ReplyHead({ bot, name, mood, colored, meta, open, onToggle, className }: {
  bot: Bot | undefined;
  /** the agent's name, on the first reply of its run; none: the line carries only what the turn took */
  name?: string;
  /** what the agent is doing while it works: its picture shows it (settled: it stays still) */
  mood?: BotMood;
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
    <div className={cn(REPLY_HEAD, name && 'min-h-10', className)}>
      {name ? <span className="me-1.5 shrink-0"><BotAvatar bot={bot} size={FACE} {...(mood ? { mood } : { still: true })} /></span> : null}
      {name ? <span dir="auto" className="max-w-[16rem] shrink-0 truncate text-lead font-bold text-fg" style={colored ? nameColor(bot) : undefined}>{name}</span> : null}
      {onToggle && meta ? (
        <button
          type="button"
          aria-expanded={!!open}
          aria-label={`${meta}. ${say(open ? 'labib.chatLook.hideSteps' : 'labib.chatLook.showSteps')}`}
          onClick={onToggle}
          className="inline-flex min-w-0 items-center gap-0.5 rounded-md text-muted hover:text-fg focus-visible:outline-none focus-visible:shadow-[0_0_0_2px_var(--ab-ring)]"
        >
          <span className="min-w-0 truncate">{meta}</span>
          <Icon icon={ChevronRight} size={14} className={cn('transition-transform duration-200 motion-reduce:transition-none', open && 'rotate-90 rtl:-rotate-90')} />
        </button>
      ) : metaText}
    </div>
  );
}
