/**
 * What the Office manager's host needs of the core, as a structural type: the host stays Labib's own, and the core
 * (apps/desktop/src/main/core) does not import it back. The app's `CoreCtx` satisfies this; the desktop's type-check
 * is where that is held (apps/desktop/src/main/index.ts hands the host its `CoreCtx`).
 */
import type { Bot, Group, Message, MethodParams, MethodResult, Part, PermissionRequest, Provider, Routine, Settings, Task, Thread } from '@appubot/protocol';

/** The agent session a call comes from: the bot behind the token, and the thread it runs in. */
export interface CallerContext { threadId: string; botId: string }

/** How a card was answered (`AgentBridgeService.open`). */
export interface CardOutcome { answer: string; declined?: boolean }

export interface OfficeCore {
  /** `systemDir`: the computer's own folder, shared by every workspace (default `dataDir`): the manager's state and audit */
  paths: { dataDir: string; systemDir?: string; botsRoot: string; /** the bridge's file: packaged, the catalogue sits beside its folder */ bridgePath?: string };
  /** the open workspace's bot list, written directly only to give it the manager's record (its one id and folder) */
  store: { bots: { get(): Bot[]; update(fn: (v: Bot[]) => Bot[] | void): Bot[] } };
  deps: { systemLanguage?: () => string | undefined; showApp?: (threadId?: string) => void };
  log: { info(msg: string, ...a: unknown[]): void; warn(msg: string, ...a: unknown[]): void };
  s: {
    settings: { get(): Settings; update(patch: Partial<Settings>): Settings };
    bots: {
      list(): Bot[];
      get(id: string): Bot | undefined;
      create(p: MethodParams<'bots.create'>): Bot;
      update(id: string, patch: MethodParams<'bots.update'>['patch']): Bot;
      delete(id: string, deleteWorkspace: boolean): Promise<unknown>;
      /** writes a bot's folder (its generated instructions; never its memory or skills) */
      scaffold(bot: Bot, regenerate: boolean): void;
      /** a bot's memory file: hiring a ready agent adds what it starts knowing */
      getMemory(id: string): { memory: string; path: string };
      setMemory(id: string, memory: string): unknown;
    };
    threads: {
      list(o?: { botId?: string; limit?: number }): Thread[];
      get(id: string): Thread | undefined;
      messages(id: string, o?: { before?: number; limit?: number }): Message[];
      findMessage(threadId: string, messageId: string): Message | undefined;
    };
    chat: { listPermissions(): PermissionRequest[]; appendPart(threadId: string, part: Part): { messageId: string; partIndex: number } };
    agentBridge: {
      messageBot(a: CallerContext, p: MethodParams<'agent.bots.message'>): Promise<MethodResult<'agent.bots.message'>>;
      open(a: CallerContext, q: { question: string; options: string[] }, timeoutSec: number): Promise<CardOutcome | null>;
      createBot(a: CallerContext, p: MethodParams<'agent.bots.create'>): Promise<MethodResult<'agent.bots.create'>>;
      createRoutine(a: CallerContext, p: MethodParams<'agent.routines.create'>): Promise<MethodResult<'agent.routines.create'>>;
    };
    /** one synced Labib (docs/SYNC-PLAN.md): which agent the person's other computers know as the Office manager */
    sync?: { officeManager(): string | undefined; setOfficeManager(id: string): void };
    groups: { list(): Group[]; create(p: MethodParams<'groups.create'>): Group; delete(id: string): unknown };
    routines: { list(): Routine[]; create(p: MethodParams<'routines.create'>): Routine };
    providers: { list(): Provider[] };
    skills: { save(botId: string, name: string, description: string, body: string): unknown };
    /** My tasks (`CoreDeps.tasks`, @labib/tasks), asked as the manager's own session: the host knows it is the manager by its id */
    tasks?: {
      list(p: { dismissed: boolean }, who: { role: 'agent'; agent: CallerContext }): { items: Task[] };
      add(p: { title: string; notes?: string; priority?: Task['priority']; due?: string; time?: string; duration?: number }, who: { role: 'agent'; agent: CallerContext }): Task;
    };
  };
}
