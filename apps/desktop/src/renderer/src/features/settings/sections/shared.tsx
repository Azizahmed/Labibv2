import type { ReactNode } from 'react';
import { Button, Icon, SETTINGS_CARD, SETTINGS_ROW, SETTINGS_ROW_DESCRIPTION, SETTINGS_ROW_TITLE, SETTINGS_SECTION_TITLE, SettingsCard, Spinner, cn } from '../../../components/ui';
import { AlertCircle, RotateCw } from '../../../components/ui/icons';
import { settingAnchorId } from '../nav';
import { titleWords } from '../settingsWords'; // LABIB: the titles in the interface's language (the search's, and Settings' own: العربية 6)
import { heading } from '@labib/ui/kashida'; // LABIB: a heading's مدة
import { IS_MAC, PLATFORM } from '../../../lib/platform';
import { t } from '../../../lib/i18n';

export const showInFolderLabel = (): string => t(IS_MAC ? 'common.revealMac' : PLATFORM === 'win32' ? 'common.revealWin' : 'common.revealLinux');

/** Change settings at once and persist them, in order, putting them back only if the computer refuses (lib/choices.ts). */
export { updateSettings } from '../../../lib/choices';

/* T3 Code's settings tokens and card live in components/ui (SettingsCard.tsx), shared with the dialogs. */
export {
  SETTINGS_CARD, ROW_DIVIDERS, SETTINGS_ROW, SETTINGS_ROW_TITLE, SETTINGS_ROW_DESCRIPTION, SETTINGS_SECTION_TITLE,
  SettingsCard, SettingsSegmented,
} from '../../../components/ui';

/** A labelled group of settings: section label (+ optional action and blurb) above a card. */
// LABIB: said in the interface's language, numbers and names set apart (billing-arabic)
export function SettingsGroup({ title, leading, description, action, children, className, bare, anchor }: {
  title?: string; leading?: ReactNode; description?: ReactNode; action?: ReactNode; children: ReactNode; className?: string;
  /** render children without the card (they bring their own) */
  bare?: boolean;
  /** LABIB: the English title the search lands on (nav.ts), when the title shown is in the interface's language */
  anchor?: string;
}) {
  const at = anchor ?? title; // LABIB: in the interface's language
  const said = heading(title ? titleWords(title) : ''); // LABIB: drawn with its مدة («اللغــة»), read out without it; the anchor stays the English one
  return (
    // LABIB: said in the interface's language, numbers and names set apart (billing-arabic)
    <section id={at ? settingAnchorId(at) : undefined} className={cn('flex scroll-mt-24 flex-col gap-[9px] not-first:mt-7', className)}>
      {title ? (
        <div className="flex min-h-4 items-end justify-between gap-4 px-[13px]">
          <h2 aria-label={said['aria-label']} className={cn(SETTINGS_SECTION_TITLE, Boolean(leading) && 'flex items-center gap-2')}>
            {leading}
            {said.children}
          </h2>
          {action ? <div className="-my-1.5 flex items-center justify-end">{action}</div> : null}
        </div>
      ) : null}
      {description ? <p className="px-[13px] text-[13px] leading-4 text-muted">{description}</p> : null}
      {bare ? children : <SettingsCard>{children}</SettingsCard>}
    </section>
  );
}

/** One title/description + control row inside a settings card. */
export function SettingRow({ title, description, children, className, controlClassName }: {
  title: ReactNode; description?: ReactNode; children?: ReactNode; className?: string;
  /** the control's column: e.g. let a wide control shrink (its own labels truncating) rather than squeeze the title */
  controlClassName?: string;
}) {
  return (
    <div id={typeof title === 'string' ? settingAnchorId(title) : undefined} className={cn(SETTINGS_ROW, 'scroll-mt-24', className)}>
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between sm:gap-8">
        <div className="min-w-0 flex-1 space-y-1">
          <div className="flex min-h-5 items-center gap-1.5">
            {/* LABIB: in the interface's language; the anchor above stays the English one */}
            <h3 className={SETTINGS_ROW_TITLE}>{typeof title === 'string' ? titleWords(title) : title}</h3>
          </div>
          {description ? <p className={SETTINGS_ROW_DESCRIPTION}>{description}</p> : null}
        </div>
        {children ? <div className={cn('flex w-full shrink-0 items-center gap-2 sm:w-auto sm:justify-end', controlClassName)}>{children}</div> : null}
      </div>
    </div>
  );
}

/** Read-only value row: the label as a row title, the value where a control would sit. */
export function InfoRow({ label, children, mono }: { label: ReactNode; children: ReactNode; mono?: boolean }) {
  return (
    <div className={cn(SETTINGS_ROW, 'flex min-h-[45px] items-center justify-between gap-4')}>
      <div className={cn(SETTINGS_ROW_TITLE, 'shrink-0')}>{label}</div>
      <div className={cn('selectable flex min-w-0 justify-end text-end text-copy leading-snug break-words text-muted', mono && 'font-mono text-note')}>
        {children}
      </div>
    </div>
  );
}

/** Dashed placeholder block for empty / status copy. */
export function SettingsEmptyState({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <div className={cn('rounded-card border border-dashed border-border-subtle bg-transparent px-4 py-10 text-center text-copy leading-snug text-muted', className)}>
      {children}
    </div>
  );
}

export function SectionLoading() {
  return (
    <div className="flex h-40 items-center justify-center text-muted">
      <Spinner size={20} />
    </div>
  );
}

/** A read that failed: one quiet line in a card, and Try again beside it. */
export function SettingsError({ children, onRetry }: { children: ReactNode; onRetry?: () => void }) {
  return (
    <div role="alert" className={cn(SETTINGS_CARD, 'settings-error')}>
      <div className={cn(SETTINGS_ROW, 'flex items-center gap-3')}>
        <Icon icon={AlertCircle} size={16} className="shrink-0 text-muted" />
        <span className="min-w-0 flex-1 text-copy leading-5 text-fg-2">{children}</span>
        {onRetry ? <Button size="sm" variant="secondary" icon={RotateCw} onClick={onRetry}>{t('cloud.tryAgain')}</Button> : null}
      </div>
    </div>
  );
}

export function KeyCaps({ keys, label, className }: { keys: readonly string[]; label?: string; className?: string }) {
  return (
    <span role={label ? 'img' : undefined} aria-label={label} className={cn('inline-flex items-center gap-1', className)}>
      {keys.map((k, i) => <kbd key={i} className="settings-key">{k}</kbd>)}
    </span>
  );
}
