import type { ComputerRow, MoveRow } from '../db/tables';
import type { Services } from '../services';
import { MoveRefusal } from '../services/moves';
import { can, PanelRefusal, type Operator } from './service';

/**
 * Moving computers from the admin console (services/moves.ts does the work): only an operator with the `servers` right, each
 * act typed out (whose computer, or which server) and written to `panel_audit`. A viewer sees how the moves go.
 */
export interface MoveLine {
  id: string; computerId: string; /** the person's email, or the team's name */ owner: string; from: string; to: string | null; step: MoveRow['step']; error: MoveRow['error']; askedBy: string; batch: string | null;
  createdAt: number; stepAt: number; /** closed for its person, and back */ closedAt: number | null; backAt: number | null; finishedAt: number | null; sizeBytes: number | null;
  cancelling: boolean; canCancel: boolean; copy: MoveRow['copy']; /** the server the old copy is on */ copyOn: string | null; keepUntil: number | null; canGoBack: boolean;
}
export interface MovesPage {
  hosts: { name: string; answers: boolean; state: string | null; /** its labib-hostd can move computers */ moves: boolean; arch: string | null; computers: number | null; maxComputers: number | null; diskFreeMb: number | null; memAvailableMb: number | null }[];
  computers: { id: string; owner: string; host: string; state: ComputerRow['state']; moving: boolean }[];
  moves: MoveLine[];
}
const CANCELLABLE: readonly MoveRow['step'][] = ['queued', 'reserving', 'waiting', 'closing', 'saving', 'copying', 'filling', 'checking'];

export class PanelMoves {
  constructor(private s: Services) {}

  private hostOf(providerId: string | null): string { return providerId?.includes(':') ? providerId.split(':')[0]! : ''; }
  private async owners(cs: ComputerRow[]): Promise<Map<string, string>> {
    const { repo } = this.s.ctx;
    const ids = (kind: ComputerRow['ownerKind']) => [...new Set(cs.filter((c) => c.ownerKind === kind).map((c) => c.ownerId))];
    const people = ids('account'), teams = ids('team');
    const names = new Map([
      ...(people.length ? await repo.accounts.find({ id: { in: people } }) : []).map((a) => [`account ${a.id}`, a.email] as const),
      ...(teams.length ? await repo.teams.find({ id: { in: teams } }) : []).map((t) => [`team ${t.id}`, t.name] as const),
    ]);
    return new Map(cs.map((c) => [c.id, names.get(`${c.ownerKind} ${c.ownerId}`) ?? c.id]));
  }

  async page(): Promise<MovesPage> {
    const { repo, compute } = this.s.ctx;
    const moves = await repo.moves.find({}, { orderBy: ['createdAt', 'desc'], limit: 200 });
    const all = await repo.computers.find({ deletedAt: null });
    const gone = moves.map((m) => m.computerId).filter((id) => !all.some((c) => c.id === id));
    const owners = await this.owners([...all, ...(gone.length ? await repo.computers.find({ id: { in: gone } }) : [])]);
    const at = new Map(all.map((c) => [c.id, c.providerId]));
    return {
      hosts: ((await compute.mover?.hosts()) ?? []).map(({ name, room: r }) => ({
        name, answers: !!r, state: r?.state ?? null, moves: !!r?.transfers, arch: r?.arch ?? null, computers: r?.computers ?? null, maxComputers: r?.maxComputers ?? null, diskFreeMb: r?.diskFreeMb ?? null, memAvailableMb: r?.memAvailableMb ?? null,
      })),
      computers: all.filter((c) => c.state !== 'deleted' && this.hostOf(c.providerId)).map((c) => ({ id: c.id, owner: owners.get(c.id)!, host: this.hostOf(c.providerId), state: c.state, moving: moves.some((m) => m.live === c.id) })),
      moves: moves.map((m) => ({
        id: m.id, computerId: m.computerId, owner: owners.get(m.computerId) ?? m.computerId, from: m.fromHost, to: m.toHost, step: m.step, error: m.error, askedBy: m.askedBy, batch: m.batch,
        createdAt: m.createdAt, stepAt: m.stepAt, closedAt: m.closedAt, backAt: m.backAt, finishedAt: m.finishedAt, sizeBytes: m.archive?.sizeBytes ?? null,
        cancelling: m.cancel && !!m.live, canCancel: !!m.live && !m.cancel && CANCELLABLE.includes(m.step), copy: m.copy, copyOn: m.leftId ? this.hostOf(m.leftId) : null, keepUntil: m.keepUntil,
        canGoBack: m.step === 'done' && !m.live && m.copy === 'kept' && m.leftId === m.fromProviderId && at.get(m.computerId) === m.toProviderId,
      })),
    };
  }

  private allowed(op: Operator): void { if (!can(op.role, 'servers')) throw new PanelRefusal('readOnly', 403); }
  private same(typed: string, wanted: string | undefined): void {
    if (!wanted || typed.trim().toLowerCase() !== wanted.trim().toLowerCase()) throw new PanelRefusal('confirmMismatch');
  }
  private async ownerOf(computerId: string): Promise<string | undefined> {
    const c = await this.s.ctx.repo.computers.get(computerId);
    return c && (await this.owners([c])).get(c.id);
  }
  private audit(op: Operator, action: string, computerId: string | null, detail: Record<string, unknown>, ip: string): Promise<void> {
    return this.s.panel.audit(op.email, action, { targetKind: computerId ? 'computer' : 'operator', targetId: computerId ?? String(detail.from), detail, ip });
  }

  /** one computer; `confirm`: its person's email, or the team's name */
  async start(op: Operator, o: { computerId: string; to: string | null; confirm: string; ip: string }): Promise<{ id: string }> {
    this.allowed(op);
    const owner = await this.ownerOf(o.computerId);
    if (!owner) throw new MoveRefusal('noComputer', 'There is no such computer.');
    this.same(o.confirm, owner);
    const m = await this.s.moves.ask({ computerId: o.computerId, toHost: o.to, by: op.email });
    await this.audit(op, 'computer.move', o.computerId, { move: m.id, from: m.fromHost, to: m.toHost }, o.ip);
    return { id: m.id };
  }

  /** every computer of a server, one after another; it takes no new ones from now on. `confirm`: its name */
  async drain(op: Operator, o: { from: string; to: string | null; confirm: string; ip: string }): Promise<{ started: number; refused: { owner: string; code: string; message: string }[] }> {
    this.allowed(op);
    this.same(o.confirm, o.from);
    if (o.to === o.from) throw new MoveRefusal('sameServer', 'Pick another server.');
    await this.s.panel.setServerState(op, o.from, 'draining', { confirm: o.from, ip: o.ip });
    const r = await this.s.moves.drain({ fromHost: o.from, toHost: o.to, by: op.email });
    await this.audit(op, 'server.move_all', null, { from: o.from, to: o.to, batch: r.batch, moves: r.moves.length, refused: r.refused.length }, o.ip);
    return { started: r.moves.length, refused: await Promise.all(r.refused.map(async (x) => ({ owner: (await this.ownerOf(x.computerId)) ?? x.computerId, code: x.code, message: x.message }))) };
  }

  async act(op: Operator, id: string, o: { what: 'cancel' | 'back' | 'forget'; confirm?: string; force?: boolean; ip: string }): Promise<void> {
    this.allowed(op);
    const m = await this.s.ctx.repo.moves.get(id);
    if (!m) throw new MoveRefusal('noMove', 'There is no such move.');
    // stopping a move is harmless; going back loses what is new, and a deleted copy can't be gone back to
    if (o.what !== 'cancel') this.same(o.confirm ?? '', await this.ownerOf(m.computerId));
    if (o.what === 'cancel') await this.s.moves.cancel(id);
    else if (o.what === 'back') await this.s.moves.goBack(id, o.force === true);
    else await this.s.moves.dropCopy(id);
    await this.audit(op, { cancel: 'computer.move_cancel', back: 'computer.move_back', forget: 'computer.move_copy_delete' }[o.what], m.computerId, { move: id, from: m.fromHost, to: m.toHost, ...(o.force ? { force: true } : {}) }, o.ip);
  }
}
