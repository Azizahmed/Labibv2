/**
 * Where the account's Labib works, as the person's computer follows and moves it (docs/HOME-DESIGN.md). The backend and
 * the rest of Labib are stand-ins here, with the backend's rules; apps/headless/test/home.e2e.test.ts has the real ones.
 * The rule every move is held to: never two places that may run at once.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { CloudApiError } from '@appubot/client';
import { BotSchema } from '@appubot/protocol';
import type { CloudAccountView, CloudHome, CloudHomeRequest, CloudHomeResponse, CloudRunner } from '@appubot/protocol';
import type { CoreCtx } from '../context';
import { Store } from '../store';
import { silentLogger } from '../util';
import { Home, HOME_GRACE_MS, HOME_TICK_MS, NoRoom, coreWorld, type CloudStanding, type HomeWorld } from './home';
import { localPeer, syncWith, type SyncPeer } from './peer';
import { SYNC_DIR, SyncOps } from './syncOps';

const dirs: string[] = [];
afterEach(() => { for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true }); });
const temp = () => { const d = mkdtempSync(join(tmpdir(), 'labib-home-')); dirs.push(d); mkdirSync(join(d, SYNC_DIR), { recursive: true }); return d; };

const lost = () => new CloudApiError('network', 'gone', 0);
const refused = (why: string) => new CloudApiError('conflict', why, 409);

/** the backend's word and its rules for `POST /v1/home` (labib/server services/runner.ts has its own tests) */
class Backend {
  home: CloudHome | undefined;
  works = true;
  /** the plan ended, and the cloud computer still finishes its last task */
  finishing = false;
  /** the account has one synced Labib */
  synced = true;
  down = false;
  clock = 1_000;
  asks: CloudHomeRequest[] = [];
  /** the next ask: lost on the way there, lost on the way back, or answered */
  answer: 'ok' | 'never-arrives' | 'answer-lost' | 'no-such-route' = 'ok';

  move(to: CloudHome['where'], copy?: string): void { this.home = { where: to, since: ++this.clock, ...(to === 'computer' ? { copy, name: `${copy} PC` } : {}) }; }

  async ask(req: CloudHomeRequest): Promise<CloudHomeResponse | null> {
    this.asks.push(req);
    if (this.down || this.answer === 'never-arrives') throw lost();
    if (this.answer === 'no-such-route') return null;
    const mine = this.home?.where === 'computer' && this.home.copy === req.copy;
    if (req.to === 'cloud' ? this.home?.where !== 'cloud' : !mine) {
      const another = this.home?.where === 'computer' && !mine && !req.instead;
      if (req.to === 'cloud' && !this.works) throw refused('the plan doesn’t work');
      if (req.to === 'computer' && this.home?.where === 'cloud' && (this.works || this.finishing)) throw refused('the cloud computer works');
      if (another) throw refused('another computer');
      this.move(req.to, req.copy);
    }
    if (this.answer === 'answer-lost') throw lost();
    const runner: CloudRunner = { shared: true, mine: req.to === 'computer', holder: req.to, epoch: 2, fromAt: 5, cloudWorked: false, home: this.home! };
    return { home: this.home!, runner };
  }
}

type Step = 'openCopy' | 'round' | 'hold' | 'latched' | 'check';

/** this computer, as `Home` sees it */
class Computer {
  dir = temp();
  now = 1_000_000;
  signedIn = true;
  account = 'acc';
  merged = true;
  busy = false;
  mark = 7;
  /** what `check` answers: the copies are equal (the mark as compared), or not */
  equal = true;
  cloud: CloudStanding | 'by-plan' = 'by-plan';
  /** rounds that still have something to swap */
  coming = 0;
  copyReady = true;
  fails: Partial<Record<Step, Error>> = {};
  held = false;
  log: string[] = [];
  moved: string[] = [];
  /** run as a step begins (something happens mid-move) */
  during: Partial<Record<Step | 'ask', () => void>> = {};
  home!: Home;

  constructor(readonly backend: Backend, readonly copy = 'mac') { this.restart(); }

  /** Labib started again: what is on disk is what it knows */
  restart(): void {
    this.home?.stop();
    this.held = false;
    this.home = new Home({ dir: this.dir, copy: this.copy, name: `${this.copy} PC`, world: this.world(), log: silentLogger, now: () => this.now });
    // as app.ts does with a latch kept over a restart
    if (this.home.latched) this.held = true;
  }

  /** whether anything here may start a turn, a routine or a channel */
  get runs(): boolean { return !this.home.quiet; }

  private world(): HomeWorld {
    const step = async (s: Step) => {
      this.log.push(s);
      this.during[s]?.();
      this.check();
      const e = this.fails[s];
      if (e) throw e;
    };
    return {
      account: () => (this.signedIn ? { signedIn: true, id: this.account } : { signedIn: false }),
      merged: () => this.merged,
      synced: () => this.backend.synced,
      cloud: async () => (this.cloud !== 'by-plan' ? this.cloud : this.backend.works ? 'works' : 'over'),
      where: async () => (this.backend.down ? undefined : this.backend.home ?? null),
      ask: async (req) => { this.log.push(`ask:${req.to}`); this.during.ask?.(); this.check(); return this.backend.ask(req); },
      openCopy: async () => { await step('openCopy'); return this.copyReady; },
      round: async () => { await step('round'); this.merged = true; if (this.coming) { this.coming--; return { quiet: false }; } return { quiet: true }; },
      check: async () => { await step('check'); return this.equal ? this.mark : null; },
      mark: () => this.mark,
      busy: () => this.busy,
      hold: async (at) => { await step('hold'); this.held = true; return at ?? this.now; },
      release: () => { this.log.push('release'); this.held = false; },
      latched: () => step('latched'),
      arrived: (to) => { this.log.push(`arrived:${to}`); this.held = false; },
      moved: (to, at) => { this.moved.push(`${to}@${at}`); },
      work: () => ({ nextDueAt: null, working: false }),
    };
  }

  /** never two places that may run at once: with the home in the cloud and the cloud working, this computer doesn't */
  check(): void {
    if (this.merged && this.backend.home?.where === 'cloud' && this.backend.works && this.knows) expect(this.runs, 'the cloud and this computer both run').toBe(false);
    // and what is on its way to the cloud is latched before it is asked
    if (this.log.at(-1) === 'ask:cloud') expect(this.runs).toBe(false);
  }
  /** an ask on its way, or its answer heard: before another computer's move is heard, this one can't know of it */
  private get knows(): boolean { return this.log.some((l) => l.startsWith('ask:') || l.startsWith('arrived:')); }

  /** one look, after whatever wait a failure asked for */
  async tick(after = 0): Promise<void> {
    this.now += after;
    await this.home.tick();
    this.check();
  }

  get status() { return this.home.status(); }
}

const setup = (o: { home?: CloudHome['where']; copy?: string; works?: boolean } = {}) => {
  const backend = new Backend();
  backend.works = o.works ?? true;
  if (o.home) backend.move(o.home, o.copy ?? 'mac');
  return { backend, mac: new Computer(backend) };
};
const HOUR = 3_600_000;

describe('the move up', () => {
  it('copies, waits for nobody to work, latches, compares, and asks', async () => {
    const { backend, mac } = setup();
    mac.coming = 2;
    await mac.tick();
    expect(mac.log).toEqual(['round', 'round', 'round', 'hold', 'latched', 'check', 'ask:cloud', 'arrived:cloud']);
    expect(backend.asks[0]).toMatchObject({ to: 'cloud', copy: 'mac', coveredTo: 1_000_000 });
    expect(backend.asks[0]!.instead).toBeUndefined();
    expect(mac.home.away).toBe(true);
    expect(mac.status).toEqual({ home: { where: 'cloud', here: false } });
    expect(mac.moved).toEqual([`cloud@${backend.home!.since}`]);
    await mac.tick(HOUR);
    expect(backend.asks).toHaveLength(1);
  });

  it('goes on working while there is more to copy, and while somebody works', async () => {
    const { backend, mac } = setup();
    mac.coming = 100;
    await mac.tick();
    expect(mac.status.move).toEqual({ to: 'cloud', step: 'copying' });
    expect(mac.runs).toBe(true);
    mac.coming = 0;
    mac.busy = true;
    await mac.tick();
    expect(mac.status.move).toEqual({ to: 'cloud', step: 'waiting' });
    expect(mac.log).not.toContain('hold');
    expect(backend.asks).toHaveLength(0);
  });

  it('waits days for an agent, the backend out of reach for part of them, and moves by itself at the next look', async () => {
    const { backend, mac } = setup();
    vi.useFakeTimers();
    try {
      mac.busy = true;
      mac.home.start();
      await vi.advanceTimersByTimeAsync(24 * HOUR);
      expect(mac.status.move).toEqual({ to: 'cloud', step: 'waiting' });
      // it can't be told how the cloud stands, and the agent ends meanwhile
      mac.cloud = 'unknown';
      await vi.advanceTimersByTimeAsync(24 * HOUR);
      mac.busy = false;
      await vi.advanceTimersByTimeAsync(24 * HOUR);
      expect(backend.asks).toHaveLength(0);
      expect(mac.runs).toBe(true);
      mac.cloud = 'by-plan';
      // (its waits after a failure are by `mac.now`, which has stood still: there is none to sit out)
      await vi.advanceTimersByTimeAsync(HOME_TICK_MS);
      expect(backend.home?.where).toBe('cloud');
      expect(mac.status).toEqual({ home: { where: 'cloud', here: false } });
    } finally {
      mac.home.stop();
      vi.useRealTimers();
    }
  });

  it('waits calmly while somebody works before the first merge', async () => {
    const { mac } = setup();
    mac.merged = false;
    mac.busy = true;
    await mac.tick();
    expect(mac.status.move).toEqual({ to: 'cloud', step: 'waiting' });
    expect(mac.log).toEqual([]);
  });

  for (const at of ['round', 'hold', 'latched', 'check'] as const) {
    it(`cut at ${at}: unlatched, nothing moved, and done later`, async () => {
      const { backend, mac } = setup();
      mac.fails[at] = new Error('the network went');
      await mac.tick();
      expect(mac.status.move).toEqual({ to: 'cloud', step: 'failed', error: 'the network went' });
      expect(mac.runs).toBe(true);
      expect(mac.held).toBe(false);
      expect(backend.home).toBeUndefined();
      delete mac.fails[at];
      await mac.tick(); // not at once
      expect(backend.asks).toHaveLength(0);
      await mac.tick(2 * 60_000);
      expect(backend.home?.where).toBe('cloud');
      expect(mac.runs).toBe(false);
    });

    it(`stopped at ${at} and started again: nothing was latched on disk, and it is done then`, async () => {
      const { backend, mac } = setup();
      mac.during[at] = () => mac.home.stop();
      await mac.tick();
      mac.during = {};
      if (at !== 'round') expect(backend.asks.length).toBeLessThanOrEqual(1);
      mac.restart();
      expect(mac.home.latched).toBeNull();
      await mac.tick();
      expect(backend.home?.where).toBe('cloud');
      expect(mac.runs).toBe(false);
    });
  }

  it('something came in as it latched: unlatched', async () => {
    const { backend, mac } = setup();
    mac.during.latched = () => { mac.busy = true; };
    await mac.tick();
    expect(mac.status.move).toEqual({ to: 'cloud', step: 'waiting' });
    expect(mac.runs).toBe(true);
    expect(backend.asks).toHaveLength(0);
  });

  it('a change here between the digests and the move: not asked', async () => {
    const { backend, mac } = setup();
    let looked = 0;
    const world = (mac.home as unknown as { o: { world: HomeWorld } }).o.world;
    world.mark = () => (looked++, mac.mark + 1);
    await mac.tick();
    expect(looked).toBe(1);
    expect(backend.asks).toHaveLength(0);
    expect(mac.runs).toBe(true);
    world.mark = () => mac.mark;
    await mac.tick();
    expect(backend.home?.where).toBe('cloud');
  });

  it('the cloud holds something else: not asked', async () => {
    const { backend, mac } = setup();
    mac.equal = false;
    await mac.tick();
    expect(mac.status.move).toMatchObject({ step: 'failed' });
    expect(mac.runs).toBe(true);
    expect(backend.asks).toHaveLength(0);
  });

  it('too little space there: says how much, and nothing moves', async () => {
    const { backend, mac } = setup();
    mac.fails.round = new NoRoom(5_000_000);
    await mac.tick();
    expect(mac.status.move).toEqual({ to: 'cloud', step: 'room', needs: 5_000_000 });
    expect(mac.runs).toBe(true);
    expect(backend.home).toBeUndefined();
    delete mac.fails.round;
    mac.home.again();
    await mac.tick();
    expect(backend.home?.where).toBe('cloud');
  });

  it('refused: unlatched, and another computer that took it first is heard', async () => {
    const { backend, mac } = setup();
    mac.during.ask = () => { backend.move('computer', 'other'); };
    await mac.tick();
    expect(mac.home.latched).toBeNull();
    expect(mac.held).toBe(false);
    expect(mac.home.away).toBe(true);
    expect(mac.status.home).toEqual({ where: 'computer', here: false, name: 'other PC' });
    expect(mac.moved).toEqual([]); // no move of this computer's
    mac.during = {};
    await mac.tick();
    expect(mac.status.move).toEqual({ to: 'cloud', step: 'ask' });
  });

  it('does nothing with a backend that has no homes', async () => {
    const { backend, mac } = setup();
    backend.answer = 'no-such-route';
    await mac.tick();
    expect(mac.runs).toBe(true);
    expect(mac.status).toEqual({});
    await mac.tick(HOUR);
    expect(backend.asks).toHaveLength(1);
  });
});

describe('an ask that got no answer', () => {
  it('arrived: stays latched until the backend says so, over a restart too', async () => {
    const { backend, mac } = setup();
    backend.answer = 'answer-lost';
    await mac.tick();
    expect(mac.home.latched).toEqual({ covered: 1_000_000 });
    expect(mac.runs).toBe(false);
    expect(mac.log).not.toContain('release');

    mac.restart();
    expect(mac.runs).toBe(false);
    expect(mac.home.latched).toEqual({ covered: 1_000_000 });
    await mac.tick(); // not yet: it could still be on its way
    expect(mac.status.move).toEqual({ to: 'cloud', step: 'waiting' });
    backend.down = true;
    await mac.tick(HOME_GRACE_MS);
    expect(mac.runs).toBe(false);
    backend.down = false;
    await mac.tick();
    expect(mac.home.latched).toBeNull();
    expect(mac.status).toEqual({ home: { where: 'cloud', here: false } });
    expect(mac.log).toContain('arrived:cloud');
    expect(mac.moved).toEqual([`cloud@${backend.home!.since}`]);
    expect(backend.asks).toHaveLength(1);
  });

  it('arrived, and heard with the account first', async () => {
    const { backend, mac } = setup();
    backend.answer = 'answer-lost';
    await mac.tick();
    mac.home.heard(backend.home, 'acc');
    expect(mac.home.latched).toBeNull();
    expect(mac.runs).toBe(false);
    expect(mac.moved).toHaveLength(1);
    // the hold made for the ask is let go (or nothing would run here after it comes back)
    expect(mac.log.filter((l) => l === 'arrived:cloud')).toHaveLength(1);
  });

  it('never arrived: unlatched once the backend is asked, and tried again', async () => {
    const { backend, mac } = setup();
    backend.answer = 'never-arrives';
    await mac.tick();
    expect(mac.runs).toBe(false);
    mac.restart();
    await mac.tick(HOME_GRACE_MS);
    expect(mac.home.latched).toBeNull();
    expect(mac.runs).toBe(true);
    expect(mac.log).toContain('release');
    backend.answer = 'ok';
    await mac.tick();
    expect(backend.home?.where).toBe('cloud');
  });

  it('keeps the latch for a server’s failure, drops it for its refusal', async () => {
    const { backend, mac } = setup();
    backend.ask = async () => { throw new CloudApiError('internal', 'oops', 500); };
    await mac.tick();
    expect(mac.home.latched).not.toBeNull();
  });
});

describe('the move back', () => {
  const ended = () => { const s = setup({ home: 'cloud', works: false }); s.mac.home.heard(s.backend.home, 'acc'); return s; };

  it('opens the cloud computer, copies, compares, and asks', async () => {
    const { backend, mac } = ended();
    expect(mac.home.away).toBe(true);
    await mac.tick();
    expect(mac.log).toEqual(['openCopy', 'round', 'check', 'ask:computer', 'arrived:computer']);
    expect(mac.runs).toBe(true);
    expect(mac.status).toEqual({ home: { where: 'computer', here: true } });
    expect(mac.moved).toEqual([`computer@${backend.home!.since}`]);
  });

  it('waits for the cloud computer to be ready to copy from', async () => {
    const { mac } = ended();
    mac.copyReady = false;
    await mac.tick();
    expect(mac.status.move).toEqual({ to: 'computer', step: 'waiting' });
    expect(mac.log).toEqual(['openCopy']);
  });

  it('waits calmly while the cloud computer finishes its last task, and copies again once it has stopped', async () => {
    const { backend, mac } = ended();
    backend.finishing = true;
    await mac.tick();
    expect(mac.status.move).toEqual({ to: 'computer', step: 'waiting' });
    expect(mac.runs).toBe(false);
    await mac.tick(); // not at once
    expect(backend.asks).toHaveLength(1);
    backend.finishing = false;
    mac.log = [];
    await mac.tick(HOME_GRACE_MS);
    expect(mac.log).toEqual(['openCopy', 'round', 'check', 'ask:computer', 'arrived:computer']);
  });

  for (const at of ['openCopy', 'round', 'check'] as const) {
    it(`cut at ${at}: nobody moves, and it is done later`, async () => {
      const { backend, mac } = ended();
      mac.fails[at] = new Error('cut');
      await mac.tick();
      expect(mac.status.move).toMatchObject({ to: 'computer', step: 'failed' });
      expect(mac.runs).toBe(false);
      expect(backend.home?.where).toBe('cloud');
      delete mac.fails[at];
      mac.restart();
      expect(mac.runs).toBe(false);
      await mac.tick();
      expect(mac.runs).toBe(true);
    });
  }

  it('an answer lost: away until the backend says it is here', async () => {
    const { backend, mac } = ended();
    backend.answer = 'answer-lost';
    await mac.tick();
    expect(mac.runs).toBe(false);
    mac.restart();
    await mac.tick(HOME_GRACE_MS);
    expect(mac.runs).toBe(true);
    expect(mac.log).toContain('arrived:computer');
  });

  it('with no cloud computer any more, the last copy is the home', async () => {
    const { backend, mac } = ended();
    mac.cloud = 'none';
    await mac.tick();
    expect(mac.log).toEqual(['ask:computer', 'arrived:computer']);
    expect(backend.home).toMatchObject({ where: 'computer', copy: 'mac' });
  });

  it('a computer that never held a copy asks before it becomes the home with nothing', async () => {
    const { backend, mac } = ended();
    mac.merged = false;
    mac.cloud = 'none';
    await mac.tick();
    expect(mac.status.move).toEqual({ to: 'computer', step: 'ask' });
    expect(backend.asks).toHaveLength(0);
  });

  it('cannot be told how the cloud stands: nothing happens', async () => {
    const { backend, mac } = ended();
    mac.cloud = 'unknown';
    await mac.tick();
    expect(backend.asks).toHaveLength(0);
    expect(mac.runs).toBe(false);
  });
});

describe('no home yet, and the plan is over (a subscriber who never opened Labib on a computer)', () => {
  const over = (o: { merged?: boolean } = {}) => { const s = setup({ works: false }); s.mac.merged = o.merged ?? false; return s; };

  for (const merged of [false, true]) {
    it(`takes everything from the kept cloud computer and is the home${merged ? ' (merged before)' : ''}`, async () => {
      const { backend, mac } = over({ merged });
      expect(mac.runs).toBe(true); // it goes on working meanwhile
      await mac.tick();
      expect(mac.log).toEqual(['openCopy', 'round', 'check', 'ask:computer', 'arrived:computer']);
      expect(backend.home).toMatchObject({ where: 'computer', copy: 'mac' });
      expect(mac.status).toEqual({ home: { where: 'computer', here: true } });
      expect(mac.runs).toBe(true);
    });
  }

  it('does not ask before holding everything', async () => {
    const { backend, mac } = over();
    mac.equal = false;
    await mac.tick();
    expect(mac.status.move).toMatchObject({ to: 'computer', step: 'failed' });
    expect(backend.asks).toHaveLength(0);
    mac.equal = true;
    await mac.tick(HOUR);
    expect(backend.home?.where).toBe('computer');
  });

  it('waits while somebody works here, without waking the cloud computer or failing', async () => {
    const { backend, mac } = over();
    mac.busy = true;
    await mac.tick();
    expect(mac.status.move).toEqual({ to: 'computer', step: 'waiting' });
    expect(mac.log).toEqual([]);
    expect(mac.runs).toBe(true);
    mac.busy = false;
    await mac.tick();
    expect(backend.home?.where).toBe('computer');
  });

  it('waits when somebody began while it was copying', async () => {
    const { backend, mac } = over({ merged: true });
    mac.during.round = () => { mac.busy = true; };
    await mac.tick();
    expect(mac.status.move).toEqual({ to: 'computer', step: 'waiting' });
    expect(mac.log).toEqual(['openCopy', 'round']);
    expect(backend.asks).toHaveLength(0);
  });

  it('does nothing for an account without synced copies', async () => {
    const { backend, mac } = over();
    backend.synced = false;
    for (let i = 0; i < 3; i++) await mac.tick(HOUR);
    expect(mac.log).toEqual([]);
    expect(mac.status).toEqual({});
    expect(mac.runs).toBe(true);
    backend.works = true; // nor with a plan that works
    await mac.tick();
    expect(mac.log).toEqual([]);
    expect(mac.status).toEqual({});
  });

  it('does nothing, and asks nothing, with no cloud computer any more', async () => {
    for (const merged of [false, true]) {
      const { mac } = over({ merged });
      mac.cloud = 'none';
      await mac.tick();
      expect(mac.log).toEqual([]);
      expect(mac.status).toEqual({});
    }
  });
});

describe('another computer’s home', () => {
  it('stays away and asks; the person’s yes takes it', async () => {
    const { backend, mac } = setup({ home: 'computer', copy: 'other', works: false });
    mac.home.heard(backend.home, 'acc');
    await mac.tick();
    expect(mac.status).toEqual({ home: { where: 'computer', here: false, name: 'other PC' }, move: { to: 'computer', step: 'ask' } });
    expect(mac.runs).toBe(false);
    expect(mac.home.refusal()).toMatchObject({ code: 'home_elsewhere', message: 'Your Labib works on other PC now.' });
    await mac.tick(HOUR);
    expect(backend.asks).toHaveLength(0);
    mac.home.again(true);
    await mac.tick();
    expect(backend.asks[0]).toMatchObject({ to: 'computer', instead: true });
    expect(mac.runs).toBe(true);
  });
});

describe('what is heard', () => {
  it('is kept: a Labib opened with no network stays away', () => {
    const { backend, mac } = setup({ home: 'cloud' });
    mac.home.heard(backend.home, 'acc');
    backend.down = true;
    mac.restart();
    expect(mac.home.away).toBe(true);
    expect(mac.home.known).toBe(true);
  });

  it('nothing and older words change nothing', () => {
    const { mac } = setup();
    mac.home.heard({ where: 'cloud', since: 50 }, 'acc');
    mac.home.heard(undefined, 'acc');
    mac.home.heard(null, 'acc');
    mac.home.heard({ where: 'computer', copy: 'mac', since: 40 }, 'acc');
    expect(mac.home.away).toBe(true);
  });

  it('holds signed out: signing in again is never refused', () => {
    const { mac } = setup();
    mac.home.heard({ where: 'cloud', since: 50 }, 'acc');
    mac.signedIn = false;
    mac.home.accountChanged();
    expect(mac.home.away).toBe(true);
    expect(mac.status.home).toEqual({ where: 'cloud', here: false });
  });

  it('another account starts nothing by itself until these are its own agents, and isn’t locked out', async () => {
    const { backend, mac } = setup();
    mac.home.heard({ where: 'cloud', since: 50 }, 'acc');
    mac.account = 'bee';
    mac.merged = false; // (the first merge's note is the first account's)
    mac.home.accountChanged();
    expect(mac.home.away).toBe(false); // what the person does by hand works
    expect(mac.home.quiet).toBe(true); // nothing by itself: acc's cloud computer runs these routines
    expect(mac.status).toEqual({});
    await mac.tick();
    expect(backend.asks).toHaveLength(0);
    mac.merged = true; // these are bee's now
    await mac.tick();
    expect(mac.home.quiet).toBe(backend.home?.where === 'cloud');
  });

  it('says a move only where it left or arrived', () => {
    const { mac } = setup();
    mac.home.heard({ where: 'cloud', since: 10 }, 'acc'); // the first word
    mac.home.heard({ where: 'computer', copy: 'other', since: 20 }, 'acc'); // on another computer: only staying away
    mac.home.heard({ where: 'cloud', since: 30 }, 'acc');
    expect(mac.moved).toEqual([]);
    mac.home.heard({ where: 'computer', copy: 'mac', since: 40 }, 'acc');
    mac.home.heard({ where: 'computer', copy: 'mac', since: 40 }, 'acc');
    mac.home.heard({ where: 'cloud', since: 50 }, 'acc');
    expect(mac.moved).toEqual(['computer@40', 'cloud@50']);
  });
});

describe('a computer that never merged', () => {
  it('runs its own, and shows no move, until its first merge', async () => {
    const { backend, mac } = setup({ home: 'cloud' });
    mac.merged = false;
    mac.home.heard(backend.home, 'acc');
    expect(mac.runs).toBe(true);
    expect(mac.status).toEqual({});
    await mac.tick();
    // the home being the cloud already is not this computer's data being there: nothing is asked, or taken as done
    expect(backend.asks).toHaveLength(0);
    expect(mac.moved).toEqual([]);
    mac.merged = true;
    mac.home.look();
    expect(mac.runs).toBe(false);
    expect(mac.status).toEqual({ home: { where: 'cloud', here: false } });
  });
});

/* ------------------------------------------------------------------------------------------------ in a core */

function syncCopy(start: number) {
  const dir = temp();
  const filesDir = join(dir, 'files');
  mkdirSync(filesDir, { recursive: true });
  const store = new Store(dir, silentLogger);
  let t = start;
  const sync = new SyncOps(dir, silentLogger, { now: () => t++, botsRoot: join(dir, 'bots'), filesDir });
  sync.attach(store);
  const addFile = (id: string, text: string) => {
    mkdirSync(join(filesDir, id), { recursive: true });
    const storedPath = join(filesDir, id, `${id}.txt`);
    writeFileSync(storedPath, text);
    store.files.update((l) => [...l, { id, name: `${id}.txt`, mimeType: 'text/plain', size: text.length, storedPath, url: '', createdAt: 1 }]);
    store.flush();
  };
  /** an agent with a file in its folder: what a copy has to bring over */
  const addAgent = (id: string, text: string) => {
    const workspace = join(dir, 'bots', id);
    mkdirSync(workspace, { recursive: true });
    const b = BotSchema.parse({ id, slug: id, name: id, providerId: 'claude-code', workspace, createdAt: 1, updatedAt: 1 });
    store.bots.update((l) => [...l, b]);
    writeFileSync(join(workspace, 'plan.md'), text);
    store.flush();
    sync.scanAgent(b);
  };
  return { store, sync, addFile, addAgent };
}

/** `coreWorld` over two real sync copies; `peer` changes what the other one is seen as */
function core(o: { view?: Partial<CloudAccountView>; free?: number; peer?: (p: SyncPeer) => SyncPeer } = {}) {
  const mac = syncCopy(1_800_000_000_000);
  const cloud = syncCopy(1_800_000_060_000);
  const view = { signedIn: true, paired: true, readAt: Date.now(), ...o.view } as CloudAccountView;
  const ctx = {
    log: silentLogger, startedAt: 0, deps: {}, store: mac.store,
    s: {
      cloudAccount: { current: () => view, status: async () => view },
      cloudSync: {
        own: async (w: { wrap?: (p: SyncPeer) => SyncPeer; then?: (p: SyncPeer) => Promise<void> }) => {
          const link = o.peer ? o.peer(localPeer(cloud.sync)) : localPeer(cloud.sync);
          const peer = w.wrap ? w.wrap(link) : link;
          const r = await syncWith(mac.sync, peer);
          await w.then?.(peer);
          return r;
        },
      },
    },
  } as unknown as CoreCtx;
  return { mac, cloud, world: coreWorld(ctx, mac.sync, { free: async () => o.free ?? 1e12 }) };
}

describe('a disk that fills as a file is written', () => {
  it('is said as no room, with how much there is to bring', async () => {
    const full = core({ peer: (p) => ({ ...p, blob: async () => { throw Object.assign(new Error('ENOSPC: no space left on device, write'), { code: 'ENOSPC' }); } }) });
    full.cloud.addAgent('writer', 'twelve bytes');
    await expect(full.world.round()).rejects.toMatchObject({ constructor: NoRoom, needs: 12 });
  });
});

describe('the kept cloud computer, opened for the copy', () => {
  const kept = (answers: string[]) => {
    const { world, view } = core();
    const asked: string[] = [];
    const set = (state: string) => { view.computer = { state: 'export-only', noticeSeq: 0, copy: { state }, ...(state === 'closed' && asked.length ? { message: 'It couldn’t be opened.' } : {}) } as never; };
    set('closed');
    account.status = async () => { asked.push('look'); set(answers.shift()!); return view; };
    account.exportStart = async () => { asked.push('open'); set('starting'); };
    return { world, asked };
  };
  const account: { status?: () => Promise<unknown>; exportStart?: () => Promise<unknown> } = {};
  const core = () => {
    const view = { signedIn: true, paired: true, readAt: Date.now() } as CloudAccountView;
    const ctx = { log: silentLogger, startedAt: 0, deps: {}, s: { cloudAccount: { current: () => view, status: () => account.status!(), exportStart: () => account.exportStart!() } } } as unknown as CoreCtx;
    return { view, world: coreWorld(ctx, syncCopy(1_800_000_000_000).sync) };
  };

  it('is asked for once and waited for', async () => {
    const { world, asked } = kept(['starting', 'ready']);
    expect(await world.openCopy()).toBe(false);
    expect(await world.openCopy()).toBe(false);
    expect(await world.openCopy()).toBe(true);
    expect(asked).toEqual(['open', 'look', 'look']);
  });

  it('that can’t be opened fails the move, and is asked for again at the next try', async () => {
    const { world, asked } = kept(['closed', 'ready']);
    expect(await world.openCopy()).toBe(false);
    await expect(world.openCopy()).rejects.toThrow('It couldn’t be opened.');
    expect(await world.openCopy()).toBe(false);
    expect(await world.openCopy()).toBe(true);
    expect(asked).toEqual(['open', 'look', 'open', 'look']);
  });
});

describe('in a running core', () => {
  it('compares the two after a round, and tells a change on either side', async () => {
    const same = core();
    same.mac.addFile('file_a', 'one');
    expect((await same.world.round()).quiet).toBe(false);
    expect((await same.world.round()).quiet).toBe(true);
    const mark = await same.world.check();
    expect(mark).toBe(same.world.mark());
    same.mac.addFile('file_b', 'two');
    expect(same.world.mark()).not.toBe(mark);

    // the other side changed between the round and its digest
    let late = () => {};
    const other = core({ peer: (p) => ({ ...p, digest: async () => { late(); return p.digest(); } }) });
    other.mac.addFile('file_a', 'one');
    late = () => other.cloud.addFile('file_late', 'late');
    expect(await other.world.check()).toBeNull();
  });

  it('sees a file changed by hand in an agent’s folder', async () => {
    const { mac, world } = core();
    mac.addAgent('writer', 'one');
    await world.round();
    const mark = await world.check();
    expect(mark).not.toBeNull();
    writeFileSync(join(mac.sync.dataDir, 'bots', 'writer', 'plan.md'), 'one, and a second line');
    expect(world.mark()).not.toBe(mark);
  });

  it('says there is no room before a file comes, with the bytes it has to bring', async () => {
    const small = core({ free: 1_000 });
    small.cloud.addAgent('writer', 'x'.repeat(5_000));
    await expect(small.world.round()).rejects.toMatchObject({ needs: 5_000 });
    expect(small.mac.sync.wanted()).toHaveLength(1); // nothing of it was written
  });

  const acc = (status: string) => ({ id: 'acc', status });
  const computer = (state: string) => ({ state, noticeSeq: 0, computer: { id: 'c' } });
  const sub = (status: string) => ({ status, cancelAtPeriodEnd: false });
  for (const [name, status, state, standing] of [
    ['a plan that works', 'active', 'running', 'works'],
    ['one ending at the period’s end', 'cancelling', 'asleep', 'works'],
    ['an ended plan whose computer still finishes its task', 'ended', 'running', 'over'],
    ['an ended plan, the computer kept', 'ended', 'export-only', 'over'],
    ['on hold', 'on_hold', 'on-hold', 'over'],
    ['an ended plan, the computer deleted', 'ended', 'deleted', 'none'],
    ['a plan that works, the new computer not there yet', 'active', 'deleted', 'unknown'],
  ] as const) {
    it(`reads ${name} as ${standing}`, async () => {
      const { world } = core({ view: { account: { ...acc(status), subscription: sub(status === 'ended' ? 'expired' : 'active') }, computer: computer(state) } as unknown as CloudAccountView });
      expect(await world.cloud()).toBe(standing);
    });
  }

  it('can’t tell from a read that failed', async () => {
    const { world } = core({ view: { error: 'offline' } });
    expect(await world.cloud()).toBe('unknown');
  });
});
