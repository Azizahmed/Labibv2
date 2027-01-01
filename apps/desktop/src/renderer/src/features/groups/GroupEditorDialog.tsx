// New / edit group (features/groups): its name, which bots are in it (a checklist with their avatars; chiefs marked)
// and who leads it: a chief member (the user's messages go to the lead, who hands work out with @Name), or nobody
// (every member answers the user). Settings' cards: the name, a switch per bot, the lead as a row with its menu.
import { useEffect, useState, type FormEvent } from 'react';
import { GROUP_HOPS_LIMIT, groupHopsDefault } from '@appubot/protocol';
import { CHIEF_BADGE } from '@appubot/chat-core';
import { ChevronDown, Minus, Plus, Star } from '../../components/ui/icons';
import { BotAvatar, Button, CardRow, CardSection, Dialog, FIELD_HINT, Icon, Menu, SettingsCard, Switch, cn } from '../../components/ui';
import { useStore } from '../../lib/store';
import { createGroup, updateGroup } from './groups';
import { t } from '../../lib/i18n'; // LABIB: the dialog in the interface's language (labib.ft.gr.*)

/** LABIB: "−  9  +", the room's message limit between its agents, 1 to `GROUP_HOPS_LIMIT` */
function HopsStepper({ value, onChange }: { value: number; onChange: (n: number) => void }) {
  return (
    <div className="ab-pill squircle inline-flex h-8 items-center overflow-hidden rounded-control bg-surface-2">
      <Button type="button" size="icon-sm" variant="ghost" icon={Minus} aria-label={t('labib.ft.gr.hopsFewer')} disabled={value <= 1} onClick={() => onChange(value - 1)} className="rounded-e-none" />
      <output aria-label={t('labib.ft.gr.hops')} className="min-w-[40px] border-x border-[var(--ab-hairline)] px-2 text-center text-copy leading-[30px] font-medium text-fg tabular-nums">{value}</output>
      <Button type="button" size="icon-sm" variant="ghost" icon={Plus} aria-label={t('labib.ft.gr.hopsMore')} disabled={value >= GROUP_HOPS_LIMIT} onClick={() => onChange(value + 1)} className="rounded-s-none" />
    </div>
  );
}

export function GroupEditorDialog({ open, onClose, groupId, withBotId }: { open: boolean; onClose: () => void; groupId?: string; withBotId?: string }) {
  const group = useStore((s) => (groupId ? s.groups.find((g) => g.id === groupId) : undefined));
  const bots = useStore((s) => s.bots);
  const [name, setName] = useState('');
  const [botIds, setBotIds] = useState<string[]>([]);
  const [leadId, setLeadId] = useState('');
  // LABIB: the room's own message limit between its agents; undefined: the default, 3 per member (`groupHopsMax`)
  const [hops, setHops] = useState<number | undefined>(undefined);
  const [saving, setSaving] = useState(false);
  useEffect(() => {
    if (!open) return;
    setName(group?.name ?? '');
    // made from a bot's menu: that bot to start with, the others picked here
    setBotIds(group?.botIds ?? (withBotId && bots.some((b) => b.id === withBotId) ? [withBotId] : bots.slice(0, Math.min(3, bots.length)).map((b) => b.id)));
    setLeadId(group?.leadId ?? '');
    setHops(group?.hopsMax);
  }, [open, group?.id, withBotId]); // eslint-disable-line react-hooks/exhaustive-deps
  const toggle = (id: string) => setBotIds((l) => (l.includes(id) ? l.filter((x) => x !== id) : [...l, id]));
  const members = botIds.map((id) => bots.find((b) => b.id === id)).filter((b): b is NonNullable<typeof b> => !!b);
  const firstChief = members.find((b) => b.chief);
  // LABIB: a room is two agents or more; one made before this rule can still be edited
  const enough = botIds.length >= (group ? Math.min(2, group.botIds.length) : 2);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!name.trim() || !enough) return;
    setSaving(true);
    const lead = leadId && botIds.includes(leadId) ? leadId : '';
    // LABIB: the hop limit only when it changed (0: back to the default), so a computer from before it isn't sent one
    const r = group
      ? await updateGroup(group.id, { name: name.trim(), botIds, leadId: lead, ...(hops !== group.hopsMax ? { hopsMax: hops ?? 0 } : {}) })
      : await createGroup({ name: name.trim(), botIds, ...(lead ? { leadId: lead } : {}), ...(hops ? { hopsMax: hops } : {}) });
    setSaving(false);
    if (r) onClose();
  };
  const leadBot = members.find((b) => b.id === leadId);
  const leadLabel = leadBot ? leadBot.name : firstChief ? firstChief.name : t('labib.ft.gr.nobody'); // LABIB: Arabic
  return (
    <Dialog
      open={open}
      onClose={onClose}
      size="md"
      // LABIB: Arabic
      title={t(group ? 'labib.ft.gr.editTitle' : 'labib.ft.gr.newTitle')}
      description={t('labib.ft.gr.description')}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>{t('labib.ft.gr.cancel')}</Button>
          <Button variant="primary" type="submit" form="group-editor" loading={saving} disabled={!name.trim() || !enough}>{t(group ? 'labib.ft.gr.save' : 'labib.ft.gr.make')}</Button>
        </>
      }
    >
      <form id="group-editor" onSubmit={(e) => void submit(e)} className="flex flex-col gap-5">
        {/* LABIB: Arabic; the name in its own direction */}
        <CardSection title={t('labib.ft.gr.name')}>
          <input
            dir="auto"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder={t('labib.ft.gr.namePlaceholder')}
            aria-label={t('labib.ft.gr.name')}
            autoFocus
            data-autofocus
            maxLength={80}
            className="block w-full bg-transparent px-4 py-3 text-copy text-fg outline-none placeholder:text-muted/60"
          />
        </CardSection>
        {/* LABIB: Arabic */}
        <CardSection title={t('labib.ft.gr.bots')} action={bots.length ? <span className="text-note text-muted tabular-nums">{t('labib.ft.gr.picked', { picked: botIds.length, total: bots.length })}</span> : null}>
          {bots.length ? bots.map((b) => {
            const on = botIds.includes(b.id);
            return (
              <div key={b.id} onClick={() => toggle(b.id)} className="flex cursor-default items-center gap-3 px-4 py-2.5 hover:bg-fg/[.025]">
                <BotAvatar bot={b} size={26} still />
                <span className="flex min-w-0 flex-1 flex-col">
                  <span className="flex items-center gap-1.5 text-copy font-medium text-fg">
                    {b.name}
                    {b.chief ? <span className="inline-flex items-center gap-0.5 text-[11px] font-normal text-muted"><span className="inline-flex" style={{ color: CHIEF_BADGE.gold }}><Icon icon={Star} size={11} /></span>{t('labib.ft.gr.chief') /* LABIB: Arabic */}</span> : null}
                  </span>
                  {b.job ? <span className="truncate text-note text-muted">{b.job}</span> : null}
                </span>
                <span onClick={(e) => e.stopPropagation()}><Switch checked={on} onChange={() => toggle(b.id)} label={t('labib.ft.gr.inGroup', { name: b.name }) /* LABIB: Arabic */} /></span>
              </div>
            );
          }) : <div className={cn('px-4 py-3', FIELD_HINT)}>{t('labib.ft.gr.makeBotFirst') /* LABIB: Arabic */}</div>}
        </CardSection>
        {bots.length && !enough ? <p className={cn('-mt-3 px-4', FIELD_HINT)}>{t('labib.ft.gr.pickTwo')}</p> : null}
        <SettingsCard>
          <CardRow title={t('labib.ft.gr.lead') /* LABIB: Arabic */}>
            <Menu
              align="end"
              trigger={(p) => (
                <button {...p} type="button" aria-label={t('labib.ft.gr.leadLabel', { name: leadLabel }) /* LABIB: Arabic */} className="flex h-8 items-center gap-1.5 ab-pill squircle rounded-control px-2 text-copy text-fg hover:bg-fg/5 aria-expanded:bg-fg/5">
                  {leadBot ?? firstChief ? <BotAvatar bot={(leadBot ?? firstChief)!} size={18} still /> : null}
                  <span className="max-w-[12rem] truncate">{leadLabel}</span>
                  <Icon icon={ChevronDown} size={13} className="text-muted" />
                </button>
              )}
              items={[
                { label: firstChief ? t('labib.ft.gr.firstChief', { name: firstChief.name }) : t('labib.ft.gr.nobody') /* LABIB: Arabic */, current: !leadBot, hint: !leadBot ? '✓' : undefined, onSelect: () => setLeadId('') },
                ...members.map((b) => ({ label: b.name, leading: <BotAvatar bot={b} size={16} still />, current: leadBot?.id === b.id, hint: leadBot?.id === b.id ? '✓' : undefined, onSelect: () => setLeadId(b.id) })),
              ]}
            />
          </CardRow>
          {/* LABIB: how many messages the agents send each other after the person's before the room pauses (3 per member by default) */}
          <CardRow title={t('labib.ft.gr.hops')} description={hops === undefined ? t('labib.ft.gr.hopsDefault') : t('labib.ft.gr.hopsCustom', { members: botIds.length, n: groupHopsDefault(botIds.length) })}>
            {hops !== undefined ? <Button variant="ghost" size="sm" onClick={() => setHops(undefined)}>{t('labib.ft.gr.hopsReset')}</Button> : null}
            <HopsStepper value={hops ?? groupHopsDefault(botIds.length)} onChange={setHops} />
          </CardRow>
        </SettingsCard>
      </form>
    </Dialog>
  );
}
