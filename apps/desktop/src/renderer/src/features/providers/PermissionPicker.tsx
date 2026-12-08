/**
 * The permission mode: a button that names the choice, and a menu with the four choices as cards (Orca's picker:
 * a radio mark, the name in bold, one line on what it does, the chosen one highlighted; `@labib/ui/permissions`).
 * Labib offers Ask first, Accept edits, Auto and Full access on every agent: Claude Code's and Codex's own modes, or
 * Labib's (agent-runtime `PROVIDER_MODES` / `APPROVAL_MODES`, through the modes a session or `providers.choices`
 * reports), named in the interface's language (`modeWords`). Used by the agent's settings (the composer's chat, else
 * the bot) and Settings' default.
 */
import { useRef, useState } from 'react';
import { PERMISSION_CHOICES, permissionChoiceOf, type PermissionChoice, type SessionMode } from '@appubot/protocol';
import { genericModeId, shownMode as sameChoice } from '@appubot/chat-core';
import { ChevronDown, FileEdit, ShieldAlert, ShieldCheck, ShieldQuestion, type IconComponent } from '../../components/ui/icons';
import { Icon, Popover, cn } from '../../components/ui';
import { CHROME_TRIGGER, FIELD_TRIGGER } from './ModelPicker';
import { useChoices } from './useChoices';
import { FullAccessNote } from '@labib/ui/notices'; // LABIB: Full access on an engine the countdown can't hold
// LABIB: the modes' names and the button's own words in the interface's language (release check 6cb8435, Found A)
import { modeKindName, modeWords } from '@labib/ui/appWords';
import { PermissionCards } from '@labib/ui/permissions';
import { useT } from '../../lib/i18n';

const CHOICE_ICON: Record<PermissionChoice, IconComponent> = { default: ShieldQuestion, acceptEdits: FileEdit, auto: ShieldCheck, bypassPermissions: ShieldAlert };

const iconOf = (id: string): IconComponent => CHOICE_ICON[permissionChoiceOf(id) ?? 'auto'];

/** A mode as Labib's own choice, stored as Claude Code's id (`default`, `acceptEdits`, `auto`, `bypassPermissions`); '' when it is none. */
export function genericMode(id: string): string {
  return permissionChoiceOf(id) ?? '';
}

/** `value` as one of `modes`: itself, else the mode for the same choice (Claude Code's `auto` is Codex's `agent`). */
export const shownMode = (modes: readonly SessionMode[], value: string): string => sameChoice(modes, value);

export function PermissionPicker({ providerId, value, onChange, modes: own, generic, variant = 'field', side = 'bottom', align = 'start', label: given, className }: {
  providerId: string;
  value: string;
  onChange: (modeId: string) => void;
  /** the thread's own modes (the composer); otherwise read with `useChoices` */
  modes?: SessionMode[];
  /** store the pick as Claude Code's id (`default`, `acceptEdits`, `auto`, `bypassPermissions`), as Settings' default is */
  generic?: boolean;
  variant?: 'chrome' | 'field';
  side?: 'top' | 'bottom';
  align?: 'start' | 'end';
  label?: string;
  className?: string;
}) {
  const read = useChoices(providerId, !own);
  // LABIB: the four choices' names in the interface's language, as the New agent page names them; before the agent
  // says which modes it has, the button names the saved choice the same way
  const t = useT();
  const label = given ?? t('labib.app.bot.permissions');
  const modes = (own ?? read.modes).map((m) => modeWords(m));
  const [open, setOpen] = useState(false);
  const anchor = useRef<HTMLSpanElement>(null);

  const shown = shownMode(modes, value);
  const current = modes.find((m) => m.id === shown);
  const choice = permissionChoiceOf(shown);
  const name = current?.name ?? (read.loading && !own ? t('labib.app.mode.loading') : choice ? modeKindName(choice) : value || t('labib.app.mode.agentDefault')); // LABIB: in the interface's language
  const pickable = modes.length > 1 || (modes.length === 1 && !current);

  const content = (
    <>
      <Icon icon={iconOf(shown)} size={variant === 'chrome' ? 14 : 15} className={cn('shrink-0', variant === 'field' && 'text-fg-2')} />
      <span className="min-w-0 truncate">{name}</span>
    </>
  );

  if (!pickable) {
    return variant === 'chrome'
      ? <span className={cn(CHROME_TRIGGER, 'hover:bg-transparent hover:text-muted', className)}>{content}</span>
      : <span className={cn('inline-flex w-full min-w-0', className)}><button type="button" disabled aria-label={label} className={FIELD_TRIGGER}>{content}</button></span>;
  }

  // the four in picker order (an agent that lists them otherwise still shows them so), any other mode of its own after
  const order = (m: SessionMode): number => { const c = permissionChoiceOf(m.id); return c ? PERMISSION_CHOICES.indexOf(c) : PERMISSION_CHOICES.length; };
  const cards = [...modes].sort((x, y) => order(x) - order(y)).map((m) => ({
    id: m.id, name: m.name, description: m.description,
    // LABIB: said where Full access is chosen, so switching an agent to it shows what it skips
    note: <FullAccessNote short providerId={providerId} full={permissionChoiceOf(m.id) === 'bypassPermissions'} />,
  }));

  return (
    <>
      <span ref={anchor} className={cn('inline-flex min-w-0', variant === 'field' && 'w-full', className)}>
        <button
          type="button"
          aria-label={label}
          aria-haspopup="dialog"
          aria-expanded={open}
          data-permission-picker
          onClick={() => setOpen((o) => !o)}
          className={variant === 'chrome' ? cn(CHROME_TRIGGER, choice === 'bypassPermissions' && 'text-accent hover:text-accent aria-expanded:text-accent') : FIELD_TRIGGER}
        >
          {content}
          <Icon icon={ChevronDown} size={variant === 'chrome' ? 12 : 14} className={cn('shrink-0 text-muted', variant === 'chrome' ? 'opacity-70' : 'ms-auto')} />
        </button>
      </span>
      <Popover open={open} onClose={() => setOpen(false)} anchor={anchor} side={side} align={align} label={label} className="squircle w-[320px] max-w-[calc(100vw-24px)] rounded-card">
        <PermissionCards
          className="p-2"
          label={label}
          autoFocus
          cards={cards}
          value={shown}
          onPick={(id) => { setOpen(false); onChange(generic ? genericModeId(id) : id); }}
        />
      </Popover>
    </>
  );
}
