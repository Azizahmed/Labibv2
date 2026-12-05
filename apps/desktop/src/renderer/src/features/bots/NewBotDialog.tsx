/**
 * LABIB: the bot wizard (labib/packages/ui `@labib/ui/BotWizard`): making a bot, and editing one, in five steps:
 * name and look (Labib's `FacePicker`, starting from one of the curated faces, sent as `avatarStyle`), instructions
 * (written, or read from a .md / .txt file), skills (any number, each written in place or read from a SKILL.md, a skill
 * folder or a .zip), the folder it works in (this computer's folder picker, or the path typed when the computer on
 * screen is a cloud one) and a review. This file is only its frame: AppuBot's dialog, its footer's buttons and the calls
 * (the wizard's own text fields, not AppuBot's Markdown editor: that one draws Arabic in a monospace face, its letters
 * apart and set from the left); the steps, their checks and what is sent are the wizard's (`save.ts`: a new bot and its
 * skills all or nothing; an edit sends what changed). Nothing reaches the computer before Create / Save, so closing at
 * any step (its one close, the dialog's ✕, or Escape: no Cancel beside it) leaves everything as it was. AppuBot's
 * shapes, colours and the Generate and Image tabs (characters drawn
 * with AppuBot's robot visor) are not offered.
 *
 // LABIB: a new bot gets a Labib face, through the bot wizard
 * Opened with a bot (`{ kind: 'new-bot', botId }`: the bot's menu in the sidebar, Details' "Edit step by step") it
 * edits that bot, its own skills read first. A new bot starts on Settings' choices for new bots (agent, model,
 * permissions; computer use on) and says hello in its first chat, asking what it still needs to know.
 */
// LABIB: a new bot gets a Labib face, through the bot wizard
import { useEffect, useState } from 'react';
import type { Bot } from '@appubot/protocol';
import { randomBotName } from '@appubot/chat-core';
// LABIB: a new bot gets a Labib face, through the bot wizard
import { CURATED, avatarForBot, type AvatarStyle } from '@labib/avatar';
import type { AgentPreset } from '@labib/ui/market';
import {
  WizardBody, createFromWizard, firstProblemStep, goBack, goNext, goTo, hasChanges, initialWizard, loadBotSkills, newSkillKey, saveWizardEdits,
  wizardFooter, WizardSaveFailed, type WizardCall, type WizardState,
} from '@labib/ui/BotWizard';
import { useLabibAgent } from './LabibAgentHost'; // LABIB: Labib's own agent's name is fixed (item 49)
import { Button, Dialog } from '../../components/ui';
import { GatewayError, activeComputer, errorMessage, rpc } from '../../lib/gateway';
import { openBot } from '../../lib/actions';
import { useT } from '../../lib/i18n';
import { whenCloudReady } from '../../lib/outbox';
import { native } from '../../lib/native';
import { byId, getState, setState, upsertBy, useStore } from '../../lib/store';
import { useCloudLink } from '../cloud/cloudClient';
import { skillKey } from '../skills/SkillsPanel';
import { newBotForm, normalize } from './botForm';

const botNames = () => getState().bots.map((b) => b.name);
// LABIB: a new bot gets a Labib face, through the bot wizard
/** a new bot starts on one of the curated faces (the ones that were looked at and kept), a new one each time */
const curatedFace = (): AvatarStyle => ({ ...CURATED[Math.floor(Math.random() * CURATED.length)]! });

// LABIB: a new bot gets a Labib face, through the bot wizard
/** where a new bot's folder goes by default: "Labib Agents" in the home folder of the computer on screen */
const folderPlace = () => ({ home: getState().system?.homeDir, taken: getState().bots.flatMap((b) => (b.folder ? [b.folder] : [])) });
const freshWizard = (): WizardState => initialWizard('create', { name: randomBotName(botNames()), face: curatedFace(), instructions: '', skills: [], folder: '' }, 'look', folderPlace());
/** a new bot from a catalogue agent (the Marketplace's Add): its name, face, soul and skills, every step still open to change, its folder included */
const presetWizard = (p: AgentPreset): WizardState => initialWizard('create', {
  name: p.name, face: { ...p.face }, instructions: p.instructions,
  skills: p.skills.map((k) => ({ key: newSkillKey(), name: k.name, description: k.description, body: k.body, origin: 'uploaded' as const, fileName: k.title })),
  folder: '',
}, 'look', folderPlace());
const editWizard = (bot: Bot): WizardState => initialWizard('edit', { name: bot.name, face: avatarForBot(bot), instructions: bot.instructions ?? '', skills: [], folder: bot.folder ?? '' });

/**
 * This computer's folder picker (Electron's, `openDirectory` + `createDirectory`), only while the computer on screen is
 * this one: a cloud computer's folders aren't here, so its path is typed (the wizard says why).
 */
const pickFolder = async (): Promise<string | null> => (await native().pickFiles({ directories: true }).catch(() => [] as string[]))[0] ?? null;

/** The calls, once the computer on screen can take them (a cloud computer may still be waking). */
const send: WizardCall = async (method, params) => {
  if (activeComputer() === 'cloud' && !(await whenCloudReady())) {
    throw new GatewayError('not_connected', 'Your Labib computer didn’t answer in time. Try again in a minute.');
  }
  return rpc(method, params);
};

export function NewBotDialog({ open, onClose, botId, preset }: { open: boolean; onClose: () => void; botId?: string; preset?: AgentPreset }) {
  const t = useT();
  const providers = useStore((s) => s.providers);
  const settings = useStore((s) => s.settings);
  // LABIB: a new bot gets a Labib face, through the bot wizard
  const editing = useStore((s) => (botId ? s.bots.find((b) => b.id === botId) : undefined));
  const nameLocked = useLabibAgent(editing?.id); // LABIB: Labib's own agent: its name is shown, not edited (item 49)
  const remote = useCloudLink((c) => c.computer === 'cloud');
  const [state, setWizard] = useState<WizardState>(freshWizard);
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const update = (f: (s: WizardState) => WizardState) => setWizard((s) => f(s));

  // LABIB: a new bot gets a Labib face, through the bot wizard
  // a name and a face of its own each time it opens; an edit starts from the bot as it is, its skills read in
  useEffect(() => {
    if (!open) return;
    // LABIB: a new bot gets a Labib face, through the bot wizard
    setBusy(false);
    setError(null);
    const bot = botId ? getState().bots.find((b) => b.id === botId) : undefined;
    if (!bot) { setLoading(false); setWizard(preset ? presetWizard(preset) : freshWizard()); return; }
    setWizard(editWizard(bot));
    setLoading(true);
    let alive = true;
    loadBotSkills(send, bot.id).then((skills) => {
      if (!alive) return;
      // what was added meanwhile stays; what is on the computer is the edit's starting point
      setWizard((s) => ({ ...s, skills: [...skills, ...s.skills], before: { ...s.before!, skills: skills.map((k) => ({ ...k })) } }));
      setLoading(false);
    }, (e: unknown) => {
      if (!alive) return;
      setLoading(false);
      setError(t('labib.wizard.error.save', { error: errorMessage(e) }));
    });
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, botId, preset]);

  // LABIB: a new bot gets a Labib face, through the bot wizard
  // the bot being edited was deleted meanwhile
  useEffect(() => { if (open && botId && !editing && !busy) onClose(); }, [open, botId, editing, busy, onClose]);

  // LABIB: a new bot gets a Labib face, through the bot wizard
  const finish = async () => {
    const bad = firstProblemStep(state);
    if (bad) { update((s) => ({ ...goTo(s, bad), checked: true })); return; }
    setBusy(true);
    setError(null);
    try {
      if (editing) {
        const done = await saveWizardEdits(send, editing.id, state);
        setState((st) => ({
          ...(done.bot ? { bots: upsertBy(st.bots, done.bot, byId) } : {}),
          skills: done.saved.reduce((all, k) => upsertBy(all, k, skillKey), st.skills.filter((k) => !((k.botId ?? '') === editing.id && done.removed.includes(k.name)))),
        }));
      } else {
        // Settings' choices for new bots, on an agent that can run (botForm.ts)
        const base = normalize(newBotForm({
          providerId: settings?.defaultProviderId ?? 'claude-code',
          modelId: settings?.defaultModelId ?? '',
          effort: settings?.defaultEffort ?? 'medium',
          fast: settings?.defaultFast ?? false,
          modeId: settings?.defaultModeId ?? 'auto',
        }, providers));
        // a catalogue agent keeps its one-line job (what the sidebar shows under its name)
        const made = await createFromWizard(send, state, preset?.job ? { ...base, job: preset.job } : base);
        setState((st) => ({ bots: upsertBy(st.bots, made.bot, byId), skills: made.skills.reduce((all, k) => upsertBy(all, k, skillKey), st.skills) }));
        openBot(made.bot.id);
      }
      setBusy(false);
      onClose();
    } catch (e) {
      setBusy(false);
      const why = errorMessage(e instanceof WizardSaveFailed ? e.cause : e);
      setError(`${t(editing ? 'labib.wizard.error.save' : 'labib.wizard.error.create', { error: why })}${e instanceof WizardSaveFailed && e.leftover ? ` ${t('labib.wizard.error.leftover')}` : ''}`);
    }
  };

  // LABIB: a new bot gets a Labib face, through the bot wizard
  const foot = wizardFooter(state, busy);
  const unchanged = !!editing && foot.finish && !hasChanges(state);
  return (
    <Dialog
      open={open}
      // LABIB: a new bot gets a Labib face, through the bot wizard
      onClose={busy ? () => undefined : onClose}
      size="md"
      className="w-[580px]"
      title={editing ? t('labib.wizard.title.edit', { name: editing.name }) : t('labib.wizard.title.create')}
      footer={(
        <>
          {/* LABIB: a new bot gets a Labib face, through the bot wizard */}
          {foot.back ? <Button variant="ghost" onClick={() => update(goBack)} disabled={busy}>{t('labib.wizard.back')}</Button> : null}
          <Button
            variant="primary" loading={busy} disabled={unchanged || (loading && state.step === 'skills')}
            onClick={() => { if (foot.finish) void finish(); else update(goNext); }}
          >
            {foot.primary}
          </Button>
        </>
      )}
    >
      {/* LABIB: a new bot gets a Labib face, through the bot wizard */}
      {/* Enter in the name goes on to the next step (in a skill's fields it stays: there is more to fill there) */}
      <form onSubmit={(e) => { e.preventDefault(); if (!busy && state.step === 'look') update(goNext); }}>
        <WizardBody
          state={state}
          update={update}
          loading={loading}
          error={error}
          {...(editing ? { accent: editing.color, ownFolder: editing.workspace } : { rerollName: () => randomBotName(botNames(), state.name) })}
          {...(remote ? {} : { pickFolder })}
          nameLocked={nameLocked}
        />
        <button type="submit" hidden aria-hidden tabIndex={-1} />
      </form>
    </Dialog>
  );
}
