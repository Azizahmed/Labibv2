/**
 * The people of a company's computer, kept apart by Linux itself. Every agent of a computer used to run as one user
 * (`labib`), so a colleague's agent, told to search the disk, could open another person's work, their agent's memory and
 * their sign-ins (found by the company test of 2027-01-02). Here each login scope (`LoginsService`: `member:<id>`) gets a
 * user of its own from the image's pool (`labib-p000` to `labib-p199`, uid and gid 4000 to 4199: setup.sh):
 *
 * - **Its programs.** `env(scope)` is a secret the core puts in the environment of what it starts for a person; `asUser`
 *   (agentUser.ts) takes it out and starts the program as that person, with a umask that leaves everyone else out and a
 *   temp folder of their own. A program in a person's home without the secret is refused, never run as someone else. An
 *   agent never sees a secret, so it can't name another person in a terminal it asks for.
 * - **Its places.** The person's home and their agents' folders are theirs alone (`keep`): owner and group are the
 *   person's, setgid, nothing for others. The core writes there through its capabilities, and what it makes takes the
 *   folder's group, so the person's agents can change it.
 * - **The core's own hands.** The core may open everything, so a path an agent gives it is read with the person's rights
 *   (`may`), and a link in a person's folder that leads to what they couldn't open is refused (`guardLinks`).
 *
 * A personal computer has no scopes: nobody is added, and nothing here runs.
 */
import { randomBytes } from 'node:crypto';
import cp from 'node:child_process';
import fs from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
import { basename, dirname, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

export const RUN_AS_ENV = 'LABIB_RUN_AS';
export const PEOPLE_FIRST = 4000;
export const PEOPLE_MAX = 200;
/** a person's own places: the owner and the group, setgid so what the core makes there is the group's, nobody else */
const PLACE_MODE = 0o2770;

export interface Person { name: string; uid: number; gid: number; /** their temp folder */ tmp: string }
export interface PeopleOptions {
  /** who has which user, in the core's own folder; a person keeps theirs for good */
  file: string;
  /** the people's homes: `<membersDir>/<slug>/home` (LoginsService.homeOf) */
  membersDir: string;
  botsRoot: string;
  /** the core's data, which no person may open */
  coreDirs: string[];
  /** the agents' shared user, for what belongs to nobody */
  shared: { uid: number; gid: number };
  tmpRoot?: string;
  first?: number;
  warn?: (m: string) => void;
}

const isPerson = (uid: number, first = PEOPLE_FIRST): boolean => uid >= first && uid < first + PEOPLE_MAX;
const inside = (p: string, root: string): boolean => p === root || p.startsWith(root.endsWith(sep) ? root : root + sep);
export const personName = (n: number): string => `labib-p${String(n).padStart(3, '0')}`;

/** whether a user may do `bit` (4 read, 2 write, 1 open a folder) to what `st` describes, as the kernel decides it */
export function allowed(st: Pick<fs.Stats, 'uid' | 'gid' | 'mode'>, who: { uid: number; gid: number }, bit: 4 | 2 | 1): boolean {
  const shift = st.uid === who.uid ? 6 : st.gid === who.gid ? 3 : 0;
  return ((st.mode >> shift) & bit) === bit;
}

export class People {
  private slots: Record<string, number>;
  private keys = new Map<string, string>();
  private byScope = new Map<string, string>();
  /** the roots as they really are: none of them moves while the core runs */
  private hidden = false;
  private roots?: { bots: string; members: string; tmp: string; core: string[] };
  private readonly first: number;
  private readonly tmpRoot: string;

  constructor(private readonly o: PeopleOptions) {
    this.first = o.first ?? PEOPLE_FIRST;
    this.tmpRoot = o.tmpRoot ?? '/tmp';
    // a file that can't be read stops the computer here: handing users out again would give one person another's files
    this.slots = fs.existsSync(o.file) ? this.read() : {};
  }

  private read(): Record<string, number> {
    const raw = JSON.parse(fs.readFileSync(this.o.file, 'utf8')) as { people?: Record<string, unknown> };
    const out: Record<string, number> = {};
    for (const [k, v] of Object.entries(raw.people ?? {})) if (Number.isInteger(v) && (v as number) >= 0 && (v as number) < PEOPLE_MAX) out[k] = v as number;
    return out;
  }

  /** anyone here yet: while nobody is, nothing is checked */
  any(): boolean { return Object.keys(this.slots).length > 0; }

  /** the person of a scope, made on first need and theirs for good */
  of(scope: string): Person {
    if (!scope) throw new Error('labib: nobody to keep apart without a login scope');
    let n = this.slots[scope];
    if (n === undefined) {
      const taken = new Set(Object.values(this.slots));
      // a computer brought back without its list: the person whose home it is stays who they were
      const was = this.ownerNow(join(this.o.membersDir, slugOf(scope), 'home'));
      if (was !== undefined && !taken.has(was)) n = was;
      else {
        for (const [root, tail] of [[this.o.membersDir, 'home'], [this.o.botsRoot, '']] as const) {
          for (const name of listed(root)) { const u = this.ownerNow(join(root, name, tail)); if (u !== undefined) taken.add(u); }
        }
        n = 0;
        while (taken.has(n)) n++;
      }
      if (n >= PEOPLE_MAX) throw new Error('labib: this computer has had as many people as it can keep apart');
      const next = { ...this.slots, [scope]: n };
      const part = `${this.o.file}.${process.pid}.tmp`;
      fs.writeFileSync(part, JSON.stringify({ people: next }), { mode: 0o600 });
      fs.renameSync(part, this.o.file);
      this.slots = next;
    }
    return { name: personName(n), uid: this.first + n, gid: this.first + n, tmp: join(this.tmpRoot, personName(n)) };
  }

  /** which of the pool owns a place now */
  private ownerNow(at: string): number | undefined {
    try { const { uid } = raw.lstatSync(at); return isPerson(uid, this.first) ? uid - this.first : undefined; } catch { return undefined; }
  }

  /** what the core adds to the environment of a program it starts for `scope` (agentUser.ts takes it out) */
  env(scope: string): Record<string, string> {
    if (!scope) return {};
    let key = this.byScope.get(scope);
    if (!key) {
      this.of(scope);
      key = randomBytes(24).toString('base64url');
      this.byScope.set(scope, key);
      this.keys.set(key, scope);
    }
    return { [RUN_AS_ENV]: key };
  }

  /** the person a secret stands for, their temp folder there; undefined: no such secret */
  byKey(key: string): Person | undefined {
    const scope = this.keys.get(key);
    if (scope === undefined) return undefined;
    const who = this.of(scope);
    this.tempOf(who);
    return who;
  }

  private tempOf(who: Person): void {
    try {
      const st = fs.lstatSync(who.tmp);
      if (st.isDirectory() && st.uid === who.uid && (st.mode & 0o777) === 0o700) return;
      // someone else put it there first: it is never used
      fs.rmSync(who.tmp, { recursive: true, force: true });
    } catch { /* not there yet */ }
    fs.mkdirSync(who.tmp, { mode: 0o700 });
    fs.lchownSync(who.tmp, who.uid, who.gid);
  }

  /**
   * Hands over something the core made for the agents: to the person whose place it is in, with the folders the core made
   * on the way there, else to the shared user.
   */
  own(path: string): void {
    const p = lexical(path, this.o.botsRoot, this.real().bots);
    const place = this.placeOf(p) ?? this.tempPlace(p);
    if (!place) { fs.lchownSync(path, this.o.shared.uid, this.o.shared.gid); return; }
    fs.lchownSync(path, place.uid, place.uid);
    for (let d = dirname(p); inside(d, place.at) && d !== place.at; d = dirname(d)) {
      const st = raw.lstatSync(d);
      if (st.uid === place.uid || !st.isDirectory()) break;
      fs.lchownSync(d, place.uid, place.uid);
    }
  }

  private tempPlace(path: string): { at: string; uid: number } | undefined {
    const at = dirname(path);
    const uid = this.ownerNow(at);
    return uid !== undefined && inside(at, this.tmpRoot) ? { at, uid: uid + this.first } : undefined;
  }

  /**
   * `dir` and everything in it is the scope's alone from now on. Cheap when it already is; true when it had to change.
   * It is never given back: a company's computer stays one.
   */
  keep(dir: string, scope: string): boolean {
    const st = fs.lstatSync(dir);
    if (!st.isDirectory()) throw new Error(`labib: ${dir} is not a folder`);
    const to = this.of(scope);
    this.hideNames();
    if (st.uid === to.uid && st.gid === to.gid && (st.mode & 0o7777) === PLACE_MODE) return false;
    // shut to everyone first, so nothing in it is open while it changes hands; the last step opens it to its person
    fs.chmodSync(dir, 0o000);
    fs.lchownSync(dir, to.uid, to.gid);
    const mine = new Set([st.uid, to.uid]);
    const walk = (at: string): void => {
      for (const e of fs.readdirSync(at, { withFileTypes: true })) {
        const p = join(at, e.name);
        const s = fs.lstatSync(p);
        // a second name of a file that was never theirs stays whose it was
        if (!s.isDirectory() && s.nlink > 1 && !mine.has(s.uid)) continue;
        fs.lchownSync(p, to.uid, to.gid);
        if (s.isDirectory()) walk(p);
      }
    };
    walk(dir);
    // by its new owner, who is in the group: the kernel keeps setgid then (the core has no CAP_FSETID), and a link the
    // person put there reaches only what is theirs. Files keep their group's rights (a key open to it is refused by ssh)
    cp.execFileSync('/bin/sh', ['-c', CLOSE, 'sh', dir], { env: { PATH: process.env.PATH ?? '/usr/bin:/bin', ...this.env(scope) }, stdio: 'ignore' });
    if ((raw.lstatSync(dir).mode & 0o7777) !== PLACE_MODE) throw new Error(`labib: ${dir} could not be closed to the others`);
    return true;
  }

  /** the agents' folders are named after them: nobody lists the others' */
  private hideNames(): void {
    if (this.hidden) return;
    this.hidden = true;
    cp.execFileSync('/bin/chmod', ['o-r', this.real().bots], { env: { PATH: '/usr/bin:/bin' }, stdio: 'ignore' });
  }

  /** whether the scope's person could do this to `path` themselves (a missing path, for writing: make it in its folder) */
  may(scope: string, path: string, write = false): boolean {
    const who = this.of(scope);
    return this.mayAs(who, path, write);
  }

  private mayAs(who: { uid: number; gid: number }, path: string, write: boolean): boolean {
    const real = realTarget(path);
    if (!real) return false;
    // what is there of it: the whole path, or for writing the folder the rest would be made in
    let at = real;
    let st = statOr(at);
    if (!st && !write) return false;
    while (!st) { if (at === dirname(at)) return false; at = dirname(at); st = statOr(at); }
    if (!allowed(st, who, write ? 2 : 4)) return false;
    if (at !== real && !allowed(st, who, 1)) return false;
    for (let d = at; d !== dirname(d);) {
      d = dirname(d);
      const up = statOr(d);
      if (!up || !allowed(up, who, 1)) return false;
    }
    return true;
  }

  private real(): { bots: string; members: string; tmp: string; core: string[] } {
    return (this.roots ??= { bots: realOr(this.o.botsRoot), members: realOr(this.o.membersDir), tmp: realOr(this.tmpRoot), core: this.o.coreDirs.map(realOr) });
  }

  /** the person's place a real path is in, and whose it is */
  private placeOf(path: string): { at: string; uid: number } | undefined {
    for (const [root, depth] of [[this.real().bots, 1], [this.real().members, 2]] as const) {
      if (!inside(path, root) || path === root) continue;
      const at = join(root, ...path.slice(root.length + 1).split(sep).slice(0, depth));
      try { const st = raw.lstatSync(at); if (isPerson(st.uid, this.first)) return { at, uid: st.uid }; } catch { /* not there */ }
    }
    return undefined;
  }

  /**
   * Throws when `path` starts in a person's place, or in the temp folder, and a link takes it somewhere that person
   * could not go. What is really in their place is the core's to read and write, as ever.
   */
  check(path: string, write: boolean): void {
    if (!this.any()) return;
    const { bots, tmp, core } = this.real();
    const p = lexical(path, this.o.botsRoot, bots);
    const from = this.placeOf(p);
    if (!from && !inside(p, this.tmpRoot) && !inside(p, tmp)) return;
    const real = realTarget(p);
    if (!real) return; // a loop of links opens nothing
    const refuse = (): never => { throw Object.assign(new Error(`EACCES: permission denied, open '${path}'`), { code: 'EACCES', errno: -13, syscall: 'open', path }); };
    if (from) {
      if (inside(real, from.at)) return;
      const to = this.placeOf(real);
      if (to && to.uid === from.uid) return;
      if (!this.mayAs({ uid: from.uid, gid: from.uid }, real, write)) refuse();
      return;
    }
    if (inside(real, tmp)) return;
    if (this.placeOf(real) || core.some((d) => inside(real, d))) refuse();
  }
}

/** shuts a tree to the others, its top last (its rights are what says the whole of it was done) */
const CLOSE = 'chmod 0700 "$1" && { command -v setfacl >/dev/null && setfacl -Rb "$1"; find "$1" -mindepth 1 -type d -user "$(id -u)" -exec chmod u=rwx,g+rwxs,o= {} + && find "$1" -type f -user "$(id -u)" -exec chmod u+rw,o= {} + && chmod 2770 "$1"; }';

/** a scope's folder name, as `LoginsService` writes it */
const slugOf = (scope: string): string => scope.replace(/^member:/, '').replace(/[^A-Za-z0-9_-]/g, '_');
const listed = (dir: string): string[] => { try { return raw.readdirSync(dir); } catch { return []; } };

/* ---------------------------------------------------------------------------------------------------- paths */

// what the checks themselves use, taken before `guardLinks` wraps anything
const raw = { statSync: fs.statSync, lstatSync: fs.lstatSync, realpathSync: fs.realpathSync, readlinkSync: fs.readlinkSync, readdirSync: fs.readdirSync };

const statOr = (p: string): fs.Stats | undefined => { try { return raw.statSync(p); } catch { return undefined; } };
const realOr = (p: string): string => { try { return raw.realpathSync(p); } catch { return resolve(p); } };

/** the path as written, with the folder agents' folders are reached by (`/workspace`, a link) as the real one */
function lexical(path: string, botsRoot: string, real: string): string {
  const p = resolve(path);
  return inside(p, botsRoot) ? real + p.slice(botsRoot.length) : p;
}

/** where a path really leads, every link followed, for what isn't there yet too (undefined: links in a loop) */
function realTarget(path: string, hops = 0): string | undefined {
  try { return raw.realpathSync(path); } catch { /* missing, or a link to something missing */ }
  if (hops > 40) return undefined;
  if (path === dirname(path)) return path;
  const dir = realTarget(dirname(path), hops + 1);
  if (!dir) return undefined;
  const at = join(dir, basename(path));
  let to: string;
  try { to = raw.readlinkSync(at); } catch { return at; }
  return realTarget(resolve(dir, to), hops + 1);
}

/* ---------------------------------------------------------------------------------- the core's own hands */

const text = (p: unknown): string | undefined => {
  if (typeof p === 'string') return p;
  if (Buffer.isBuffer(p)) return p.toString();
  if (p instanceof URL && p.protocol === 'file:') return fileURLToPath(p);
  return undefined;
};
const writes = (flags: unknown): boolean => (typeof flags === 'number' ? (flags & 3) !== 0 : typeof flags === 'string' && /[wa+]/.test(flags));
type Fn = (...a: unknown[]) => unknown;
type Ask = (a: unknown[]) => [unknown, boolean][];

const READ: Ask = (a) => [[a[0], false]];
const WRITE: Ask = (a) => [[a[0], true]];
const OPEN: Ask = (a) => [[a[0], writes(a[1])]];
const COPY: Ask = (a) => [[a[0], false], [a[1], true]];
/** what is made, moved or removed is a name in a folder: the folder must be theirs, the name itself is never followed */
const NAME = (n: number): Ask => (a) => a.slice(0, n).map((p) => { const t = text(p); return [t === undefined ? undefined : dirname(resolve(t)), true]; });

const ASKS: Record<string, Ask> = {
  readFile: READ, readdir: READ, opendir: READ, createReadStream: READ, writeFile: WRITE, appendFile: WRITE, truncate: WRITE, createWriteStream: WRITE, chmod: WRITE, chown: WRITE,
  open: OPEN, copyFile: COPY, cp: COPY, rename: NAME(2), unlink: NAME(1), rm: NAME(1), rmdir: NAME(1), mkdir: NAME(1), lchown: NAME(1),
  link: (a) => [[a[0], false], ...NAME(1)(a.slice(1))], symlink: (a) => NAME(1)(a.slice(1)),
};

let guarded: People | undefined;

/** Every way the core opens a path asks `People.check` first (files, folders, streams; sync, callback and promise). */
export function guardLinks(people: People): void {
  const on = guarded !== undefined;
  guarded = people;
  if (on) return;
  const ask = (rules: Ask, a: unknown[]): void => { for (const [p, w] of rules(a)) { const t = text(p); if (t !== undefined) guarded!.check(t, w); } };
  const all = fs as unknown as Record<string, Fn>;
  const promises = fs.promises as unknown as Record<string, Fn>;
  for (const [name, rules] of Object.entries(ASKS)) {
    const streams = name.startsWith('create');
    const sync = all[`${name}Sync`];
    if (sync) all[`${name}Sync`] = Object.assign(function (this: unknown, ...a: unknown[]) { ask(rules, a); return sync.apply(this, a); }, sync);
    const cb = all[name];
    if (cb) all[name] = Object.assign(function (this: unknown, ...a: unknown[]) {
      const done = a.at(-1);
      if (!streams && typeof done === 'function') { try { ask(rules, a); } catch (e) { process.nextTick(done as Fn, e); return undefined; } } else ask(rules, a);
      return cb.apply(this, a);
    }, cb);
    const later = promises[name];
    if (later) promises[name] = async function (this: unknown, ...a: unknown[]) { ask(rules, a); return later.apply(fs.promises, a); };
  }
  syncBuiltinESMExports();
}
