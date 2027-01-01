import type { Part } from '@appubot/protocol';
import { AlertCircle, AlertTriangle, Info } from '../../components/ui/icons';
import { Icon, cn } from '../../components/ui';
import { TaskCheck, TaskLabel } from '../../components/rare/TaskCheck';
import { LearnedNotice, isLearnedPart } from '@labib/ui/learning'; // LABIB: the line about what the bot learned, with Undo (labib/packages/ui)
import { call } from '../../lib/actions'; // LABIB: Undo's call
import { Sparkles } from '../../components/ui/icons'; // LABIB: the learned line's mark
import { iso } from '@labib/ui/appWords'; // LABIB
import { modelDisplayName } from '@appubot/protocol'; // LABIB
import { getState, ui } from '../../lib/store'; // LABIB
import { settingAnchorId } from '../settings/nav'; // LABIB
import { t as say } from '../../lib/i18n'; // LABIB: the words in the interface's language (labib.chat.*)

type P<T extends Part['type']> = Extract<Part, { type: T }>;

/** The agent's plan as a quiet checklist (Synara-like muted rows). */
export function PlanChecklist({ part, live }: { part: P<'plan'>; live: boolean }) {
  const done = part.entries.filter((e) => e.status === 'completed').length;
  return (
    <div className="flex flex-col gap-0.5">
      <div className="pb-0.5 text-ui text-muted tabular-nums">{say('labib.chat.plan', { done, total: part.entries.length }) /* LABIB: Arabic */}</div>
      {part.entries.map((e, i) => (
        <div key={i} className="flex items-start gap-2 py-0.5 text-copy leading-5">
          {/* Rare UI's task row: the ring fills and draws its tick, then the words strike through; the step in hand turns its ring */}
          <span className="flex size-5 shrink-0 items-center justify-center">
            <TaskCheck checked={e.status === 'completed'} size={16} accent="var(--ab-success)" dashed busy={e.status === 'in_progress' && live} className={e.status === 'in_progress' ? 'text-fg-2' : undefined} />
          </span>
          <span dir="auto" className="min-w-0 flex-1 pt-px">{/* LABIB: a step's words in their own direction */}
            <TaskLabel struck={e.status === 'completed'} className={e.status === 'completed' ? 'text-muted' : e.status === 'in_progress' ? 'text-fg' : 'text-fg-2'}>{e.content}</TaskLabel>
          </span>
        </div>
      ))}
    </div>
  );
}

/** LABIB: a model's name as the pickers show it */
const modelName = (providerId: string, id: string): string =>
  getState().threads.find((x) => x.providerId === providerId && x.models.some((m) => m.id === id))?.models.find((m) => m.id === id)?.name ?? modelDisplayName(id);

/** A one-line system notice; warnings and errors carry a tinted icon. */
export function Notice({ part }: { part: P<'system'> }) {
  // LABIB: what the bot learned from the chat on its own (`learned`): Labib's line, with Undo
  if (isLearnedPart(part)) return <LearnedNotice part={part} call={call} icon={<Icon icon={Sparkles} size={14} />} />;
  const gone = part.model?.gone; // LABIB: the model the person chose is no longer there
  const tone = { info: { icon: Info, cls: 'text-muted' }, warning: { icon: AlertTriangle, cls: 'text-warning' }, error: { icon: AlertCircle, cls: 'text-danger' } }[part.level];
  return (
    <p className="flex items-start gap-2 text-ui leading-5 text-muted">
      <Icon icon={tone.icon} size={14} className={cn('mt-[3px]', tone.cls)} />
      <span dir="auto" className="selectable min-w-0 break-words">
        {gone ? say('labib.chat.modelGone', { asked: iso(gone), model: iso(part.model?.modelId ? modelName(part.model.providerId, part.model.modelId) : say('labib.chat.modelGone.other')) }) : part.text /* LABIB: dir=auto */}
        {gone ? <> <button type="button" className="font-medium text-fg-2 underline underline-offset-2 hover:text-fg" onClick={() => ui.openSettings('general', settingAnchorId(say('general.agents')))}>{say('labib.chat.modelGone.pick')}</button></> : null}
      </span>
    </p>
  );
}
