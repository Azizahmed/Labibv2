/**
 * The wizard's last step, through the gateway (the window's `rpc`, or a test's fake).
 *
 * A new bot: `bots.create` with its name, look, instructions and the folder it works in, then one `skills.save` per skill. When any of it
 * fails the bot is taken back (`bots.delete` with its folder), so the person is left with all of it or none of it, and
 * the wizard stays open to try again. The new bot says hello on its own once it is all in place: with skills it is
 * made without its greeting and greets through `threads.start` after them (a greeting started at once would run before
 * its skills are in its folder); without skills it greets as the old dialog's bots did (`greet`).
 *
 * An edit: only what changed (`changesOf`): `bots.update` with the changed fields, `skills.save` for new and changed
 * skills, then `skills.delete` for skills removed or renamed (after the new one is written). Every call can be sent
 * again, so a failed save is simply tried again.
 */
import type { Bot, MethodParams, MethodResult, Skill } from '@appubot/protocol';
import { changesOf, folderOf, newSkillKey, type SkillDraft, type WizardState } from './model';

export type WizardMethod = 'bots.create' | 'bots.update' | 'bots.delete' | 'skills.list' | 'skills.get' | 'skills.save' | 'skills.delete' | 'threads.start';
export type WizardCall = <M extends WizardMethod>(method: M, params: MethodParams<M>) => Promise<MethodResult<M>>;

/** the step that failed (`bots.create`, `skills.save <name>`…), for the message the wizard shows */
export class WizardSaveFailed extends Error {
  constructor(readonly step: string, readonly cause: unknown, readonly leftover = false) {
    super(cause instanceof Error ? cause.message : String(cause));
    this.name = 'WizardSaveFailed';
  }
}

/** What a new bot starts on besides the wizard's own (Settings' choices for new bots: agent, model, permissions…). */
export type NewBotBase = Omit<MethodParams<'bots.create'>, 'name' | 'avatarStyle' | 'instructions' | 'folder' | 'greet'>;

const skillParams = (botId: string, k: SkillDraft): MethodParams<'skills.save'> =>
  ({ botId, name: k.name.trim(), description: k.description.replace(/\s+/g, ' ').trim(), body: k.body });

export interface Created { bot: Bot; skills: Skill[] }

export async function createFromWizard(call: WizardCall, s: WizardState, base: NewBotBase): Promise<Created> {
  const name = s.name.trim();
  const withSkills = s.skills.length > 0;
  const folder = folderOf(s);
  let bot: Bot;
  try {
    bot = await call('bots.create', {
      ...base, ...(name ? { name } : {}), avatarStyle: s.face,
      ...(s.instructions.trim() ? { instructions: s.instructions.trim() } : {}),
      ...(folder ? { folder } : {}),
      greet: !withSkills,
    } as MethodParams<'bots.create'>);
  } catch (e) {
    throw new WizardSaveFailed('bots.create', e);
  }
  const skills: Skill[] = [];
  for (const k of s.skills) {
    try {
      skills.push(await call('skills.save', skillParams(bot.id, k)));
    } catch (e) {
      // all or nothing: the bot goes again, with its folder
      const leftover = await call('bots.delete', { id: bot.id, deleteWorkspace: true }).then(() => false, () => true);
      throw new WizardSaveFailed(`skills.save ${k.name.trim()}`, e, leftover);
    }
  }
  // its skills are in its folder: now it says hello (and reads them as it starts)
  if (withSkills) await call('threads.start', { botId: bot.id }).catch(() => undefined);
  return { bot, skills };
}

export interface Edited { bot?: Bot; saved: Skill[]; removed: string[] }

export async function saveWizardEdits(call: WizardCall, botId: string, s: WizardState): Promise<Edited> {
  const c = changesOf(s);
  let bot: Bot | undefined;
  if (Object.keys(c.patch).length) {
    try { bot = await call('bots.update', { id: botId, patch: c.patch }); } catch (e) { throw new WizardSaveFailed('bots.update', e); }
  }
  const saved: Skill[] = [];
  for (const k of c.save) {
    try { saved.push(await call('skills.save', skillParams(botId, k))); } catch (e) { throw new WizardSaveFailed(`skills.save ${k.name.trim()}`, e); }
  }
  const removed: string[] = [];
  for (const name of c.remove) {
    try {
      await call('skills.delete', { botId, name });
    } catch (e) {
      // already gone (a retry, or removed elsewhere): what was wanted
      if ((e as { code?: string })?.code !== 'not_found') throw new WizardSaveFailed(`skills.delete ${name}`, e);
    }
    removed.push(name);
  }
  return { ...(bot ? { bot } : {}), saved, removed };
}

/** A bot's skills on the computer, read whole for an edit (a built-in one is the app's, not the bot's: left out). */
export async function loadBotSkills(call: WizardCall, botId: string): Promise<SkillDraft[]> {
  const list = (await call('skills.list', { botId })).filter((k) => k.source !== 'bundled' && (k.botId ?? botId) === botId);
  const full = await Promise.all(list.map((k) => call('skills.get', { botId, name: k.name })));
  return full
    .sort((a, b) => a.name.localeCompare(b.name))
    .map((k) => {
      const body = (k.body ?? '').trim();
      return {
        key: newSkillKey(), name: k.name, description: k.description, body, origin: 'saved' as const,
        saved: { name: k.name, description: k.description, body },
        ...(k.source === 'taught' ? { taught: true } : {}),
      };
    });
}
