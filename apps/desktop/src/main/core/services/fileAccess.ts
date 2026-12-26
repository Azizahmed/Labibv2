// LABIB: the whole file is Labib's (registered in docs/UPSTREAM.md)
/**
 * The folders each bot's agent may use on this computer (labib/packages/file-access, the owner's decision 2026-12-07):
 * its own folder, its working folder and the chat's, plus the folders the person allows in Settings › Agent
 * capabilities › Folders (`Settings.fileAccess`). Decided here, by the calling bot's id, for:
 * - every agent session (`forSession`): its process and terminals run in the sandbox where there is one, its ACP file
 *   requests are checked, and Claude Code and OpenCode get their own deny rules;
 * - every path a bot hands the core (`checkHandOver`): sending a file, hearing one, a page's pictures.
 * A cloud computer is left as it is (gVisor and the agents' own user already keep them apart there).
 */
import { homedir } from 'node:os';
import { getPathString, type McpServer, type SessionFolders } from '@appubot/agent-runtime';
import { providerBase, type Bot, type FileAccessStatus, type Thread } from '@appubot/protocol';
import { FolderRefused, browseFolders, confinement, folderPolicy, inPersonFolders, mayHandOver, refusalMessage, sessionFolders, type FolderListing, type FolderPolicy } from '@labib/file-access';
import type { CoreCtx } from '../context';
import { agentDirOf } from '../context';
import { RpcError } from '../util';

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
    if (!this.applies) return undefined;
    const programs = mcpServers.flatMap((m) => (m.type === 'http' ? [] : [m.command, ...m.args]));
    const policy = this.policy(bot, thread, { programs, path: await getPathString().catch(() => process.env.PATH ?? ''), ...(loginHome ? { loginHome } : {}) });
    return sessionFolders(policy, providerBase(providerId), cwd);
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
    if (!this.applies || !threadId) return;
    const thread = this.ctx.s.threads.get(threadId);
    const bot = thread && this.ctx.s.bots.get(thread.botId);
    if (!bot) return;
    if (!mayHandOver(this.policy(bot, thread), path)) throw new RpcError('forbidden', refusalMessage(path));
  }
}
