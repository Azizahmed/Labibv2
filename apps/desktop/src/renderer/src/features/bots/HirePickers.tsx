/**
 * LABIB: the pickers the New agent page changes an agent's model, permissions and folder with (@labib/ui hireStore
 * `HirePickers`): the ones its side panel has (BotPanel.tsx), on Settings' choices for new agents until one is picked. The
 * folder has no picker there: the same button opens this computer's folder window, or a cloud computer's folders under it.
 */
import { useRef, useState } from 'react';
import { offersFastMode } from '@appubot/protocol';
import type { HirePickers, ModelChoice } from '@labib/ui/hire';
import { ChevronDown, Folder, X } from '../../components/ui/icons';
import { Icon, Popover, cn } from '../../components/ui';
import { useStore } from '../../lib/store';
import { CHROME_TRIGGER, ModelPicker, type ModelPick } from '../providers/ModelPicker';
import { PermissionPicker } from '../providers/PermissionPicker';

/** a picker at a card row's end, as in the side panel: the row's own type, its chevron on the row's edge, a long name cut short */
const ROW = '-me-2 [&>button]:text-ui [&_.truncate]:min-w-0 [&_.truncate]:shrink';

/** What the page keeps once `pick` is made on `engine`: a model always with its engine, fast mode only where it is offered. */
export function modelAfter(value: ModelChoice, engine: string, pick: ModelPick): ModelChoice {
  const providerId = pick.providerId ?? (pick.modelId !== undefined ? engine : value.providerId);
  const moved = pick.providerId !== undefined && pick.providerId !== engine;
  const fast = pick.fast ?? value.fast;
  return {
    providerId,
    modelId: pick.modelId ?? (moved ? '' : value.modelId),
    effort: pick.effort ?? value.effort,
    fast: fast && !offersFastMode(providerId ?? engine) ? undefined : fast,
  };
}

const Model: HirePickers['Model'] = ({ value, engine, onChange, label, field }) => {
  const settings = useStore((s) => s.settings);
  const fallback = settings?.defaultProviderId ?? 'claude-code';
  const on = value.providerId ?? engine ?? fallback;
  const defaultEffort = settings?.defaultEffort ?? 'medium';
  return (
    <ModelPicker
      context="bot"
      variant={field ? 'field' : 'chrome'}
      side="bottom"
      align={field ? 'start' : 'end'}
      className={field ? undefined : ROW}
      label={label}
      providerId={on}
      // Settings' model belongs to its own engine; another one starts on its own default
      modelId={value.modelId ?? (on === fallback ? settings?.defaultModelId ?? '' : '')}
      effort={value.effort ?? defaultEffort}
      defaultEffort={defaultEffort}
      fast={value.fast ?? settings?.defaultFast ?? false}
      fastAvailable={offersFastMode(on)}
      onChange={(pick) => onChange(modelAfter(value, on, pick))}
    />
  );
};

const Permission: HirePickers['Permission'] = ({ engine, value, onChange, label }) => {
  const fallback = useStore((s) => s.settings?.defaultProviderId ?? 'claude-code');
  return <PermissionPicker generic variant="chrome" side="bottom" align="end" className={ROW} label={label} providerId={engine ?? fallback} value={value} onChange={onChange} />;
};

const FolderPicker: HirePickers['Folder'] = ({ text, label, onOpen, onClear, clearLabel, children }) => {
  const [open, setOpen] = useState(false);
  const anchor = useRef<HTMLSpanElement>(null);
  return (
    <>
      <span ref={anchor} className={cn('inline-flex min-w-0 items-center', ROW)}>
        <button type="button" aria-label={`${label}: ${text}`} aria-haspopup="dialog" aria-expanded={onOpen ? undefined : open} onClick={onOpen ?? (() => setOpen((o) => !o))} className={CHROME_TRIGGER} data-folder-picker>
          <Icon icon={Folder} size={14} className="shrink-0" />
          <span className="truncate text-fg"><bdi>{text}</bdi></span>
          <Icon icon={ChevronDown} size={12} className="ms-0.5 shrink-0 text-muted opacity-70" />
        </button>
        {onClear ? (
          <button type="button" aria-label={clearLabel} title={clearLabel} onClick={onClear} className="ab-press grid size-6 shrink-0 place-items-center rounded-control text-muted hover:text-fg focus-visible:outline-none focus-visible:shadow-[0_0_0_2px_var(--ab-ring)]">
            <Icon icon={X} size={12} />
          </button>
        ) : null}
      </span>
      <Popover open={open} onClose={() => setOpen(false)} anchor={anchor} side="bottom" align="end" label={label} className="squircle w-[320px] rounded-card p-3.5">
        {children(() => setOpen(false))}
      </Popover>
    </>
  );
};

export const hirePickers: HirePickers = { Model, Permission, Folder: FolderPicker };
