/**
 * LABIB: the backup made before a computer's agents make way for the cloud computer's (docs/SYNC-PLAN.md, Phase 5), and
 * bringing them back from it. A folder in the data folder's `backups`: a bundle per agent, the same file Move and Transfer
 * use (so each also opens by itself, on any computer), and `merge.json` with what a bundle doesn't hold: the groups with
 * their messages, and a few of each agent's own settings. No secret is in it.
 *
 * Written under another name and renamed once every bundle has been read back, so a backup that is there is whole.
 */
import { mkdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { BotSchema, groupChats, type Bot, type Group, type GroupRestoreChat, type MethodParams } from '@appubot/protocol';
import type { CoreCtx } from '../context';
import { BUNDLE_SUFFIX, ZipReader } from '../services/botBundle';
import { EXCLUDED_BOT_DIRS, walk } from '../services/cloudExport';
import { errMsg } from '../util';

const MANIFEST = 'merge.json';
/** a bundle this big can't be read back into Labib in one piece: its agent's folder is left where it is */
const READ_MAX = 2 * 1024 * 1024 * 1024 - 1;
/** an agent's settings a bundle leaves out */
const EXTRA = ['role', 'autoApprove', 'chief', 'voice', 'template', 'rosterFolder', 'order', 'backups', 'backupAsk'] as const;

interface BackedAgent { id: string; name: string; file: string; extra: Partial<Bot>; references: string[] }
interface BackedGroup { group: Group; chats: GroupRestoreChat[] }
interface Manifest { v: 1; at: number; hostName: string; agents: BackedAgent[]; groups: BackedGroup[]; back?: { agents: Record<string, string>; groups: string[] } }

export interface MergeBackup {
  path: string; agents: number; groups: number;
  /** the agents whose whole folder is in it */
  whole: Set<string>;
}

/** a git repository in an agent's folder: a bundle leaves `.git` out, and with it commits that may be nowhere else */
function hasRepository(workspace: string): boolean {
  let found = false;
  for (const _ of walk(workspace, (abs, _rel, isDir) => { if (basename(abs) === '.git') found = true; return !found && (!isDir || !EXCLUDED_BOT_DIRS.has(basename(abs))); })) if (found) break;
  return found;
}

const stamp = (at: number): string => new Date(at - new Date(at).getTimezoneOffset() * 60_000).toISOString().slice(0, 19).replace(/:/g, '').replace('T', ' ');

export async function writeMergeBackup(ctx: CoreCtx, bots: readonly Bot[], groups: readonly Group[], now = Date.now()): Promise<MergeBackup> {
  const root = join(ctx.paths.dataDir, 'backups');
  const path = join(root, `Before one Labib ${stamp(now)}`);
  const tmp = `${path}.tmp`;
  rmSync(tmp, { recursive: true, force: true });
  mkdirSync(tmp, { recursive: true });
  try {
    const whole = new Set<string>();
    const agents: BackedAgent[] = [];
    for (const bot of bots) {
      const file = `${String(agents.length + 1).padStart(2, '0')} ${bot.slug}${BUNDLE_SUFFIX}`;
      const at = join(tmp, file);
      const { left } = await ctx.s.botBundle.pack(bot, at);
      const { size } = statSync(at);
      if (size <= READ_MAX) {
        if (!new ZipReader(readFileSync(at)).read('manifest.json')) throw new Error(`${file} can't be read back`);
        if (!left && !hasRepository(bot.workspace)) whole.add(bot.id);
      }
      let references: string[] = [];
      try { references = ctx.s.knowledge ? (await ctx.s.knowledge.list({ botId: bot.id })).items.map((f) => f.fileId) : []; } catch { /* none kept */ }
      agents.push({ id: bot.id, name: bot.name, file, extra: Object.fromEntries(EXTRA.filter((k) => bot[k] !== undefined).map((k) => [k, bot[k]])), references });
    }
    const rooms = groups.map((group): BackedGroup => ({
      group,
      chats: groupChats(group).map((c) => ({
        fromId: c.id, title: c.title, createdAt: c.createdAt,
        messages: ctx.s.groups.history(group.id, { chatId: c.id, limit: 100_000 }).messages.map(({ from, text, mentions, hop, createdAt }) => ({ from, text, mentions, hop, createdAt })),
      })),
    }));
    const m: Manifest = { v: 1, at: now, hostName: ctx.deps.hostName, agents, groups: rooms };
    writeFileSync(join(tmp, MANIFEST), JSON.stringify(m, null, 2), { mode: 0o600 });
    renameSync(tmp, path);
    return { path, agents: agents.length, groups: rooms.length, whole };
  } catch (e) {
    rmSync(tmp, { recursive: true, force: true });
    throw e;
  }
}

/**
 * The agents of a backup, made again as new ones beside those that are here (so on every copy). What came back is noted
 * in the backup: asked again after a failure, only the rest comes.
 */
export async function bringBack(ctx: CoreCtx, path: string): Promise<{ agents: number; failed: string[] }> {
  const m = JSON.parse(readFileSync(join(path, MANIFEST), 'utf8')) as Manifest;
  if (m?.v !== 1) throw new Error('not a backup this Labib can read');
  const back = (m.back ??= { agents: {}, groups: [] });
  const keep = () => writeFileSync(join(path, MANIFEST), JSON.stringify(m, null, 2), { mode: 0o600 });
  const failed: string[] = [];
  let agents = 0;
  for (const a of m.agents) {
    if (back.agents[a.id]) continue;
    try {
      const file = ctx.s.files.upload(readFileSync(join(path, a.file)), a.file, 'application/zip');
      const { bot } = await ctx.s.botBundle.import({ fileId: file.id, nameIfTaken: `${a.name} (${m.hostName})` });
      back.agents[a.id] = bot.id;
      keep();
      agents++;
      const extra = BotSchema.partial().safeParse(a.extra);
      if (extra.success && Object.keys(a.extra).length) ctx.s.bots.update(bot.id, Object.fromEntries(Object.entries(extra.data).filter(([k]) => k in a.extra)) as MethodParams<'bots.update'>['patch']);
      const files = a.references.filter((id) => ctx.s.files.getRecord(id));
      if (files.length) await ctx.s.knowledge?.add({ botId: bot.id, fileIds: files.slice(0, 50) });
    } catch (e) {
      ctx.log.warn(`first merge: ${a.name} could not be brought back`, errMsg(e));
      if (!back.agents[a.id]) failed.push(a.name);
    }
  }
  for (const { group, chats } of m.groups) {
    if (back.groups.includes(group.id)) continue;
    const now = (id: string | undefined) => (id ? back.agents[id] ?? id : id);
    // (Labib's own agent may have stayed: it wasn't in the backup)
    const members = group.botIds.map((id) => now(id)!).filter((id) => ctx.s.bots.get(id));
    const lead = now(group.leadId);
    if (!members.length || members.length < group.botIds.length) { if (members.length) failed.push(group.name); continue; }
    try {
      const g = ctx.s.groups.create({ name: group.name, botIds: members, ...(lead && members.includes(lead) ? { leadId: lead } : {}) });
      back.groups.push(group.id);
      keep();
      ctx.s.groups.restore({ id: g.id, fromId: group.id, chats: chats.map((c) => ({ ...c, messages: c.messages.map((x) => ({ ...x, mentions: (x.mentions ?? []).map((id) => now(id)!), from: { ...x.from, ...(x.from.botId ? { botId: now(x.from.botId) } : {}) } })) })) });
    } catch (e) { ctx.log.warn(`first merge: the group ${group.name} could not be brought back`, errMsg(e)); failed.push(group.name); }
  }
  return { agents, failed };
}
