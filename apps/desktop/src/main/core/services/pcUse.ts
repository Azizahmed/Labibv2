/**
 * LABIB: computer use for the agents on the person's cloud computer. They work in the cloud, but the apps they use are on
 * the person's own computer and nowhere else (the owner, 2027-01-01: no computer use on the cloud computer, for
 * simplicity). Every `computer_*` step is sent to that computer over the end-to-end link lent folders use (`macFiles.ts`)
 * and done there (`pcControl.ts` holds its rules: its sign, its Stop, its pause).
 *
 *  - The person switches it on from their own computer (Settings › Computer use), which hands this one the link.
 *    Without it the agents have no computer tools, and their instructions say how to switch it on.
 *  - The first use in each chat waits for the person's yes in that chat; Stop on the computer ends it.
 *  - A computer that is off, asleep or paused is said so before the person is asked anything.
 *  - One person's own cloud computer only: a team's has none.
 *
 * The link's token is kept where the bots can't read it, as `macFiles.ts` keeps its own (`<systemDir>/pc-use.json`, 0600).
 */
import { join } from 'node:path';
import { WebSocket } from 'ws';
import { relaySession, type RelayTransportCtor } from '@appubot/client';
import {
  LINK_COMPUTER_PATH, LinkComputerHelloSchema, LinkComputerResultSchema, computerUseSupported, fromBase64Url, machineName, newId,
  type ComputerAction, type ComputerFrame, type LinkAgent, type LinkComputerRequest, type LinkComputerResult, type MethodParams, type MethodResult, type PcUseStatus,
} from '@appubot/protocol';
import type { CoreCtx } from '../context';
import { systemDirOf } from '../context';
import { JsonFile } from '../store';
import { errMsg, RpcError } from '../util';
import { notConfirmed } from './computer';
import { masked, summarizeAction } from './computerHelpers';

interface StoredPc { linkId: string; name: string; platform: string; connectId: string; connectKey: string; token: string; since: number }
type Step = { op: 'act'; action: ComputerAction } | { op: 'batch'; steps: ComputerAction[]; look: 'window' | 'picture' | 'none' };
type Batch = { ok: boolean; done: number; frame?: ComputerFrame; text?: string };

const ws: RelayTransportCtor = WebSocket as unknown as RelayTransportCtor;
const HELLO_TIMEOUT_MS = 20_000;
/** a batch may wait for the person to pause, and its steps take their time */
const STEP_TIMEOUT_MS = 180_000;
/** the link stays up between an agent's steps */
const LINK_IDLE_MS = 60_000;
/** buttons that spend money one call may ask about */
const CONFIRMS_MAX = 3;

/** where the person switches it on, for an agent to pass on */
export const PC_SWITCH = 'Labib on their own computer → Settings › Computer use → “Let your agents use this computer”';

/** Whether a bot's `computer_*` tools have a computer to work on: this one, or for a cloud computer the person's own. */
export function computerUseHere(ctx: CoreCtx): boolean {
  return ctx.deps.cloud ? !!ctx.s.pcUse?.linked() : computerUseSupported(process.platform);
}

export class PcUseService {
  private file: JsonFile<{ pc?: StoredPc }>;
  /** the person's yes, by chat */
  private grants = new Map<string, string>();
  /** a card waiting for it: steps sent side by side share one */
  private asking = new Map<string, Promise<string>>();
  /** chats that got a no this turn: not asked again until the next one */
  private refused = new Set<string>();
  /** chats with an agent at work on the computer this turn */
  private using = new Set<string>();

  constructor(private ctx: CoreCtx) {
    this.file = new JsonFile<{ pc?: StoredPc }>(join(systemDirOf(ctx.paths), 'pc-use.json'), () => ({}), 150, ctx.log, (raw) => {
      const p = (raw as { pc?: StoredPc } | undefined)?.pc;
      return p && typeof p.token === 'string' && typeof p.connectId === 'string' && typeof p.connectKey === 'string' ? { pc: p } : {};
    }, 0o600);
  }

  start(): void {
    this.ctx.s.chat.onTurnCompleted((e) => {
      this.refused.delete(e.threadId);
      const grant = this.grants.get(e.threadId);
      if (!this.using.delete(e.threadId) || !grant) return;
      void this.send({ op: 'end', grant, threadId: e.threadId }, HELLO_TIMEOUT_MS).catch((err) => this.ctx.log.debug('pc use: the end was not heard', errMsg(err)));
    });
  }

  /** the person's computer the agents may use: its name and its kind ("Mac", "PC"), for what they are told */
  linked(): { name: string; platform: string; machine: string } | undefined {
    const p = this.file.get().pc;
    return p && { name: p.name, platform: p.platform, machine: machineName(p.platform) };
  }

  status(): PcUseStatus {
    const p = this.file.get().pc;
    return p ? { linked: { linkId: p.linkId, name: p.name, platform: p.platform, since: p.since } } : {};
  }

  link(p: MethodParams<'pcUse.link'>): PcUseStatus {
    if (!this.ctx.deps.cloud) throw new RpcError('unsupported', 'Agents here already use this computer.');
    if (fromBase64Url(p.connectKey)?.length !== 32) throw new RpcError('invalid_params', 'That link’s key can’t be read.');
    this.file.set({ pc: { linkId: p.linkId, name: p.name, platform: p.platform, connectId: p.connectId, connectKey: p.connectKey, token: p.token, since: Date.now() } });
    this.changed(`linked to a ${machineName(p.platform)}`);
    return this.status();
  }

  unlink(): PcUseStatus {
    if (!this.file.get().pc) return {};
    this.file.set({});
    this.changed('unlinked');
    return {};
  }

  async check(): Promise<MethodResult<'pcUse.check'>> {
    const pc = this.file.get().pc;
    if (!pc) return { ok: false, error: 'No computer is linked.' };
    try { await this.hello(); return { ok: true, name: pc.name }; } catch (e) { return { ok: false, name: pc.name, error: errMsg(e) }; }
  }

  /* ---------- the agents' steps ---------- */

  async act(action: ComputerAction, threadId: string): Promise<{ ok: boolean; frame?: ComputerFrame; text?: string }> {
    const r = await this.run(threadId, { op: 'act', action });
    this.tell(threadId, [action], r);
    return { ok: r.ok, ...(r.frame ? { frame: r.frame } : {}), ...(r.text !== undefined ? { text: r.text } : {}) };
  }

  async batch(steps: ComputerAction[], look: 'window' | 'picture' | 'none', threadId: string): Promise<Batch> {
    const r = await this.run(threadId, { op: 'batch', steps, look });
    this.tell(threadId, steps.slice(0, Math.max(1, (r.done ?? 0) + (r.ok ? 0 : 1))), r);
    return { ok: r.ok, done: r.done ?? 0, ...(r.frame ? { frame: r.frame } : {}), ...(r.text !== undefined ? { text: r.text } : {}) };
  }

  private async run(threadId: string, step: Step): Promise<LinkComputerResult> {
    const thread = this.ctx.s.threads.get(threadId);
    const bot = thread && this.ctx.s.bots.get(thread.botId);
    if (!thread || !bot) throw new RpcError('not_found', 'That chat isn’t there any more.');
    this.require();
    if (!bot.computerUse || !this.ctx.s.settings.get().computer.enabled) throw new RpcError('disabled', 'Computer use is turned off in Labib settings');
    const agent: LinkAgent = {
      id: bot.id, name: bot.name, color: bot.color, shape: bot.shape, chief: bot.chief,
      ...(bot.avatarStyle !== undefined ? { avatarStyle: bot.avatarStyle } : {}),
    };
    const grant = await this.allowed(threadId);
    let confirmed: string | undefined;
    this.using.add(threadId);
    for (let asked = 0; ; asked++) {
      const r = LinkComputerResultSchema.parse(await this.send({ ...step, grant, threadId, agent, ...(confirmed !== undefined ? { confirmed } : {}) }, STEP_TIMEOUT_MS));
      if (r.confirm === undefined) return r;
      if (asked >= CONFIRMS_MAX || !(await this.ctx.s.chat.confirmPurchase(threadId, r.confirm))) return { ok: false, done: 0, text: notConfirmed(r.confirm) };
      confirmed = r.confirm;
    }
  }

  /** The person's yes for this chat: asked once, when the computer is there to be used. */
  private allowed(threadId: string): Promise<string> {
    const have = this.grants.get(threadId);
    if (have) return Promise.resolve(have);
    const waiting = this.asking.get(threadId);
    if (waiting) return waiting;
    const ask = (async () => {
      const pc = this.require();
      const no = `The user said no to using ${pc.name}. Don't ask again now: carry on another way, or tell them what you would need it for.`;
      if (this.refused.has(threadId)) throw new RpcError('forbidden', no);
      await this.hello();
      const answer = await this.ctx.s.chat.confirmComputer(threadId, pc.name);
      if (answer === null) throw new RpcError('stopped', 'Stopped: the turn ended.');
      if (!answer) { this.refused.add(threadId); throw new RpcError('forbidden', no); }
      // taken back while the card was open
      if (this.file.get().pc?.linkId !== pc.linkId) throw this.none();
      const grant = newId('pcg');
      this.grants.set(threadId, grant);
      return grant;
    })().finally(() => this.asking.delete(threadId));
    this.asking.set(threadId, ask);
    return ask;
  }

  /** What the chat shows of a step done elsewhere: its picture and what it was, as this computer's own steps are shown. */
  private tell(threadId: string, steps: ComputerAction[], r: LinkComputerResult): void {
    const last = steps.length - 1;
    steps.forEach((a, i) => this.ctx.bus.emit('computer.action', {
      threadId, action: masked(a), ts: Date.now(), ok: r.ok || i < last, summary: r.ok || i < last ? summarizeAction(a) : (r.text ?? 'failed').slice(0, 300),
    }));
    if (r.frame) {
      r.frame = { ...r.frame, threadId };
      if (this.ctx.s.settings.get().computer.liveView) this.ctx.bus.emit('computer.frame', r.frame);
    }
  }

  /* ---------- the person's computer ---------- */

  private none(): RpcError { return new RpcError('unavailable', `You have no computer to use: the user hasn’t let their agents use theirs. They can switch it on in ${PC_SWITCH}.`); }
  private require(): StoredPc {
    const p = this.file.get().pc;
    if (!p) throw this.none();
    return p;
  }

  private async hello(): Promise<void> {
    const pc = this.require();
    const h = LinkComputerHelloSchema.parse(await this.send({ op: 'hello' }, HELLO_TIMEOUT_MS));
    if (!h.ready) throw new RpcError('unavailable', `${pc.name} can’t be used right now. ${h.why ?? ''} Tell the user.`);
  }

  private async send(body: LinkComputerRequest, timeoutMs: number): Promise<unknown> {
    const pc = this.require();
    const key = fromBase64Url(pc.connectKey);
    if (!key) throw this.none();
    const relayUrl = this.ctx.deps.connect?.relayUrl ?? process.env.APPUBOT_CONNECT_URL;
    let res: { status: number; body: Uint8Array };
    try {
      const session = relaySession({ connectId: pc.connectId, macKey: key, WebSocketImpl: ws, idleMs: LINK_IDLE_MS, ...(relayUrl ? { relayUrl } : {}) });
      res = await session.request({ method: 'POST', path: LINK_COMPUTER_PATH, headers: { authorization: `Bearer ${pc.token}`, 'content-type': 'application/json' } }, Buffer.from(JSON.stringify(body), 'utf8'), { timeoutMs });
    } catch (e) {
      throw new RpcError('unavailable', `${pc.name} isn’t reachable right now: it may be off, asleep or offline, or Labib isn’t open on it. Nothing else can be used in its place: tell the user to open Labib there, then try again. (${errMsg(e)})`);
    }
    let said: { error?: unknown; code?: unknown } | undefined;
    try { said = JSON.parse(Buffer.from(res.body).toString('utf8')) as typeof said; } catch { /* not JSON */ }
    if (res.status === 200 && said) return said;
    // switched off there: the link is dead, and the agents' instructions stop offering it
    if (res.status === 401) { if (this.file.get().pc?.linkId === pc.linkId) this.unlink(); throw this.none(); }
    const code = typeof said?.code === 'string' ? said.code : '';
    if (code === 'stopped') {
      if ('grant' in body && this.grants.get(body.threadId) === body.grant) this.grants.delete(body.threadId);
      throw new RpcError('stopped', `The user pressed Stop on ${pc.name}. Stop using it, and don't start again unless they ask you to (they will be asked to allow it again).`);
    }
    if (!code) throw new RpcError('unavailable', `Labib on ${pc.name} is too old for this. The user can update it there (Settings › About).`);
    throw new RpcError(code, typeof said?.error === 'string' ? said.error : `${pc.name} answered ${res.status}.`);
  }

  /** the agents' instructions and tools follow the link; their agents restart at their next turn */
  private changed(what: string): void {
    this.file.flush();
    this.grants.clear();
    this.refused.clear();
    this.using.clear();
    this.ctx.log.info(`pc use: ${what}`);
    try { this.ctx.s.bots.rescaffold(); } catch (e) { this.ctx.log.warn('pc use: the bots’ instructions could not be rewritten', errMsg(e)); }
  }
}
