import { FakeHosts } from '../src/adapters/compute/fake';
import { memoryRepo, type Repo } from '../src/db/repo';
import type { MoveRow } from '../src/db/tables';
import { MINUTE } from '../src/util';
import { harness, subscribe, type Harness } from './helpers';

/**
 * Two (or more) servers in memory with computers that behave as the real ones do: one that runs calls this server with the
 * token it was made with and works only when it is told `ok`. `twice` holds every moment two copies of one computer worked.
 */
export class World {
  h!: Harness;
  hosts!: FakeHosts;
  id = '';
  token = '';
  /** how many calls went out (to servers, computers and the database), and what to do as the next one starts or ends */
  n = 0;
  names: string[] = [];
  before: ((n: number, name: string) => void | Promise<void>) | null = null;
  after: ((n: number, name: string) => void) | null = null;
  /** the process is dead: nothing it still tries has any effect */
  dead = false;
  readonly working = new Set<string>();
  readonly twice: string[] = [];
  private repo!: Repo;

  static async make(o: { servers?: string[]; plan?: Record<string, unknown>; repo?: Repo } = {}): Promise<World> {
    const w = new World();
    w.repo = o.repo ?? memoryRepo();
    w.h = await harness({ PANEL_OPERATORS: 'boss@labib.bot,look@labib.bot=viewer' }, w.repo);
    w.hosts = new FakeHosts(w.h.compute, o.servers ?? ['one', 'two']);
    const { token } = await subscribe(w.h, 'you@example.com', o.plan);
    w.token = token;
    const c = (await w.repo.computers.find({}))[0]!;
    w.id = c.id;
    w.h.compute.boxes.get(c.providerId!)!.data = 'my agents and files';
    await w.beat();
    for (const x of [w.h.compute, w.hosts.mover, w.h.control]) w.watch(x as unknown as Record<string, unknown>);
    const calls = ['insert', 'get', 'one', 'find', 'count', 'update', 'delete', 'deleteWhere'];
    w.watch(w.repo.moves as never, 'moves.', calls); w.watch(w.repo.computers as never, 'computers.', calls); w.watch(w.repo.jobs as never, 'jobs.', calls);
    w.watch(w.repo as never, 'repo.', ['changeMove', 'changeComputer', 'claimJob']);
    return w;
  }

  /** every call of this object passes here first, and after */
  private watch(x: Record<string, unknown>, prefix = '', only?: string[]): void {
    const names = only ?? [...new Set([...Object.keys(x), ...Object.getOwnPropertyNames(Object.getPrototypeOf(x))])];
    for (const name of names) {
      const f = x[name];
      if (typeof f !== 'function' || ['constructor', 'now', 'view', 'box', 'enter', 'rec', 'checkUnique', 'hostOf', 'idOn', 'matches'].includes(name)) continue;
      const self = this;
      x[name] = async function (this: unknown, ...a: unknown[]) {
        if (self.quiet) return (f as (...b: unknown[]) => unknown).apply(x, a);
        if (self.dead) throw new Error('the process is dead');
        const n = (self.n += 1);
        self.names.push(prefix + name);
        await self.before?.(n, prefix + name);
        if (self.dead) throw new Error('the process is dead');
        const r = await (f as (...b: unknown[]) => unknown).apply(x, a);
        self.after?.(n, prefix + name);
        if (self.dead) throw new Error('the process is dead');
        return r;
      };
    }
  }
  /** the computer goes at once, whatever is under way: a team at its archive's end, or (`all`) an account's deletion, which leaves no row */
  gone = false;
  deleteNow = (all: boolean): Promise<void> => this.apart(async () => {
    this.gone = true;
    for (const x of await this.repo.subscriptions.find({})) await this.repo.subscriptions.update(x.id, { status: 'expired' });
    await this.repo.computers.update(this.id, { state: 'export-only', exportUntil: null });
    await this.h.services.computers.runDelete(this.id);
    if (all) await this.repo.computers.delete(this.id);
  });
  /** what the test itself looks at isn't the server's doing */
  private quiet = false;
  async apart<T>(f: () => Promise<T>): Promise<T> { const was = this.quiet; this.quiet = true; try { return await f(); } finally { this.quiet = was; } }

  row = () => this.apart(async () => (await this.repo.computers.get(this.id))!);
  move = (id?: string) => this.apart(async () => (id ? (await this.repo.moves.get(id))! : (await this.repo.moves.find({}, { orderBy: ['createdAt', 'desc'], limit: 1 }))[0]!));
  jobs = () => this.apart(() => this.repo.jobs.find({}));
  box = (id: string) => this.h.compute.boxes.get(id);

  /** every computer that runs calls the server, as it does at its start and every minute */
  async beat(): Promise<void> {
    if (this.dead) return; // nobody answers
    for (const [id, b] of this.h.compute.boxes) {
      if (b.status !== 'running') { this.working.delete(id); continue; }
      const r = await this.apart(() => this.h.call('POST', '/v1/computer/heartbeat', { token: b.spec.env.LABIB_CLOUD_BACKEND_TOKEN, body: { busy: false, nextWakeAt: null, clients: 0, takeover: false, liveSessions: 0, noticeSeq: 0, revision: 3, version: '1.0.0', state: 'ok' } }));
      if (r.status === 401 && this.gone) { this.working.delete(id); continue; }
      if (r.status !== 200) throw new Error(`heartbeat: ${r.status} ${JSON.stringify(r.json)}`);
      if (r.json.state === 'ok') this.working.add(id); else this.working.delete(id);
    }
    for (const id of [...this.working]) if (this.box(id)?.status !== 'running') this.working.delete(id);
    const ids = [...this.working].map((id) => id.split(':')[1]);
    if (new Set(ids).size !== ids.length) this.twice.push([...this.working].join(' and '));
  }
  /** time passes: the computers call, the worker works, until this is so (or it has been too long) */
  async until(ok: () => Promise<boolean> | boolean, what: string, max = 400): Promise<void> {
    for (let i = 0; i < max; i++) {
      await this.beat();
      if (await ok()) return;
      try { await this.h.worker.runDue(); } catch (e) { if (!this.dead) throw e; }
      if (this.dead) { this.dead = false; this.before = this.after = null; this.h.advance(11 * MINUTE); } // it starts again, and the dead one's job lock has run out
      this.h.advance(15_000);
    }
    const m = await this.move();
    throw new Error(`timed out: ${what} (step ${m?.step}, error ${JSON.stringify(m?.error)}, computer ${(await this.row())?.state}; ${this.h.logs.slice(-6).join(' | ')})`);
  }
  over = (id?: string) => async (): Promise<boolean> => (await this.move(id)).live === null;
  async start(toHost: string | null = 'two'): Promise<MoveRow> { return this.h.services.moves.ask({ computerId: this.id, toHost, by: 'boss@labib.bot' }); }

  /** the computer works on this server, whole, alone, and by its own address */
  async wellOn(host: string): Promise<string | null> {
    await this.until(async () => (await this.row()).state === 'running', `running on ${host}`);
    await this.beat();
    const c = await this.row();
    const b = this.box(c.providerId!);
    if (!c.providerId!.startsWith(`${host}:`)) return `it is on ${c.providerId}`;
    if (b?.status !== 'running') return `its machine is ${b?.status}`;
    if (b.data !== 'my agents and files') return `its files: ${b.data}`;
    if (c.moving) return 'still marked as moving';
    if (c.progress) return `still says ${c.progress}`;
    if (!c.publicUrl!.includes(`.${host}.fake.test`)) return `its address is ${c.publicUrl}`;
    if ([...this.working].join() !== c.providerId) return `working: ${[...this.working].join()}`;
    if (this.twice.length) return `worked twice: ${this.twice[0]}`;
    if (this.hosts.twice.length) return `ran twice: ${this.hosts.twice[0]}`;
    if (this.hosts.marks.has(c.providerId!)) return 'marked as moved where it lives';
    return null;
  }
}
