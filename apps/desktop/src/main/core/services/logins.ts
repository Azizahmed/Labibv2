/**
 * Whose logins a bot runs on (a team admin's setting, `CloudInfo.logins`): on a team's
 * AppuBot Cloud computer set to `own`, every person has a login scope of their own, `member:<id>`: the agent CLIs run
 * with a home folder of theirs (`<dataDir>/members/<id>/home`: Claude Code, Codex, OpenCode, Gemini and every other
 * agent keep their sign-in under their home, so one folder per person separates them all, new agents included), and
 * their saved API keys (`agent-keys.json`), Vault (`vault.json`) and connected apps (`apps.json`) live in that folder
 * too. A bot belongs to the person whose device made it (`Bot.memberId`) and runs in their scope; a bot nobody owns
 * yet runs in an empty scope until an admin assigns it. On `shared`, on a personal cloud computer and on a Mac the
 * scope is `''`: the computer's own files and home, as always. Switching loses nothing: each scope's files stay, and
 * the bots' agents restart with their conversations resumed under the other set.
 */
import { chmodSync, chownSync, cpSync, existsSync, mkdirSync, readdirSync, renameSync, rmSync, rmdirSync } from 'node:fs';
import { join } from 'node:path';
import type { Bot, CloudTeamLogins } from '@appubot/protocol';
import { botLoginsText } from '@appubot/chat-core';
import type { CoreCtx, MemberUser } from '../context';

/** `''` = this computer's own; `member:<id>` a team member's; `member:unassigned` a team bot nobody owns yet (`own` only) */
export type LoginScope = string;
export const UNASSIGNED_SCOPE = 'member:unassigned';
export const memberScope = (memberId: string): LoginScope => `member:${memberId}`;

export class LoginsService {
  constructor(private ctx: CoreCtx) {}

  /** a team's cloud computer: its setting; elsewhere none */
  mode(): CloudTeamLogins | undefined { return this.ctx.s.system.cloudLogins(); }
  /** logins are sorted by person here (a team's computer on `own`) */
  own(): boolean { return this.mode() === 'own'; }

  scopeOfMember(memberId: string | undefined): LoginScope { return this.own() && memberId ? memberScope(memberId) : ''; }
  scopeOfBot(bot: Pick<Bot, 'memberId'>): LoginScope { return this.own() ? (bot.memberId ? memberScope(bot.memberId) : UNASSIGNED_SCOPE) : ''; }
  scopeOfBotId(botId: string): LoginScope { return this.scopeOfBot(this.ctx.s.bots.require(botId)); }
  /** the scope of a device's call: the member it belongs to (an admin's too: in `own` admins use their own logins like everyone) */
  scopeOfCall(cx: { member?: string }): LoginScope { return this.scopeOfMember(cx.member); }

  /** the scope's folder under the data/system folder (`''`: the data folder itself), made 0700 */
  dirOf(scope: LoginScope): string {
    if (!scope) return this.ctx.paths.dataDir;
    const dir = join(this.membersRoot(), this.slug(scope));
    this.ensureDir(dir);
    return dir;
  }
  /** the people's folders: in the data folder, or in the system folder where they are OS users of their own */
  private membersRoot(): string {
    return join(this.ctx.deps.memberUsers && this.ctx.paths.systemDir ? this.ctx.paths.systemDir : this.ctx.paths.dataDir, 'members');
  }
  /** the OS user a scope's processes run as, where the host keeps people apart that way */
  userOf(scope: LoginScope): MemberUser | undefined {
    return scope ? this.ctx.deps.memberUsers?.(scope) : undefined;
  }
  /** moves earlier member folders into per-OS-user homes when OS-user isolation is enabled */
  adopt(): void {
    const old = join(this.ctx.paths.dataDir, 'members');
    if (!this.ctx.deps.memberUsers || old === this.membersRoot() || !existsSync(old)) return;
    for (const name of readdirSync(old)) {
      const scope = memberScope(name);
      const user = this.userOf(scope);
      if (!user) continue;
      const from = join(old, name);
      const to = this.dirOf(scope);
      for (const f of readdirSync(from)) {
        try {
          if (f === 'home') {
            cpSync(join(from, f), user.home, { recursive: true, force: false });
            rmSync(join(from, f), { recursive: true, force: true });
            this.shareTree(user.home, scope);
          } else if (!existsSync(join(to, f))) {
            renameSync(join(from, f), join(to, f));
          }
        } catch (e) { this.ctx.log.warn(`logins: could not move ${name}'s ${f}`, String(e)); }
      }
      try { rmdirSync(from); this.ctx.log.info(`logins: ${name}'s files moved in`); } catch { /* something stayed */ }
    }
  }
  /** the home folder the scope's agents run with (`LoginEnv.loginHome`); none for the computer's own */
  homeOf(scope: LoginScope): string | undefined {
    if (!scope) return undefined;
    const user = this.userOf(scope);
    if (user) return user.home;
    // LABIB: with a folder of the agents' own (`CorePaths.agentDir`) the home goes there, apart from the scope's keys
    const agents = this.ctx.paths.agentDir;
    const home = agents ? join(agents, 'members', this.slug(scope), 'home') : join(this.dirOf(scope), 'home');
    // LABIB: the folders above the home are the core's, and the agents' user must pass through them to reach it: 0711
    // lets it pass without listing who is there (0700 stopped every agent of a team's computer at its first message)
    if (agents) for (const d of [join(agents, 'members'), join(agents, 'members', this.slug(scope))]) this.ensureDir(d, 0o711);
    // LABIB: on a company's computer it is that person's alone; a home that can't be closed to the others isn't used
    const people = this.ctx.deps.people;
    if (people) {
      mkdirSync(home, { recursive: true, mode: 0o700 });
      people.keep(home, scope);
      return home;
    }
    this.ensureDir(home);
    // LABIB: B.4: agents' folders outside the core's data, owned by their user
    if (agents) this.ctx.deps.agentOwn?.(home);
    return home;
  }
  /** a per-scope file (`agent-keys.json`, `vault.json`, `apps.json`) */
  fileOf(scope: LoginScope, name: string): string { return join(this.dirOf(scope), name); }
  /** what the runtime gets for a scope */
  loginEnv(scope: LoginScope): { loginHome?: string; loginScope?: string; runAs?: { uid: number; gid: number }; personEnv?: Record<string, string> } {
    const loginHome = this.homeOf(scope);
    const user = this.userOf(scope);
    return { ...(loginHome ? { loginHome } : {}), ...(scope ? { loginScope: scope } : {}), ...(user ? { runAs: { uid: user.uid, gid: user.gid } } : {}), ...(scope && this.ctx.deps.people ? { personEnv: this.personEnv(scope) } : {}) };
  }
  /** LABIB: whose program it is, for one started outside the agent runtime (git, a usage check, a password manager) */
  personEnv(scope: LoginScope): Record<string, string> { return (scope && this.ctx.deps.people?.env(scope)) || {}; }
  /** LABIB: a bot's folder is its person's alone on a company's computer (nothing to do elsewhere) */
  keepBotFolder(bot: Pick<Bot, 'memberId' | 'workspace'>): void {
    const scope = this.scopeOfBot(bot);
    if (scope) this.ctx.deps.people?.keep(bot.workspace, scope);
  }
  /** LABIB: every bot's, at the start and when a computer becomes a company's */
  keepBotFolders(): void {
    if (!this.own() || !this.ctx.deps.people) return;
    for (const b of this.ctx.s.bots.list()) {
      try { this.keepBotFolder(b); } catch (e) { this.ctx.log.error(`could not close ${b.workspace} to the others`, String(e)); }
    }
  }
  /** a folder the scope's OS user and the core both work in: setgid + 2770 */
  share(dir: string, scope: LoginScope): void {
    const user = this.userOf(scope);
    if (!user || process.platform === 'win32') return;
    try { chownSync(dir, -1, user.gid); chmodSync(dir, 0o2770); } catch { /* ignore */ }
  }
  shareTree(dir: string, scope: LoginScope): void {
    const user = this.userOf(scope);
    if (!user || process.platform === 'win32' || !existsSync(dir)) return;
    this.share(dir, scope);
    try {
      for (const entry of readdirSync(dir, { withFileTypes: true })) {
        const p = join(dir, entry.name);
        if (entry.isDirectory()) this.shareTree(p, scope);
        else if (entry.isFile()) { try { chownSync(p, -1, user.gid); chmodSync(p, 0o660); } catch { /* ignore */ } }
      }
    } catch { /* ignore */ }
  }

  /** the people the computer knows (their devices are paired), for naming whose logins a bot uses */
  members(): { id: string; email: string }[] { return this.ctx.s.devices.members(); }
  /** "Uses ada@acme.com's logins" / "Uses the team's logins" / "Uses no one's logins yet"; nothing off a team's cloud computer */
  botLoginsLine(bot: Pick<Bot, 'memberId'>): string | undefined {
    const mode = this.mode();
    if (!mode) return undefined;
    const email = bot.memberId ? this.members().find((m) => m.id === bot.memberId)?.email : undefined;
    return botLoginsText(mode, bot.memberId ? { email: email || bot.memberId } : undefined);
  }

  // LABIB: B.4: agents' folders outside the core's data, owned by their user
  private slug(scope: LoginScope): string { return scope.replace(/^member:/, '').replace(/[^A-Za-z0-9_-]/g, '_'); }

  private ensureDir(dir: string, mode = 0o700): void {
    try { mkdirSync(dir, { recursive: true, mode }); chmodSync(dir, mode); } catch { /* exists, or a read-only disk: the next write says */ }
  }
}
