/**
 * The team screens' calls to the computer (core/team.ts is their logic): hiring from the catalogue, a bot's level,
 * plugins, apps and routines, a new thread, and teaching a routine. Each is one gateway call on the active computer's
 * line (`callComputer`); what it changes comes back as the computer's own events (`bot.updated`, `thread.updated`).
 */
import type { AvatarStyle } from '@labib/avatar/core';
import type { GatewayCall, Lang } from '@labib/catalogue';
import { APPS_RETURN_PAGE, isDirectApp, type AppConnection, type AppToolkit, type AppsStatus, type Bot, type Routine, type Skill } from '@appubot/protocol';
import { activeComputer } from '../core/computers';
import { addPluginParams, appsOffWith, engineFor, hireStarter, hireTeam, modeFor, NoEngine, routineSlug, teachPrompt, type Engine, type Level, type TeachDraft } from '../core/team';
import { jadawelPageFor, JADAWEL_SLUG, type AppSignInReturn } from '../core/appSignIn';
import { callComputer, model, sendToBot, type Model } from './app';
import { bundledCatalogue } from './catalogue';

/** This phone may change things on the computer (a phone paired with view-only access may not). */
export const canChange = (m: Model): boolean => activeComputer(m.computers)?.role !== 'limited';

const call = ((method: never, params: never) => callComputer(method, params, { timeoutMs: 60_000 })) as unknown as GatewayCall;

/** The agents a new bot can run on, and the computer's default for new bots. */
export async function engines(): Promise<{ providers: Engine[]; defaultProviderId: string | undefined }> {
  const [providers, settings] = await Promise.all([
    callComputer('providers.list', {}, { timeoutMs: 15_000 }),
    callComputer('settings.get', {}, { timeoutMs: 15_000 }).catch(() => null),
  ]);
  return { providers: providers.map((p) => ({ id: p.id, installed: p.installed, enabled: p.enabled, name: p.name })), defaultProviderId: settings?.defaultProviderId };
}

/** Hire a starter from the catalogue (the desktop's hire); the new bot's id. */
export async function hire(starterId: string, level: Level): Promise<string> {
  const { providers, defaultProviderId } = await engines();
  const lang = model.get().lang;
  const hired = await hireStarter({ catalogue: bundledCatalogue(), starterId, lang, level, call, providers, defaultProviderId });
  return hired.botId;
}

/** Hire a complete catalogue team (bots + room); returns the created group id and first bot id. */
export async function hireTeamPack(teamId: string, level: Level): Promise<{ groupId: string | undefined; firstBotId: string | undefined }> {
  const { providers, defaultProviderId } = await engines();
  const lang = model.get().lang;
  const hired = await hireTeam({ catalogue: bundledCatalogue(), teamId, lang, level, call, providers, defaultProviderId });
  return { groupId: hired.groupId, firstBotId: hired.firstBotId };
}

/** Create a custom bot with the chosen face and default engine; returns its id. */
export async function createCustomBot(o: { name: string; avatarStyle: AvatarStyle; color: string; level?: Level }): Promise<string> {
  const { providers, defaultProviderId } = await engines();
  const providerId = engineFor(providers, defaultProviderId);
  if (!providerId) throw new NoEngine();
  const created = await callComputer('bots.create', {
    name: o.name.trim(),
    providerId,
    avatarStyle: o.avatarStyle,
    color: o.color,
    modeId: modeFor(o.level ?? 'auto', providerId),
  });
  return created.id;
}

export async function togglePinBot(bot: Pick<Bot, 'id' | 'pinned'>): Promise<void> {
  await callComputer('bots.update', { id: bot.id, patch: { pinned: !bot.pinned } });
}

export async function setLevel(bot: Pick<Bot, 'id' | 'providerId'>, level: Level): Promise<void> {
  await callComputer('bots.update', { id: bot.id, patch: { modeId: modeFor(level, bot.providerId) } });
}

/* ---------- plugins ---------- */

export const botSkills = (botId: string): Promise<Skill[]> => callComputer('skills.list', { botId }, { timeoutMs: 15_000 });

export async function addPlugin(botId: string, skillId: string, lang: Lang): Promise<void> {
  await callComputer('skills.save', addPluginParams(bundledCatalogue(), botId, skillId, lang));
}

export async function removeSkill(botId: string, name: string): Promise<void> {
  await callComputer('skills.delete', { botId, name });
}

export interface AppsView { status: AppsStatus | null; connections: AppConnection[] }

/** What the computer has of apps: signed in to connect them, and those connected (best effort: none on failure). */
export async function appsView(): Promise<AppsView> {
  const [status, connections] = await Promise.all([
    callComputer('apps.status', {}, { timeoutMs: 15_000 }).catch(() => null),
    callComputer('apps.connections', {}, { timeoutMs: 15_000 }).catch(() => [] as AppConnection[]),
  ]);
  return { status, connections: connections.filter((c) => c.status === 'ACTIVE') };
}

export async function appsCatalog(search: string): Promise<AppToolkit[]> {
  const r = await callComputer('apps.catalog', { limit: 60, ...(search.trim() ? { search: search.trim() } : {}) }, { timeoutMs: 20_000 });
  return r.toolkits;
}

/**
 * Starts connecting an app; the page to open on this phone (the computer opens nothing). The sign-in of an app on its own
 * server (Jadawel) comes back through Labib's site to this app (`app/apps/signed-in.tsx`), which hands it to the computer.
 */
export async function connectApp(slug: string): Promise<string | undefined> {
  const { redirectUrl } = await callComputer('apps.connect', { slug, open: 'caller', ...(isDirectApp(slug) ? { redirectUri: APPS_RETURN_PAGE } : {}) }, { timeoutMs: 20_000 });
  return redirectUrl && slug === JADAWEL_SLUG ? jadawelPageFor(redirectUrl) : redirectUrl;
}

/** What the browser brought back goes to the computer, which keeps the sign-in; whether the app is connected now. */
export async function finishAppSignIn(back: AppSignInReturn): Promise<boolean> {
  return (await callComputer('apps.finishSignIn', back, { timeoutMs: 45_000 })).ok;
}

export async function setAppOn(bot: Pick<Bot, 'id' | 'appsOff'>, slug: string, on: boolean): Promise<void> {
  await callComputer('bots.update', { id: bot.id, patch: { appsOff: appsOffWith(bot.appsOff, slug, on) } });
}

/* ---------- routines ---------- */

export const botRoutines = (): Promise<Routine[]> => callComputer('routines.list', {}, { timeoutMs: 15_000 });

export async function setRoutineOn(id: string, enabled: boolean): Promise<void> {
  await callComputer('routines.update', { id, patch: { enabled } });
}

export async function runRoutine(id: string): Promise<void> {
  await callComputer('routines.runNow', { id });
}

export async function deleteRoutine(id: string): Promise<void> {
  await callComputer('routines.delete', { id });
}

/**
 * Teach the bot a routine from a message: the bot reads the thread up to it and keeps the workflow as a skill with
 * its own `save_skill` (the words go in the thread, as the person's message, so they see what was asked).
 */
export async function teach(botId: string, threadId: string | undefined, d: TeachDraft & { upTo: string }): Promise<boolean> {
  const lang = model.get().lang;
  const sent = await sendToBot(botId, teachPrompt(lang, { ...d, skill: routineSlug(d.name) }), undefined, threadId);
  return !!sent;
}

/* ---------- threads ---------- */

/** A new thread for the bot (its current one from now on); its id. */
export async function startThread(botId: string): Promise<string> {
  const t = await callComputer('threads.start', { botId });
  model.set((m) => (m.data.threads.some((x) => x.id === t.id) ? m : { ...m, data: { ...m.data, threads: [...m.data.threads, t] } }));
  return t.id;
}
