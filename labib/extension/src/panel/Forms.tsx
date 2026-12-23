/** Making and changing agents, groups and folders, through the computer's own methods. */
import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { cleanFolderName, folderOrder, newBotName, sameFolder } from '@appubot/chat-core';
import { FOLDER_NAME_MAX, type MethodParams, type MethodResult } from '@appubot/protocol';
import { client, useModel, useT } from './client';
import { Button, Face, Field, Page, Switch, TextInput } from './ui';

function useFolders(): string[] {
  const { data, computerSettings } = useModel();
  return useMemo(() => folderOrder(computerSettings?.rosterFolders, [...data.bots.map((b) => b.rosterFolder), ...data.groups.map((g) => g.rosterFolder)]), [data.bots, data.groups, computerSettings]);
}
function FolderField({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const t = useT();
  const all = useFolders();
  return <Field label={t('f.folder')}>{(id) => <select id={id} className="input" value={all.find((f) => sameFolder(f, value)) ?? ''} onChange={(e) => onChange(e.target.value)}><option value="">{t('f.folder.none')}</option>{all.map((f) => <option key={f}>{f}</option>)}</select>}</Field>;
}

export function BotForm({ botId }: { botId?: string }) {
  const t = useT();
  const { data, providers, computerSettings } = useModel();
  const bot = botId ? data.bots.find((b) => b.id === botId) : undefined;
  const ready = providers.filter((p) => p.enabled && p.installed);
  const [f, setF] = useState(() => ({ name: bot?.name ?? '', job: bot?.job ?? '', instructions: bot?.instructions ?? '', providerId: bot?.providerId ?? (ready.find((p) => p.id === computerSettings?.defaultProviderId) ?? ready[0])?.id ?? computerSettings?.defaultProviderId ?? '', modelId: bot?.modelId ?? '', rosterFolder: bot?.rosterFolder ?? '', pinned: bot?.pinned ?? false }));
  const usable = providers.filter((p) => ready.includes(p) || p.id === f.providerId);
  const [bad, setBad] = useState(false);
  const [busy, setBusy] = useState(false);
  const [choices, setChoices] = useState<MethodResult<'providers.choices'> | null>(null);
  const set = <K extends keyof typeof f>(k: K, v: (typeof f)[K]) => setF((x) => ({ ...x, [k]: v }));
  useEffect(() => { setChoices(null); if (!f.providerId) return undefined; let on = true; client.rpc('providers.choices', { id: f.providerId }).then((c) => { if (on) setChoices(c); }, () => undefined); return () => { on = false; }; }, [f.providerId]);
  const back = () => client.go(botId ? { at: 'chat', botId } : { at: 'home' });
  const save = async (e: FormEvent) => {
    e.preventDefault();
    const name = f.name.trim();
    if (botId && !name) { setBad(true); return; }
    setBusy(true);
    await client.try(async () => {
      if (bot) {
        // only what changed: another device may be changing the rest
        const next = { ...f, name, job: f.job.trim() };
        const was: Record<string, unknown> = { name: bot.name, job: bot.job, instructions: bot.instructions, providerId: bot.providerId, modelId: bot.modelId ?? '', rosterFolder: bot.rosterFolder ?? '', pinned: bot.pinned };
        const patch = Object.fromEntries(Object.entries(next).filter(([k, v]) => v !== was[k]));
        if (Object.keys(patch).length) await client.rpc('bots.update', { id: bot.id, patch } as MethodParams<'bots.update'>);
        client.go({ at: 'chat', botId: bot.id });
      } else {
        const made = await client.rpc('bots.create', { name: name || newBotName(data.bots.map((b) => b.name)), job: f.job.trim(), instructions: f.instructions, providerId: f.providerId, ...(f.modelId ? { modelId: f.modelId } : {}) } as MethodParams<'bots.create'>);
        if (f.rosterFolder || f.pinned) await client.rpc('bots.update', { id: made.id, patch: { ...(f.rosterFolder ? { rosterFolder: f.rosterFolder } : {}), ...(f.pinned ? { pinned: true } : {}) } });
        client.data((d) => ({ ...d, bots: [...d.bots.filter((b) => b.id !== made.id), made] }));
        client.go({ at: 'chat', botId: made.id });
      }
    });
    setBusy(false);
  };
  return (
    <Page title={bot ? <span dir="auto">{bot.name}</span> : t('new.agent')} onBack={back} foot={<Button kind="main" type="submit" form="bot-form" busy={busy}>{t(bot ? 'save' : 'f.create')}</Button>}>
      <form id="bot-form" className="form" onSubmit={(e) => void save(e)}>
        {bot ? <div className="center"><Face bot={bot} size={72} /></div> : null}
        <Field label={t('f.name')} error={bad ? t('f.need.name') : null}>{(id, d) => <TextInput id={id} aria-describedby={d} maxLength={80} value={f.name} onChange={(e) => { set('name', e.target.value); setBad(false); }} />}</Field>
        <Field label={t('f.job')} hint={t('f.job.hint')}>{(id, d) => <TextInput id={id} aria-describedby={d} maxLength={200} value={f.job} onChange={(e) => set('job', e.target.value)} />}</Field>
        <Field label={t('f.instructions')} hint={t('f.instructions.hint')}>{(id, d) => <textarea id={id} aria-describedby={d} className="input tall" dir="auto" placeholder=" " rows={7} value={f.instructions} onChange={(e) => set('instructions', e.target.value)} />}</Field>
        <Field label={t('f.provider')}>{(id) => <select id={id} className="input" value={f.providerId} onChange={(e) => setF((x) => ({ ...x, providerId: e.target.value, modelId: '' }))}>{usable.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select>}</Field>
        {choices?.models.length ? <Field label={t('f.model')}>{(id) => <select id={id} className="input" value={f.modelId} onChange={(e) => set('modelId', e.target.value)}><option value="">{t('f.model.default')}</option>{choices.models.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}</select>}</Field> : null}
        <FolderField value={f.rosterFolder} onChange={(v) => set('rosterFolder', v)} />
        <Switch on={f.pinned} label={t('f.pinned')} onChange={(v) => set('pinned', v)} />
      </form>
    </Page>
  );
}

export function GroupForm({ groupId }: { groupId?: string }) {
  const t = useT();
  const { data } = useModel();
  const g = groupId ? data.groups.find((x) => x.id === groupId) : undefined;
  const [f, setF] = useState(() => ({ name: g?.name ?? '', botIds: g?.botIds ?? ([] as string[]), leadId: g?.leadId ?? '', rosterFolder: g?.rosterFolder ?? '', pinned: g?.pinned ?? false }));
  const [bad, setBad] = useState<'name' | 'members' | null>(null);
  const [busy, setBusy] = useState(false);
  const set = <K extends keyof typeof f>(k: K, v: (typeof f)[K]) => { setBad(null); setF((x) => ({ ...x, [k]: v })); };
  const lead = f.botIds.includes(f.leadId) ? f.leadId : '';
  const save = async (e: FormEvent) => {
    e.preventDefault();
    const name = f.name.trim();
    if (!name) { setBad('name'); return; }
    if (!f.botIds.length) { setBad('members'); return; }
    setBusy(true);
    await client.try(async () => {
      if (g) {
        const was = { name: g.name, botIds: g.botIds, leadId: g.leadId ?? '', rosterFolder: g.rosterFolder ?? '', pinned: g.pinned ?? false };
        const patch = Object.fromEntries(Object.entries({ ...f, name, leadId: lead }).filter(([k, v]) => JSON.stringify(v) !== JSON.stringify(was[k as keyof typeof was])));
        if (Object.keys(patch).length) await client.rpc('groups.update', { id: g.id, patch } as MethodParams<'groups.update'>);
        client.go({ at: 'group', groupId: g.id });
      } else {
        let made = await client.rpc('groups.create', { name, botIds: f.botIds, ...(lead ? { leadId: lead } : {}) });
        if (f.rosterFolder || f.pinned) made = await client.rpc('groups.update', { id: made.id, patch: { ...(f.rosterFolder ? { rosterFolder: f.rosterFolder } : {}), ...(f.pinned ? { pinned: true } : {}) } });
        client.data((d) => ({ ...d, groups: [...d.groups.filter((x) => x.id !== made.id), made] }));
        client.go({ at: 'group', groupId: made.id });
      }
    });
    setBusy(false);
  };
  return (
    <Page title={g ? <span dir="auto">{g.name}</span> : t('new.group')} onBack={() => client.go(g ? { at: 'group', groupId: g.id } : { at: 'home' })} foot={<Button kind="main" type="submit" form="group-form" busy={busy}>{t(g ? 'save' : 'f.create')}</Button>}>
      <form id="group-form" className="form" onSubmit={(e) => void save(e)}>
        <Field label={t('f.name')} error={bad === 'name' ? t('f.need.name') : null}>{(id, d) => <TextInput id={id} aria-describedby={d} maxLength={80} value={f.name} onChange={(e) => set('name', e.target.value)} />}</Field>
        <fieldset><legend>{t('f.members')}</legend><ul className="tabs">{data.bots.map((b) => <li key={b.id}><label className="tabrow"><input type="checkbox" checked={f.botIds.includes(b.id)} disabled={!f.botIds.includes(b.id) && f.botIds.length >= 20} onChange={(e) => set('botIds', e.target.checked ? [...f.botIds, b.id] : f.botIds.filter((x) => x !== b.id))} /><Face bot={b} size={28} /><span className="grow"><b dir="auto">{b.name}</b><small dir="auto">{b.job}</small></span></label></li>)}</ul>{bad === 'members' ? <p className="err" role="alert">{t('f.need.members')}</p> : null}</fieldset>
        <Field label={t('f.lead')}>{(id) => <select id={id} className="input" value={lead} onChange={(e) => set('leadId', e.target.value)}><option value="">{t('f.lead.auto')}</option>{f.botIds.map((x) => <option key={x} value={x}>{data.bots.find((b) => b.id === x)?.name}</option>)}</select>}</Field>
        <FolderField value={f.rosterFolder} onChange={(v) => set('rosterFolder', v)} />
        <Switch on={f.pinned} label={t('f.pinned')} onChange={(v) => set('pinned', v)} />
      </form>
    </Page>
  );
}

export function FolderForm() {
  const t = useT();
  const { computerSettings } = useModel();
  const all = useFolders();
  const [name, setName] = useState('');
  const [bad, setBad] = useState<'f.need.name' | 'f.folder.taken' | null>(null);
  const [busy, setBusy] = useState(false);
  const save = async (e: FormEvent) => {
    e.preventDefault();
    const n = cleanFolderName(name);
    if (!n) { setBad('f.need.name'); return; }
    if (all.some((x) => sameFolder(x, n))) { setBad('f.folder.taken'); return; }
    setBusy(true);
    await client.try(async () => { await client.rpc('settings.update', { rosterFolders: [...(computerSettings?.rosterFolders ?? []), n] } as MethodParams<'settings.update'>); client.go({ at: 'home' }); });
    setBusy(false);
  };
  return <Page title={t('new.folder')} onBack={() => client.go({ at: 'home' })} foot={<Button kind="main" type="submit" form="folder-form" busy={busy}>{t('f.create')}</Button>}><form id="folder-form" className="form" onSubmit={(e) => void save(e)}><Field label={t('f.folder.name')} hint={t('f.folder.sub')} error={bad ? t(bad) : null}>{(id, d) => <TextInput id={id} aria-describedby={d} autoFocus maxLength={FOLDER_NAME_MAX} value={name} onChange={(e) => { setName(e.target.value); setBad(null); }} />}</Field></form></Page>;
}
