/**
 * Settings › Transfer (shown while an AppuBot computer is on screen, the person's own or a team's): copy bots, their
 * memory, skills and chats, and this Mac's shared skills from this Mac to it. It opens with every bot ticked and
 * opened, all of its parts with it (a bot whose name is already there starts unticked). One way only, Mac → cloud; the Mac keeps
 * everything it has. The Mac packs each bot (`bots.export` with the parts picked), this window carries the bundle over
 * the Move dialog's path (the Mac's gateway, then the cloud's end-to-end channel) and the cloud unpacks it with the
 * `bots.import` every image has. Beside the bots (`features/transfer/CarryGroups.tsx`): this Mac's Vault, git's name,
 * email and GitHub sign-in, and the folders here its bots may read. Agent sign-ins, apps and Telegram never travel.
 * Groups (2026-11-15): this Mac's groups, made there from the bots that come (or are there already) with their lead,
 * model and, where the computer takes it, their chat history; shown only where the computer has groups.
 * Plan and run: `features/transfer/transferPlan.ts`, held by `useTransfer`.
 */
import type { Bot, ExportableBot, Group } from '@appubot/protocol';
import { AlertTriangle, CircleCheck, LockKeyhole, RotateCw } from '../../../components/ui/icons';
import { BotAvatar, Button, Checkbox, Icon, Select, Spinner, Switch, cn } from '../../../components/ui';
import { useMacName } from '../../../lib/macName';
import { useCloudLink } from '../../cloud/cloudClient';
import { useThisComputer } from '../../cloud/thisComputer';
import {
  copyName, estimateBytes, findClash,
  type BotPick, type ConflictChoice, type Include, type ItemState, type PlanItem,
} from '../../transfer/transferPlan';
// LABIB: the page in the interface's language (labib.app.tr.*), transferPlan's own words said by transferWords
import { groupPlanWords, heldWords, placeWords, plural, problemWords, size, stepWords, summaryWords, trimmedWords } from '../../transfer/transferWords';
import { iso, listWords } from '@labib/ui/appWords';
import { t } from '../../../lib/i18n';
import { GroupMembers } from '../../transfer/GroupMembers';
import { useTransfer } from '../../transfer/useTransfer';
import { GitCarryGroup, MacFilesGroup, VaultCarryGroup } from '../../transfer/CarryGroups';
import { TRANSFER_BOTS_TITLE, TRANSFER_GROUPS_TITLE, TRANSFER_SECRETS_TITLE, TRANSFER_SKILLS_TITLE } from '../nav';
import { SETTINGS_ROW, SETTINGS_ROW_DESCRIPTION, SETTINGS_ROW_TITLE, SectionLoading, SettingRow, SettingsEmptyState, SettingsGroup } from './shared';

/** each part's words: its checkbox label and what it holds (LABIB: in the interface's language) */
function partRows(item: ExportableBot): { part: keyof Include; label: string; detail: string; note?: string }[] {
  const c = t('labib.app.list.comma');
  return [
    { part: 'memory', label: t('labib.app.tr.part.memory'), detail: size(item.memory.bytes) },
    { part: 'skills', label: t('labib.app.tr.part.skills'), detail: item.skills.names.length ? `${plural(item.skills.names.length, 'skill')}${c}${size(item.skills.bytes)}` : t('labib.app.tr.noneYet') },
    { part: 'files', label: t('labib.app.tr.part.files'), detail: item.files.count ? `${plural(item.files.count, 'file')}${c}${size(item.files.bytes)}` : t('labib.app.tr.none') },
    { part: 'routines', label: t('labib.app.tr.part.routines'), detail: item.routines.count ? plural(item.routines.count, 'routine') : t('labib.app.tr.none'), note: t('labib.app.tr.routinesNote') },
    { part: 'chats', label: t('labib.app.tr.part.chats'), detail: item.chats.threads ? `${plural(item.chats.threads, 'chat')}${c}${plural(item.chats.messages, 'message')}${c}${size(item.chats.bytes)}` : t('labib.app.tr.none') },
  ];
}

// LABIB: in the interface's language
const conflictWords = (c: ConflictChoice): string => t(`labib.app.tr.conflict.${c}`);
const CONFLICTS: ConflictChoice[] = ['copy', 'replace', 'skip'];

export function TransferSection() {
  const macName = useMacName();
  const target = useThisComputer();
  const onCloud = useCloudLink((s) => s.computer === 'cloud');
  const { mac: macList, all, loadError, reload, refs, plan, pickOf, setPick, setAll, allSelected, shared, setShared, groups, groupRefs, groupPickOf, setGroupPick, rooms, limit, states, running, ran, failed, finished, run, startOver } = useTransfer();

  // LABIB: in the interface's language, the Mac's name kept whole
  const mac = iso(macName);
  const { target: there, Target: There } = placeWords(target);
  if (!onCloud) return <SettingsEmptyState>{t('labib.app.tr.switchFirst', { mac })}</SettingsEmptyState>;
  if (loadError) {
    return (
      <SettingsEmptyState>
        <div className="flex flex-col items-center gap-3">
          <span>{loadError}</span>
          <Button size="sm" variant="ghost" icon={RotateCw} onClick={reload}>{t('labib.app.tr.tryAgain') /* LABIB: Arabic */}</Button>
        </div>
      </SettingsEmptyState>
    );
  }
  if (!macList || !plan) return <SectionLoading />;


  return (
    <>
      <SettingsGroup
        title={TRANSFER_BOTS_TITLE}
        // LABIB: in the interface's language
        description={t('labib.app.tr.botsDesc', { mac, target: there })}
        action={macList.bots.length && !ran ? <Button size="xs" variant="ghost" onClick={() => setAll(!allSelected)}>{t(allSelected ? 'labib.app.tr.selectNone' : 'labib.app.tr.selectAll')}</Button> : undefined}
      >
        {macList.bots.length ? macList.bots.map((item) => {
          const key = `bot:${item.bot.id}`;
          // once it has run, the rows show that run (the bots it brought are "there" now: no clash with themselves)
          const ranItem = ran?.find((i) => i.key === key);
          return (
            <BotRow
              key={item.bot.id} item={item} pick={pickOf(item.bot.id)} locked={running || !!ran}
              clash={ran ? (ranItem?.kind === 'skip' ? ranItem.clashName : ranItem?.kind === 'bot' && ranItem.mode !== 'new' ? item.bot.name : undefined) : findClash(item.bot.name, refs)?.name}
              copyAs={copyName(item.bot.name, refs.map((r) => r.name))}
              planned={ran ? ranItem : plan.items.find((i) => i.key === key)} state={ranItem ? states[key] : undefined}
              trimmed={ran ? null : trimmedWords(item, pickOf(item.bot.id), limit, there) /* LABIB: Arabic */}
              onPick={(patch) => setPick(item.bot.id, patch)}
            />
          );
        }) : <div className={cn(SETTINGS_ROW, 'text-copy text-muted')}>{t('labib.app.tr.noBots', { mac }) /* LABIB: Arabic */}</div>}
      </SettingsGroup>

      {/* LABIB: in the interface's language */}
      <SettingsGroup title={TRANSFER_SKILLS_TITLE} description={t('labib.app.tr.skillsDesc', { mac, Target: There })}>
        {macList.sharedSkills.length ? (
          <>
            {macList.sharedSkills.map((k) => {
              const on = shared.names.includes(k.name);
              return (
                <label key={k.name} className={cn(SETTINGS_ROW, 'flex cursor-pointer items-start gap-3', ran && 'cursor-default')}>
                  <Checkbox className="mt-px" checked={on} disabled={!!ran} onChange={() => setShared((s) => ({ ...s, names: on ? s.names.filter((n) => n !== k.name) : [...s.names, k.name] }))} />
                  <div className="min-w-0 flex-1 space-y-0.5">
                    <div className={SETTINGS_ROW_TITLE}>{k.name}</div>
                    {k.description ? <p className={cn(SETTINGS_ROW_DESCRIPTION, 'line-clamp-2')}>{k.description}</p> : null}
                  </div>
                  <span className="shrink-0 text-note text-muted tabular-nums">{plural(k.files, 'file')}{t('labib.app.list.comma')}{size(k.bytes) /* LABIB: Arabic */}</span>
                </label>
              );
            })}
            {shared.names.length ? (
              <>
                {/* LABIB: in the interface's language */}
                <SettingRow title={t('labib.app.tr.giveNew')} description={t('labib.app.tr.giveNewDesc')}>
                  <Switch checked={shared.toImported} disabled={!!ran} onChange={(v) => setShared((s) => ({ ...s, toImported: v }))} label={t('labib.app.tr.giveNew')} />
                </SettingRow>
                <SettingRow title={t('labib.app.tr.giveThere', { target: there })} description={refs.length ? t('labib.app.tr.giveThereDesc', { bots: plural(refs.length, 'bot') }) : t('labib.app.tr.noneThere')}>
                  <Switch checked={shared.toExisting} disabled={!!ran || !refs.length} onChange={(v) => setShared((s) => ({ ...s, toExisting: v }))} label={t('labib.app.tr.giveThereLabel')} />
                </SettingRow>
              </>
            ) : null}
          </>
        ) : <div className={cn(SETTINGS_ROW, 'text-copy text-muted')}>{t('labib.app.tr.noShared', { mac }) /* LABIB: Arabic */}</div>}
        {ran?.find((i) => i.kind === 'skills') ? <ItemStatus state={states['shared-skills']} doneText={t('labib.app.tr.addedThere') /* LABIB: Arabic */} /> : null}
      </SettingsGroup>

      {groups.length ? (
        <SettingsGroup
          title={TRANSFER_GROUPS_TITLE}
          // LABIB: in the interface's language
          description={t(rooms ? 'labib.app.tr.groupsDescRooms' : 'labib.app.tr.groupsDesc', { mac, target: there })}
        >
          {groups.map((g) => {
            const key = `group:${g.id}`;
            const ranItem = ran?.find((i) => i.key === key);
            return (
              <GroupRow
                key={g.id} group={g} bots={all.map((b) => b.bot)} selected={groupPickOf(g.id).selected} locked={running || !!ran}
                clash={ran ? undefined : findClash(g.name, groupRefs)?.name}
                planned={(ran ? ranItem : plan.items.find((i) => i.key === key)) as Extract<PlanItem, { kind: 'group' }> | undefined}
                held={ran ? undefined : plan.held[g.id]}
                state={ranItem ? states[key] : undefined} target={there /* LABIB: Arabic */}
                onPick={(v) => setGroupPick(g.id, v)}
              />
            );
          })}
        </SettingsGroup>
      ) : null}

      <div className="flex flex-col gap-3">
        {!ran && plan.problems.length ? <ul className="flex flex-col gap-1.5">{plan.problems.map((p) => <li key={p} className="flex gap-2 text-copy text-danger"><Icon icon={AlertTriangle} size={14} className="mt-0.5 shrink-0" /><span>{problemWords(p) /* LABIB: Arabic */}</span></li>)}</ul> : null}
        {finished ? (
          <div className="flex items-center gap-2 text-copy text-fg">
            <Icon icon={failed.length ? AlertTriangle : CircleCheck} size={16} className={failed.length ? 'text-attention' : 'text-success'} />
            <span>{summaryWords(ran ?? [], states) /* LABIB: Arabic */}.</span>
          </div>
        ) : null}
        <div className="flex items-center justify-end gap-2">
          {/* LABIB: in the interface's language */}
          {finished ? <Button size="sm" variant="ghost" onClick={startOver}>{t('labib.app.tr.more')}</Button> : null}
          {finished && failed.length ? <Button size="sm" variant="primary" icon={RotateCw} onClick={() => void run(ran ?? [])}>{t('labib.app.tr.tryAgain')}</Button> : null}
          {!ran ? (
            <Button size="sm" variant="primary" disabled={!plan.ready} onClick={() => void run(plan.items)}>
              {transferButtonText(plan.items)}
            </Button>
          ) : null}
          {running ? <span className="flex items-center gap-2 text-copy text-muted"><Spinner size={14} />{t('labib.app.tr.copying', { target: there }) /* LABIB: Arabic */}</span> : null}
        </div>
      </div>

      <VaultCarryGroup />
      <GitCarryGroup />
      <MacFilesGroup />

      <SettingsGroup title={TRANSFER_SECRETS_TITLE} bare>
        <div className="flex gap-2.5 rounded-card border border-[var(--ab-hairline)] px-4 py-3 text-copy leading-snug text-muted">
          <Icon icon={LockKeyhole} size={15} className="mt-0.5 shrink-0" />
          <span>{t('labib.app.tr.secrets', { target: there }) /* LABIB: Arabic */}</span>
        </div>
      </SettingsGroup>
    </>
  );
}

function transferButtonText(items: PlanItem[]): string {
  const bots = items.filter((i) => i.kind === 'bot').length;
  const groups = items.filter((i) => i.kind === 'group').length;
  // LABIB: in the interface's language
  if (bots && groups) return t('labib.app.tr.sendBotsGroups', { bots: plural(bots, 'bot'), groups: plural(groups, 'group') });
  if (bots) return t('labib.app.tr.send', { what: plural(bots, 'bot') });
  if (groups) return t('labib.app.tr.send', { what: plural(groups, 'group') });
  if (items.some((i) => i.kind === 'skills')) return t('labib.app.tr.sendSkills');
  return t('labib.app.tr.sendSelected');
}

function GroupRow({ group, bots, selected, locked, clash, planned, held, state, target, onPick }: {
  group: Group; bots: Bot[]; selected: boolean; locked: boolean;
  /** the group of the same name on the cloud computer */
  clash?: string;
  planned?: Extract<PlanItem, { kind: 'group' }>;
  /** why it can't come this run */
  held?: string;
  state?: ItemState; target: string;
  onPick: (selected: boolean) => void;
}) {
  const members = group.botIds.map((id) => bots.find((b) => b.id === id)).filter((b): b is Bot => !!b);
  const threads = group.chats.length || 1;
  return (
    <div className={cn(SETTINGS_ROW, 'flex flex-col gap-3')}>
      <label className={cn('flex items-center gap-3', locked ? 'cursor-default' : 'cursor-pointer')}>
        <Checkbox checked={selected} disabled={locked} onChange={() => onPick(!selected)} aria-label={t('labib.app.tr.bring', { name: group.name }) /* LABIB: Arabic */} />
        <GroupMembers members={members} size={28} />
        <div className="min-w-0 flex-1">
          <div className={cn(SETTINGS_ROW_TITLE, 'truncate')}>{group.name}</div>
          <p className={cn(SETTINGS_ROW_DESCRIPTION, 'truncate')}>{[listWords(members.map((b) => b.name)), plural(threads, 'thread')].filter(Boolean).join(' · ') /* LABIB: Arabic */}</p>
        </div>
      </label>
      {selected ? (
        // LABIB: in the interface's language, on the start side
        <div className="ms-7 flex flex-col gap-2 text-copy">
          {held ? <div className="flex gap-2 text-attention"><Icon icon={AlertTriangle} size={14} className="mt-0.5 shrink-0" /><span>{heldWords(held)}</span></div> : null}
          {planned && !state ? <p className="text-muted">{groupPlanWords(planned, target)}</p> : null}
          {clash && planned ? <div className="flex items-center gap-2"><Icon icon={AlertTriangle} size={14} className="text-attention" /><span className="text-fg">{t('labib.app.tr.already', { name: iso(clash) })}</span><span className="text-note text-muted">{t('labib.app.tr.comesAs', { name: planned.name })}</span></div> : null}
          {state ? <ItemStatus state={state} doneText={planned ? t('labib.app.tr.onThereAs', { name: planned.name }) : t('labib.app.tr.onThere')} /> : null}
        </div>
      ) : null}
    </div>
  );
}

function BotRow({ item, pick, locked, clash, copyAs, planned, state, trimmed, onPick }: {
  item: ExportableBot; pick: BotPick; locked: boolean;
  /** the bot of the same name on the cloud computer */
  clash?: string; copyAs: string;
  planned?: PlanItem; state?: ItemState;
  /** what was left out for size, and why (`trimmedText`) */
  trimmed?: string | null;
  onPick: (patch: Partial<BotPick>) => void;
}) {
  const parts = partRows(item);
  const figure = item.character ? { body: item.character.body, face: item.character.face } : item.bot.shape;
  const summary = [
    item.memory.bytes ? t('labib.app.tr.memory') : '', // LABIB: in the interface's language
    item.skills.names.length ? plural(item.skills.names.length, 'skill') : '',
    item.chats.threads ? plural(item.chats.threads, 'chat') : '',
  ].filter(Boolean).join(' · ');
  return (
    <div className={cn(SETTINGS_ROW, 'flex flex-col gap-3')}>
      <label className={cn('flex items-center gap-3', locked ? 'cursor-default' : 'cursor-pointer')}>
        <Checkbox checked={pick.selected} disabled={locked} onChange={() => onPick({ selected: !pick.selected })} aria-label={t('labib.app.tr.bring', { name: item.bot.name }) /* LABIB: Arabic */} />
        <BotAvatar figure={figure} color={item.bot.color} size={28} still />
        <div className="min-w-0 flex-1">
          <div className={cn(SETTINGS_ROW_TITLE, 'truncate')}>{item.bot.name}</div>
          <p className={cn(SETTINGS_ROW_DESCRIPTION, 'truncate')}>{[item.bot.job, summary].filter(Boolean).join(' · ') || t('labib.app.tr.newBot') /* LABIB: Arabic */}</p>
        </div>
        {pick.selected ? <span className="shrink-0 text-note text-muted tabular-nums">{t('labib.app.tr.about', { size: size(estimateBytes(item, pick.include)) }) /* LABIB: Arabic */}</span> : null}
      </label>
      {pick.selected ? (
        // LABIB: on the start side
        <div className="ms-7 flex flex-col gap-2">
          <div className="flex flex-col gap-1">
            {parts.map((p) => (
              <label key={p.part} className={cn('flex items-baseline gap-2 text-copy', locked ? 'cursor-default' : 'cursor-pointer')}>
                <Checkbox size={16} className="self-center" checked={pick.include[p.part]} disabled={locked} onChange={() => onPick({ include: { ...pick.include, [p.part]: !pick.include[p.part] } })} />
                <span className="text-fg">{p.label}</span>
                <span className="text-muted">{p.detail}</span>
                {p.note && pick.include[p.part] ? <span className="text-note text-muted">· {p.note}</span> : null}
              </label>
            ))}
          </div>
          {trimmed ? <div className="flex gap-2 text-copy text-attention"><Icon icon={AlertTriangle} size={14} className="mt-0.5 shrink-0" /><span>{trimmed}</span></div> : null}
          {clash ? (
            <div className="flex flex-wrap items-center gap-2 text-copy">
              <Icon icon={AlertTriangle} size={14} className="text-attention" />
              {/* LABIB: in the interface's language */}
              <span className="text-fg">{t('labib.app.tr.already', { name: iso(clash) })}</span>
              <Select fit value={pick.conflict} disabled={locked} onChange={(e) => onPick({ conflict: e.target.value as ConflictChoice })} aria-label={t('labib.app.tr.whatToDo', { name: item.bot.name })}>
                {CONFLICTS.map((c) => <option key={c} value={c}>{conflictWords(c)}</option>)}
              </Select>
              <span className="text-note text-muted">
                {pick.conflict === 'copy' ? t('labib.app.tr.asCopy', { name: planned?.kind === 'bot' ? planned.name : copyAs }) : pick.conflict === 'replace' ? t('labib.app.tr.replaceNote') : t('labib.app.tr.skipNote')}
              </span>
            </div>
          ) : null}
          {state ? <ItemStatus state={state} doneText={state.result ? t('labib.app.tr.onThereCounts', { skills: plural(state.result.counts.skills, 'skill'), chats: plural(state.result.counts.threads, 'chat'), routines: plural(state.result.counts.routines, 'routine') }) : t('labib.app.tr.onThere') /* LABIB: Arabic */} /> : null}
        </div>
      ) : null}
    </div>
  );
}

function ItemStatus({ state, doneText }: { state?: ItemState; doneText: string }) {
  // LABIB: in the interface's language
  if (!state || state.status === 'waiting') return state ? <div className="text-note text-muted">{t('labib.app.tr.waiting')}</div> : null;
  return (
    <div className="flex flex-col gap-1 text-copy">
      {state.status === 'running' ? <div className="flex items-center gap-2 text-muted"><Spinner size={13} />{state.step ? stepWords(state.step) : t('labib.app.tr.starting')}</div> : null}
      {state.status === 'done' ? <div className="flex items-center gap-2 text-fg"><Icon icon={CircleCheck} size={14} className="text-success" />{doneText}</div> : null}
      {state.status === 'skipped' ? <div className="text-muted">{t('labib.app.tr.skipped') /* LABIB: Arabic */}</div> : null}
      {state.status === 'failed' ? <div className="flex gap-2 text-danger"><Icon icon={AlertTriangle} size={14} className="mt-0.5 shrink-0" /><span>{state.error}</span></div> : null}
      {state.notes.length ? <ul className="flex flex-col gap-1 ps-1">{state.notes.map((n) => <li key={n} className="flex gap-2 text-note text-muted"><Icon icon={AlertTriangle} size={12} className="mt-0.5 shrink-0" /><span>{n}</span></li>)}</ul> : null}
    </div>
  );
}
