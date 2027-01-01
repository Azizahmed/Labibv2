// LABIB: the whole file is Labib's (registered in docs/UPSTREAM.md)
/**
 * The folders each bot's agent may use on this computer (labib/packages/file-access, the owner's decision 2026-12-07):
 * its own folder, its working folder and the chat's, plus the folders the person allows in Settings › Agent
 * capabilities › Folders (`Settings.fileAccess`). Decided here, by the calling bot's id, for:
 * - every agent session (`forSession`): its process and terminals run in the sandbox where there is one, its ACP file
 *   requests are checked, and Claude Code and OpenCode get their own deny rules;
 * - every path a bot hands the core (`checkHandOver`): sending a file, hearing one, a page's pictures.
 * A person's cloud computer is left as it is (gVisor and the agents' own user already keep them apart there); on a
 * company's, each person's agents are held to what that person may open (`ofPerson`).
 */
import { homedir } from 'node:os';
import { getPathString, type McpServer, type SessionFolders } from '@appubot/agent-runtime';
import { providerBase, type Bot, type FileAccessStatus, type Thread } from '@appubot/protocol';
import { FolderRefused, browseFolders, confinement, folderPolicy, inPersonFolders, mayHandOver, refusalMessage, sessionFolders, type FolderListing, type FolderPolicy } from '@labib/file-access';
import type { CoreCtx } from '../context';
import { agentDirOf } from '../context';
import { RpcError } from '../util';

/** said when a bot's (or a room's) working folder is another person's on a company's computer (`labib.server…` translates it) */
export const NOT_THEIR_FOLDER = 'This agent can’t work in that folder: it belongs to someone else. Choose another one.';

export class FileAccessService {
  constructor(private ctx: CoreCtx) {}

  /** a cloud computer keeps its agents apart its own way: nothing here applies there */
  get applies(): boolean { return !this.ctx.deps.cloud; }

  status(): FileAccessStatus {
    if (!this.applies) return { level: 'cloud' };
    return confinement();
  }

  /** This computer's folders, for its person to choose one (`folders.browse`; who may ask: handlers.ts). */
  async browse(path?: string): Promise<FolderListing> {
    try {
      return await browseFolders(this.ctx.deps.homeDir ?? homedir(), path);
    } catch (e) {
      if (e instanceof FolderRefused) throw new RpcError('forbidden', 'Only the folders in your home folder can be opened here.');
      throw new RpcError('not_found', 'That folder can’t be opened.');
    }
  }

  /** the bot's own folders: its folder, its working folder, the chat's */
  private own(bot: Bot, thread?: Pick<Thread, 'cwd'>): string[] {
    return [bot.workspace, bot.folder, thread?.cwd].filter((p): p is string => !!p);
  }

  /** the home folders its agent runs with: this user's, and a team member's own when it runs on their logins */
  private homes(loginHome?: string): string[] {
    return [homedir(), this.ctx.deps.homeDir, process.env.HOME, loginHome].filter((h): h is string => !!h);
  }

  policy(bot: Bot, thread?: Pick<Thread, 'cwd'>, o: { loginHome?: string; programs?: string[]; path?: string } = {}): FolderPolicy {
    return folderPolicy({
      own: this.own(bot, thread),
      rules: this.ctx.s.settings.get().fileAccess?.folders,
      botId: bot.id,
      homes: this.homes(o.loginHome),
      agentDir: agentDirOf(this.ctx.paths),
      programs: [process.execPath, this.ctx.paths.bridgePath, ...(o.programs ?? [])],
      ...(o.path ? { path: o.path } : {}),
    });
  }

  /** The folders of a session the chat opens for `bot` (undefined on a cloud computer). */
  async forSession(bot: Bot, thread: Pick<Thread, 'cwd'>, providerId: string, cwd: string, mcpServers: McpServer[], loginHome?: string): Promise<SessionFolders | undefined> {
    if (!this.applies) {
      const held = this.ofPerson(bot);
      if (!held) return undefined;
      // its own folder is closed to the others before it starts; a working folder that isn't its person's is refused
      this.ctx.s.logins.keepBotFolder(bot);
      try { held.check(cwd, false); } catch { throw new RpcError('forbidden', NOT_THEIR_FOLDER); }
      return held;
    }
    const programs = mcpServers.flatMap((m) => (m.type === 'http' ? [] : [m.command, ...m.args]));
    const policy = this.policy(bot, thread, { programs, path: await getPathString().catch(() => process.env.PATH ?? ''), ...(loginHome ? { loginHome } : {}) });
    return sessionFolders(policy, providerBase(providerId), cwd);
  }

  /**
   * A company's computer: what the core opens for an agent there (its file requests, a file it sends) is what its person
   * could open themselves. The agent's own programs are held to it by the system (apps/headless/src/people.ts).
   */
  private ofPerson(bot: Bot): SessionFolders | undefined {
    const people = this.ctx.deps.people;
    const scope = this.ctx.s.logins.scopeOfBot(bot);
    if (!people || !scope) return undefined;
    return {
      check: (path, write) => { if (!people.may(scope, path, write)) throw new FolderRefused(path); },
      wrap: (launch) => launch,
      env: (env) => env,
    };
  }

  /**
   * Whether every one of `paths` is in the bot's folders (its own, its working folder, the chat's, the ones allowed for
   * it): what Accept edits lets its agent change without asking (ChatService `onPermission`). On a cloud computer too:
   * the choice means the same there.
   */
  inBotFolders(bot: Bot, thread: Pick<Thread, 'cwd'>, paths: readonly string[]): boolean {
    if (!paths.length) return false;
    const policy = this.policy(bot, thread);
    return paths.every((p) => inPersonFolders(policy, p));
  }

  /**
   * A file a bot hands the core (`path`, already resolved): refused, with the line it passes on, unless it is in the
   * bot's folders or a temp folder. The bot is the one whose chat `threadId` is.
   */
  checkHandOver(threadId: string | undefined, path: string): void {
    if (!threadId) return;
    const thread = this.ctx.s.threads.get(threadId);
    const bot = thread && this.ctx.s.bots.get(thread.botId);
    if (!bot) return;
    if (!this.applies) {
      try { this.ofPerson(bot)?.check(path, false); } catch { throw new RpcError('forbidden', refusalMessage(path)); }
      return;
    }
    if (!mayHandOver(this.policy(bot, thread), path)) throw new RpcError('forbidden', refusalMessage(path));
  }
}
