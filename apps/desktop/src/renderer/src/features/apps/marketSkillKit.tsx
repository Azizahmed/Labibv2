/**
 * LABIB: a Marketplace skill's look and its one control, shared by the Skills section (MarketSkills.tsx) and the brief
 * panel (MarketBrief.tsx): the tile of its shelf, and "On N of M" (or + Add) with the picker of which agents have it.
 */
import { useRef, useState } from 'react';
import type { Bot as BotRecord, Skill } from '@appubot/protocol';
import { bundledCatalogue, catalogueSkillText, holders, type Shelf as ShelfId } from '@labib/ui/market';
import {
  BarChart3, BookOpen, Code, FileText, Target, User, CircleCheck, type LucideIcon,
} from '../../components/ui/icons';
import { BotAvatar, Icon, Popover, Spinner, Switch, cn } from '../../components/ui';
import { errorMessage, rpc } from '../../lib/gateway';
import { useLocale, useT } from '../../lib/i18n';
import { pushToast, setState, ui, upsertBy, useStore } from '../../lib/store';
import { skillKey } from '../skills/SkillsPanel';
import { AddPill, PILL } from './marketKit';

/** A shelf's colour and mark, so a skill's tile says what kind of work it is at a glance. */
export const SHELF_LOOK: Record<ShelfId, { icon: LucideIcon; bg: string }> = {
  productivity: { icon: CircleCheck, bg: '#c96a2b' },
  writing: { icon: FileText, bg: '#6a4fb3' },
  code: { icon: Code, bg: '#2f6fd1' },
  research: { icon: BarChart3, bg: '#1f8a7a' },
  business: { icon: Target, bg: '#c0447a' },
  personal: { icon: User, bg: '#4f8a2e' },
  other: { icon: BookOpen, bg: '#6b7280' },
};

export function SkillTile({ icon, bg, size = 40 }: { icon: LucideIcon; bg?: string; size?: number }) {
  return (
    <span
      aria-hidden
      className={cn('squircle flex shrink-0 items-center justify-center', bg ? 'text-white' : 'bg-surface-2 text-fg-2 shadow-[inset_0_0_0_1px_var(--ab-hairline)]')}
      style={{ width: size, height: size, borderRadius: Math.round(size / 4), ...(bg ? { background: bg } : {}) }}
    >
      <Icon icon={icon} size={Math.round(size * 0.45)} />
    </span>
  );
}

/**
 * Where a skill's text comes from when it is switched on for another agent. `package`: a skill the person uploaded
 * (MarketUpload.tsx), installed whole with its files (`skills.install`).
 */
export type TextSource =
  | { kind: 'catalogue'; id: string } | { kind: 'held'; name: string } | { kind: 'given'; name: string; description: string; body: string }
  | { kind: 'package'; name: string; fileName: string; data: string };

const codeOf = (e: unknown): string | undefined => (e && typeof e === 'object' && typeof (e as { code?: unknown }).code === 'string' ? (e as { code: string }).code : undefined);

/**
 * A skill one agent has, given to another: its folder copied whole (its scripts and references too: `skills.install
 * from`); a computer from before that method gets its SKILL.md alone, as before.
 */
async function copyHeld(name: string, from: string, to: string): Promise<Skill> {
  try {
    const [saved] = await rpc('skills.install', { botIds: [to], from: { botId: from, name } });
    if (saved) return saved;
  } catch (e) {
    if (codeOf(e) !== 'unknown_method') throw e;
  }
  const k = await rpc('skills.get', { botId: from, name });
  return rpc('skills.save', { botId: to, name: k.name, description: k.description, body: k.body ?? '' });
}

/** The text to write: the catalogue's, a copy of an agent's that has it, or what was read from a link. */
async function textOf(src: Exclude<TextSource, { kind: 'package' }>, lang: 'en' | 'ar', from: string | undefined): Promise<{ name: string; description: string; body: string }> {
  if (src.kind === 'catalogue') return catalogueSkillText(bundledCatalogue(), src.id, lang);
  if (src.kind === 'given') return src;
  if (!from) throw new Error('no agent has it');
  const k = await rpc('skills.get', { botId: from, name: src.name });
  return { name: k.name, description: k.description, body: k.body ?? '' };
}

/**
 * The agents that have a skill, each with a switch: on writes the skill into that agent's folder, off removes it there
 * (the last copy of a skill not from the catalogue asks first: nothing else has its text).
 */
function AgentPicker({ name, title, source, held, anchor, open, onClose, removable }: {
  name: string; title: string; source: TextSource; held: readonly Skill[]; anchor: React.RefObject<HTMLElement | null>; open: boolean; onClose: () => void;
  /** the last copy may go without asking (the catalogue still has it) */
  removable: boolean;
}) {
  const t = useT();
  const lang = useLocale() === 'ar' ? 'ar' : 'en';
  const bots = useStore((s) => s.bots);
  const have = holders(held, name);
  const [busy, setBusy] = useState<string | null>(null);

  const failed = (bot: BotRecord, e: unknown) => pushToast({
    level: 'error',
    title: codeOf(e) === 'conflict' ? t('labib.market.skills.taken', { name: title, bot: bot.name }) // LABIB w4: never replaced without asking
      : codeOf(e) === 'unknown_method' ? t('labib.market.skills.needsUpdate')
        : t('labib.market.skills.failed', { name: title, bot: bot.name, error: errorMessage(e) }),
  });

  const turnOn = async (bot: BotRecord) => {
    setBusy(bot.id);
    try {
      const from = [...have][0];
      // LABIB w4: an uploaded skill goes whole (its files too); one an agent has is copied whole from it
      const saved = source.kind === 'package'
        ? (await rpc('skills.install', { botIds: [bot.id], package: { fileName: source.fileName, data: source.data } }))[0]!
        : source.kind === 'held' && from
          ? await copyHeld(source.name, from, bot.id)
          : await textOf(source as Exclude<TextSource, { kind: 'package' }>, lang, from).then((text) => rpc('skills.save', { botId: bot.id, name: text.name, description: text.description, body: text.body }));
      setState((s) => ({ skills: upsertBy(s.skills, saved, skillKey) }));
    } catch (e) { failed(bot, e); }
    setBusy(null);
  };
  const remove = async (bot: BotRecord) => {
    setBusy(bot.id);
    try {
      await rpc('skills.delete', { botId: bot.id, name });
      setState((s) => ({ skills: s.skills.filter((k) => !(k.name === name && k.botId === bot.id)) }));
    } catch (e) { failed(bot, e); }
    setBusy(null);
  };
  const turnOff = (bot: BotRecord) => {
    if (have.size > 1 || removable) { void remove(bot); return; }
    onClose();
    ui.openModal({
      kind: 'confirm', danger: true, title: t('labib.market.skills.lastTitle', { name: title }), body: t('labib.market.skills.lastBody', { bot: bot.name }),
      confirmLabel: t('labib.market.skills.remove'), onConfirm: () => remove(bot),
    });
  };

  return (
    <Popover open={open} onClose={onClose} anchor={anchor} align="end" label={t('labib.market.skills.pick', { name: title })} className="squircle w-[300px] rounded-card">
      <div className="px-3 pt-3 pb-1">
        <p className="text-copy font-semibold text-fg" dir="auto">{t('labib.market.skills.pick', { name: title })}</p>
        <p className="mt-0.5 text-ui leading-snug text-muted">{bots.length ? t('labib.market.skills.pickHint') : t('labib.market.skills.noAgents')}</p>
      </div>
      <ul className="max-h-[320px] overflow-y-auto px-1.5 pb-1.5">
        {bots.map((b) => {
          const on = have.has(b.id);
          return (
            <li key={b.id} className="flex h-10 items-center gap-2.5 rounded-control px-1.5">
              <BotAvatar bot={b} size={26} />
              <span className="min-w-0 flex-1 truncate text-copy text-fg" dir="auto">{b.name}</span>
              {busy === b.id ? <Spinner size={14} className="text-muted" /> : null}
              <Switch checked={on} disabled={busy !== null} label={b.name} onChange={(v) => { if (v) void turnOn(b); else turnOff(b); }} />
            </li>
          );
        })}
      </ul>
    </Popover>
  );
}

/** "On 1 of 3" with the faces of the agents that have it, or + Add when none does: either opens the picker. */
export function SkillAction({ name, title, source, held, removable }: { name: string; title: string; source: TextSource; held: readonly Skill[]; removable: boolean }) {
  const t = useT();
  const bots = useStore((s) => s.bots);
  const [open, setOpen] = useState(false);
  const anchor = useRef<HTMLSpanElement>(null);
  const have = holders(held, name);
  const faces = bots.filter((b) => have.has(b.id)).slice(0, 3);
  return (
    <span ref={anchor} className="inline-flex shrink-0">
      {have.size ? (
        <button type="button" aria-haspopup="dialog" aria-expanded={open} onClick={() => setOpen((v) => !v)} className={cn(PILL, 'bg-transparent ps-2 pe-2.5 font-medium hover:bg-surface-2')}>
          <span className="flex -space-x-1.5 rtl:space-x-reverse">{faces.map((b) => <BotAvatar key={b.id} bot={b} size={18} />)}</span>
          <span className="tabular-nums">{t('labib.market.skills.on', { count: have.size, total: bots.length })}</span>
        </button>
      ) : (
        <AddPill label={t('labib.market.add')} onClick={() => setOpen((v) => !v)} />
      )}
      <AgentPicker name={name} title={title} source={source} held={held} anchor={anchor} open={open} onClose={() => setOpen(false)} removable={removable} />
    </span>
  );
}
