import { pathToFileURL } from 'node:url';
import { build } from '../build';
import { loadConfig } from '../config';
import type { Services } from '../services';
import { errMessage, MINUTE } from '../util';

/**
 * The operator's command for the copies off the servers (labib/hostd README, "Copies off the server"): `pnpm --filter
 * @labib/server offsite …`, run where the server runs, with its environment. There is no HTTP route on purpose.
 *
 *   status                                       each computer's copy in the store: how old it is, and what is wrong
 *   restore <computer id> <server> [now]         bring a computer whose server is lost back on another one, from that copy
 *   restore server:<lost server> <server> [now]  the same for every computer the lost one had
 *   new-key <computer id | all> [now]            throw a computer's copy and key away and begin with a new key
 *
 * Without `now`, `restore` and `new-key` only say what they would do. The running server does the work; this command only asks for it.
 */
const USAGE = 'usage: offsite status | offsite restore <computer id: cmp_… | server:<lost server>> <server to bring it back on> [now] | offsite new-key <computer id | all> [now]';
const HOUR = 60 * MINUTE;
const ago = (ms: number): string => (ms < 48 * HOUR ? `${Math.max(0, Math.round(ms / HOUR))} hours` : `${Math.floor(ms / (24 * HOUR))} days`);
const day = (at: number): string => `${new Date(at).toISOString().slice(0, 16).replace('T', ' ')} UTC`;

export async function offsiteCommand(s: Services, args: string[], say: (line: string) => void = () => undefined): Promise<string> {
  const { ctx, offsite, moves } = s;
  const [what, ...rest] = args;
  const go = rest.at(-1) === 'now';
  const [a, b, ...more] = go ? rest.slice(0, -1) : rest;
  const idOk = (x: string | undefined): x is string => !!x && /^cmp_[A-Za-z0-9_-]{1,80}$/.test(x);
  if (more.length || !['status', 'restore', 'new-key'].includes(what ?? '')) throw new Error(USAGE);
  if (!offsite.on) throw new Error('No store for copies off the servers is set up here (OFFSITE_S3_ENDPOINT and the others, with COMPUTE_PROVIDER=host).');
  const now = ctx.clock();

  if (what === 'status') {
    if (a || go) throw new Error(USAGE);
    const all = await offsite.states();
    for (const x of all) say(`${x.computerId} on ${x.host}: ${x.backupAt === null ? 'no copy off the server yet' : `copy of ${day(x.backupAt)}, ${ago(now - x.backupAt)} old`}${x.late ? ' (LATE)' : ''}${x.why ? `. ${x.why}` : ''}`);
    const left = await ctx.repo.offsiteCopies.find({ trashed: { gt: 0 } });
    if (left.length) say(`still to be deleted from the store: ${left.reduce((n, r) => n + r.trashed, 0)} object(s)`);
    return `${all.filter((x) => x.backupAt !== null).length} of ${all.length} computers have a copy in ${offsite.store!.id}, ${all.filter((x) => x.late).length} late`;
  }

  if (what === 'new-key') {
    if (b || !(a === 'all' || idOk(a))) throw new Error(USAGE);
    const ids = (await ctx.repo.offsiteCopies.find(a === 'all' ? { forgottenAt: null } : { id: a, forgottenAt: null })).map((r) => r.id);
    if (!ids.length) throw new Error('No such computer has a copy off its server.');
    if (!go) return `${ids.length} computer(s) would lose their copy off the server now and get a new one, under a new key, from their newest nightly copy. Until then they have none. Run it again with "now" at the end to do it.`;
    let n = 0;
    for (const id of ids) if (await offsite.newKey(id)) n += 1;
    return `${n} computer(s) have a new key. Their new copies are made one after another; see: offsite status`;
  }

  const lost = /^server:([a-z0-9-]{1,30})$/.exec(a ?? '')?.[1];
  if (!b || !/^[a-z0-9-]{1,30}$/.test(b) || !(lost || idOk(a))) throw new Error(USAGE);
  const ids = lost ? (await moves.on(lost)).map((c) => c.id) : [a!];
  if (!ids.length) throw new Error(`No computer is on a server called ${lost}.`);
  let asked = 0, refused = 0;
  for (const id of ids) {
    try {
      const { copy } = await moves.restorable(id, b);
      const from = `its copy of ${day(copy.backupAt)}: the last ${ago(now - copy.backupAt)} of its work are lost`;
      if (go) { const m = await moves.restore({ computerId: id, toHost: b, by: 'command' }); say(`${id}: being brought back on ${b} (${m.id}) from ${from}`); } else say(`${id}: would come back on ${b} from ${from}`);
      asked += 1;
    } catch (e) { refused += 1; say(`${id}: can't be brought back: ${errMessage(e)}`); }
  }
  const no = refused ? `, ${refused} can't (see above)` : '';
  if (!asked) throw new Error('Nothing can be brought back.');
  return go ? `${asked} computer(s) asked for${no}. They come back one after another; follow them in the admin console under Moves.` : `${asked} computer(s) can be brought back${no}. Nothing was done yet: run it again with "now" at the end to do it.`;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const config = loadConfig();
  const b = await build(config);
  try {
    console.log(await offsiteCommand(b.services, process.argv.slice(2), (line) => console.log(line)));
  } catch (e) {
    console.error(errMessage(e));
    process.exitCode = 1;
  } finally { await b.close(); }
}
