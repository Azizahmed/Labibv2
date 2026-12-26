/**
 * The top of a bot's side panel: its avatar, name and job, each changed where it stands (there is no editor dialog).
 * Under the pointer a light rounded-rect fill shows behind the avatar, darker while its picker is open (no pencil, and
 * no ring round the avatar's outline, which stayed put while the avatar moved: the owner's call, 2026-11-27), and a
 * click opens the look picker (shape, a saved or generated character, colour) in a popover under it; every pick
 * applies at once, so the avatar is its own preview. The name and the job turn into a field on a click: Enter or
 * leaving saves, Esc puts it back.
 */
import { useEffect, useRef, useState } from 'react';
import type { Bot } from '@appubot/protocol';
import { BotAvatar, Popover, cn } from '../../components/ui';
import { updateBot } from '../../lib/actions';
import { faceOf } from '@labib/ui/BotAvatar'; // LABIB: the look picker is Labib's face picker (labib/packages/ui), not AppuBot's shapes and characters
import { FacePicker } from '@labib/ui/FacePicker';
import { FaceRing } from '@labib/ui/FaceRing'; // LABIB: the ring around the face (AppuBot dropped OutlineRing)
// LABIB: the hero's words in the interface's language (labib.ft.bot.*, ar-features)
import { t } from '@appubot/chat-core';
import { iso } from '@labib/ui/appWords';
import { useLabibAgent } from './LabibAgentHost'; // LABIB: Labib's own agent: fixed name (leader star is on its avatar)
import { jobWords } from '@labib/ui/chatWords'; // the first bot's job, as the chat's rows say it
import { ROLE_LIMITS, roleProblem } from '@appubot/protocol'; // LABIB: the role line's rule (wave 2 item 3)
import { pushToast } from '../../lib/store';

const NAME_MAX = 60;
const JOB_MAX = 120;

function HeroAvatar({ bot, working }: { bot: Bot; working: boolean }) {
  const isLabib = useLabibAgent(bot.id);
  const [open, setOpen] = useState(false);
  const anchor = useRef<HTMLSpanElement>(null);
  // the avatar cheers at each pick
  const [cheer, setCheer] = useState<number | undefined>(undefined);
  useEffect(() => { setOpen(false); setCheer(undefined); }, [bot.id]);
  // LABIB: the highlight is a plain round ring (the face has no AppuBot body to follow), and a pick saves the bot's face
  const pick = (avatarStyle: ReturnType<typeof faceOf>) => {
    void updateBot(bot, { avatarStyle }, { errorTitle: t('labib.ft.bot.lookFailed') });
    setCheer((n) => (n ?? 0) + 1);
  };
  return (
    <span ref={anchor} className="relative inline-flex">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-label={t('labib.ft.bot.changeLook', { name: iso(bot.name) }) /* LABIB: in the interface's language */}
        aria-haspopup="dialog"
        aria-expanded={open}
        className={cn(
          'no-drag relative inline-flex rounded-[24px] p-2 outline-none focus-visible:shadow-[inset_0_0_0_2px_var(--ab-ring)]',
          open ? 'bg-[color-mix(in_srgb,var(--ab-fg)_9%,transparent)]' : 'hover:bg-[color-mix(in_srgb,var(--ab-fg)_5%,transparent)]',
        )}
      >
        {/* LABIB: Labib's face picker */}
        {/* the highlight is the avatar's own outline, a few px out (LookTile's ring): faint under the pointer,
            darker while its picker is open or it has the keyboard; no pencil and no tile behind it */}
        <FaceRing
          size={72}
          gap={4}
          line={1.5}
          className={cn(
            'top-2 start-2 text-fg transition-opacity duration-150',
            open ? 'opacity-50' : 'opacity-0 group-hover/avatar:opacity-30 group-focus-visible/avatar:opacity-50',
          )}
        />
        <BotAvatar bot={bot} size={72} chief={isLabib || !!bot.chief} mood={working ? 'working' : 'rest'} cheerKey={cheer} className="ab-bot-calm" />
      </button>
      <Popover open={open} onClose={() => setOpen(false)} anchor={anchor} side="bottom" align="start" label={t('labib.ft.bot.look', { name: iso(bot.name) })} className="squircle w-[348px] rounded-card">
        <div className="overflow-y-auto p-3.5">
          {/* LABIB: Labib's face picker */}
          <FacePicker value={faceOf({ bot })} name={bot.name} onChange={pick} />
        </div>
      </Popover>
    </span>
  );
}

/** A line of the hero that is a field once clicked: the name, the job. */
// LABIB: exported, so a team's panel (features/groups/TeamPanel) names its team the same way
export function InlineField({ value, placeholder, label, max, required, onSave, className }: {
  value: string;
  /** what an empty one reads (a job not written yet) */
  placeholder?: string;
  label: string;
  max: number;
  /** an empty edit is put back instead of saved (a bot keeps its name) */
  required?: boolean;
  onSave: (next: string) => void;
  /** the line's type, on both the text and the field */
  className: string;
}) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(value);
  const input = useRef<HTMLInputElement>(null);
  /** the edit ended (saved or cancelled): the blur of the field going away must not save it again */
  const ended = useRef(false);
  const start = () => { ended.current = false; setDraft(value); setEditing(true); };
  useEffect(() => { if (editing) requestAnimationFrame(() => input.current?.select()); }, [editing]);
  const end = (save: boolean) => {
    if (ended.current) return;
    ended.current = true;
    setEditing(false);
    const next = draft.replace(/\s+/g, ' ').trim();
    if (save && next !== value && (next || !required)) onSave(next);
  };
  if (editing) {
    return (
      <input
        ref={input}
        value={draft}
        maxLength={max}
        aria-label={label}
        placeholder={placeholder}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={() => end(true)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && !e.nativeEvent.isComposing) { e.preventDefault(); end(true); }
          else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); end(false); }
        }}
        className={cn('ab-pill no-drag squircle h-7 w-full rounded-control-sm bg-fg/[.06] px-3 text-center outline-none placeholder:text-muted/70 focus:shadow-[inset_0_0_0_1.5px_color-mix(in_srgb,var(--ab-fg)_22%,transparent)]', className)}
      />
    );
  }
  return (
    <button
      type="button"
      onClick={start}
      aria-label={t('labib.ft.bot.field', { label, value: value || placeholder || '' }) /* LABIB: in the interface's language */}
      className={cn('no-drag squircle min-h-7 max-w-full rounded-control-sm px-2 py-0.5 text-center outline-none hover:bg-fg/5 focus-visible:shadow-[0_0_0_2px_var(--ab-ring)]', className)}
    >
      {value ? <span dir="auto" className="line-clamp-2 [overflow-wrap:anywhere]">{value}</span> : <span className="text-muted/70">{placeholder}</span>}
    </button>
  );
}

/**
 * LABIB: a role line changed where it stands (wave 2 item 3): an agent's under its name, or a team's in its panel. The
 * agent writes its own; the person may change it here. More than five words is turned down with a word, not sent.
 */
export function RoleField({ id, value, placeholder, onSave }: { id: string; value: string | undefined; placeholder: string; onSave: (role: string) => void }) {
  return (
    <InlineField
      key={`role:${id}`}
      value={value ?? ''}
      placeholder={placeholder}
      label={t('labib.role.label')}
      max={ROLE_LIMITS.chars}
      onSave={(role) => {
        if (roleProblem(role)) { pushToast({ title: t('labib.role.tooLong'), level: 'error' }); return; }
        onSave(role);
      }}
      className="text-ui font-medium leading-snug text-fg-2"
    />
  );
}

export function BotHero({ bot, working }: { bot: Bot; working: boolean }) {
  const labib = useLabibAgent(bot.id); // LABIB: Labib's own agent: its name is fixed and wears the badge (item 49)
  return (
    <div className="flex w-full flex-col items-center">
      <HeroAvatar bot={bot} working={working} />
      <div className="mt-1.5 flex w-full max-w-[20rem] flex-col items-center gap-0.5">
        {labib ? (
          // LABIB: its name as text, not a field (the core refuses a new one too)
          <h2 className="flex min-h-7 max-w-full items-center justify-center px-2 py-0.5 font-display text-title font-medium tracking-heading text-fg" title={t('labib.labibAgent.nameFixed')}>
            <span className="truncate" dir="auto">{bot.name}</span>
          </h2>
        ) : <InlineField
          key={`name:${bot.id}`}
          value={bot.name}
          label={t('labib.ft.bot.name') /* LABIB: in the interface's language */}
          max={NAME_MAX}
          required
          onSave={(name) => void updateBot(bot, { name }, { errorTitle: t('labib.ft.bot.renameFailed') }) /* LABIB: in the interface's language */}
          className="font-display text-title font-medium tracking-heading text-fg"
        />}
        {/* LABIB: its role line, in at most five words (wave 2 item 3): Labib defaults to its localized 5-word role */}
        <RoleField
          id={bot.id}
          value={labib && (!bot.role?.trim() || bot.role === 'Main Labib office manager' || bot.role === 'الوكيل الرئيسي ومدير مكتب لبيب') ? t('labib.labibAgent.roleLine') : bot.role}
          placeholder={t('labib.role.add')}
          onSave={(role) => void updateBot(bot, { role }, { errorTitle: t('labib.role.failed') })}
        />
        <InlineField
          key={`job:${bot.id}`}
          value={jobWords(bot.job ?? '') /* LABIB: in the interface's language */}
          placeholder={t('labib.ft.bot.addJob')}
          label={t('labib.ft.bot.job')}
          max={JOB_MAX}
          onSave={(job) => void updateBot(bot, { job }, { errorTitle: t('labib.ft.bot.jobFailed') }) /* LABIB: in the interface's language */}
          className="text-ui leading-snug text-muted"
        />
      </div>
    </div>
  );
}
