/**
 * LABIB: this computer's apps and screen, used by the person's agents in the cloud (the agents' end is `pcUse.ts`; the
 * owner, 2027-01-01: computer use is on the person's own computer only, never on the cloud one). Off until the person
 * switches it on in Settings › Computer use: that makes a link of its own kind (`macLink.create {for: 'computer'}`), and
 * switching it off takes the link back at once.
 *
 * What holds here, on the computer the screen belongs to:
 *  - a step is done by this computer's own computer use, with its settings (background mode, the pause in the tray);
 *  - while an agent works, a sign stays on the screen with its name and a Stop button (`CoreDeps.pcSign`). Stop ends the
 *    person's yes for that chat (`grant`): later steps are refused until they say yes again there;
 *  - a button that spends money is never pressed on the cloud's word alone: the answer is `confirm`, and the same step
 *    comes back with `confirmed` once the person said yes in the chat;
 *  - Labib's own windows are out of reach (`ComputerService.step`): an agent can't answer its own approval.
 *
 * The agent's chat isn't on this computer, so nothing here hears its turn end: the cloud says so (`end`), and a session
 * with no step for `SESSION_IDLE_MS` ends by itself.
 */
import type { LinkAgent, LinkComputerHello, LinkComputerRequest, LinkComputerResult } from '@appubot/protocol';
import type { CoreCtx } from '../context';
import { errMsg, RpcError } from '../util';

/** The sign on the screen (`electron/pcSign.ts`; absent in tests and headless). */
export interface PcSignHost {
  /** `names`: the agents using this computer now */
  show(o: { names: string[]; onStop: () => void }): void;
  hide(): void;
  /** an agent's click is about to land at this screen point (as the computer backend gives it): the sign gets out of the way */
  clear?(pt: { x: number; y: number }): Promise<void>;
}

interface Session { grant: string; agent: LinkAgent; lastAt: number; running: number }

/** an agent thinks between steps: its sign stays this long after the last one */
export const SESSION_IDLE_MS = 2 * 60_000;
const SWEEP_MS = 10_000;
/** ended grants remembered (a grant is random: an old one never comes back by chance) */
const STOPPED_KEEP = 200;

export class PcControlService {
  /** by the chat in the cloud */
  private sessions = new Map<string, Session>();
  private stopped = new Set<string>();
  private timer: ReturnType<typeof setInterval> | null = null;
  /** overrides SESSION_IDLE_MS (tests) */
  idleMs: number | null = null;

  constructor(private ctx: CoreCtx) {}

  /** the agents using this computer now */
  active(): string[] { return [...this.sessions.values()].map((s) => s.agent.name); }

  async handle(req: LinkComputerRequest): Promise<LinkComputerHello | LinkComputerResult> {
    if (req.op === 'hello') return this.hello();
    if (req.op === 'end') {
      const s = this.sessions.get(req.threadId);
      if (s && s.grant === req.grant) this.close(req.threadId, true);
      return { ok: true };
    }
    if (this.stopped.has(req.grant)) throw new RpcError('stopped', 'The user pressed Stop on their computer.');
    const s = this.open(req.threadId, req.grant, req.agent);
    let ask: string | undefined;
    const away = {
      stopped: () => this.stopped.has(req.grant),
      aim: async (pt: { x: number; y: number }) => { await this.ctx.deps.pcSign?.clear?.(pt); },
      confirm: async (label: string) => { if (label === req.confirmed) return true; ask = label; return false; },
    };
    s.running++;
    try {
      const r = req.op === 'act'
        ? await this.ctx.s.computer.act(req.action, req.threadId, away)
        : await this.ctx.s.computer.batch(req.steps, req.look, req.threadId, away);
      if (ask !== undefined) return { ok: false, confirm: ask };
      if (away.stopped()) throw new RpcError('stopped', 'The user pressed Stop on their computer.');
      return { ok: r.ok, ...('done' in r ? { done: (r as { done: number }).done } : {}), ...(r.frame ? { frame: r.frame } : {}), ...(r.text !== undefined ? { text: r.text } : {}) };
    } finally {
      s.running--;
      s.lastAt = Date.now();
    }
  }

  /** The person's Stop (the sign's button, or the switch in Settings): every agent from the cloud lets go now. */
  stop(): void {
    for (const [threadId, s] of [...this.sessions]) {
      this.stopped.add(s.grant);
      this.close(threadId, false);
    }
    while (this.stopped.size > STOPPED_KEEP) this.stopped.delete(this.stopped.values().next().value!);
  }

  shutdown(): void { this.stop(); }

  private hello(): LinkComputerHello {
    const c = this.ctx.s.computer;
    const why = !this.ctx.s.settings.get().computer.enabled ? 'Computer use is turned off on it (Settings › Computer use).'
      : c.isPaused() ? 'The user paused computer use on it (Labib’s icon by the clock, Quick Settings).'
      : this.ctx.deps.screenLocked?.() ? 'Its screen is locked.'
      : undefined;
    return { hostName: this.ctx.deps.hostName, platform: process.platform, ready: !why, ...(why ? { why } : {}) };
  }

  private open(threadId: string, grant: string, agent: LinkAgent): Session {
    let s = this.sessions.get(threadId);
    if (!s || s.grant !== grant) {
      s = { grant, agent, lastAt: Date.now(), running: 0 };
      this.sessions.set(threadId, s);
      this.ctx.log.info('pc control: an agent in the cloud started using this computer');
    }
    s.agent = agent;
    s.lastAt = Date.now();
    this.ctx.s.computer.cursor.guest(threadId, agent);
    this.sign();
    if (!this.timer) { this.timer = setInterval(() => this.sweep(), this.idleMs ? Math.min(this.idleMs, SWEEP_MS) : SWEEP_MS); this.timer.unref?.(); }
    return s;
  }

  private close(threadId: string, front: boolean): void {
    if (!this.sessions.delete(threadId)) return;
    this.ctx.s.computer.turnEnded(threadId, front);
    this.ctx.s.computer.cursor.guest(threadId, null);
    this.sign();
    if (!this.sessions.size && this.timer) { clearInterval(this.timer); this.timer = null; }
  }

  private sweep(): void {
    const old = Date.now() - (this.idleMs ?? SESSION_IDLE_MS);
    for (const [threadId, s] of [...this.sessions]) if (!s.running && s.lastAt < old) this.close(threadId, false);
  }

  private sign(): void {
    const host = this.ctx.deps.pcSign;
    if (!host) return;
    try {
      const names = [...new Set(this.active())];
      if (names.length) host.show({ names, onStop: () => this.stop() }); else host.hide();
    } catch (e) { this.ctx.log.warn('pc control: the sign could not be drawn', errMsg(e)); }
  }
}
