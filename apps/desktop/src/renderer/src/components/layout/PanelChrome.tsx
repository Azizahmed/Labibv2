import type { ReactNode } from 'react';
import { cn } from '../ui';

/** Row hover/selection tint shared with the sidebar's bot rows. */
export const ROW_HOVER = 'hover:bg-[color-mix(in_srgb,var(--ab-fg)_4.5%,transparent)]';

/**
 * What a right-panel tab can do, in a row at its top right (New, Refresh, Save). No title: the tab under the bot's name
 * already says which one it is. Nothing where the tab has no actions.
 */
/**
 * LABIB: New chat, a thread list's one action, sits at the row's start (owner, wave 2 #13): the left in English and the
 * right in Arabic, where a reader of the list begins, over the threads' titles that start there too.
 */
export const NEW_CHAT_ROW = 'justify-start';

export function PanelHeader({ actions, className }: { actions?: ReactNode; className?: string }) {
  if (!actions) return null;
  return <div className={cn('flex min-h-7 shrink-0 items-center justify-end gap-1 px-4 pb-2.5', className)}>{actions}</div>;
}
