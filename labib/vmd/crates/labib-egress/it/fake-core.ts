/**
 * The core's side of the network hold for the egress's integration test (run.sh): the real gate (`createOutwardGate`,
 * a 400 ms countdown) behind the real egress socket (`createEgressServer` from apps/headless/src/netHold.ts), with a
 * stand-in for the person: when a card appears, it reads `<dir>/mode` and presses Undo (`undo`), stops the turn
 * (`stop`), or lets the countdown run out (`go`). Every card and how it settled go to `<dir>/cards.jsonl`.
 *
 * It also writes `<dir>/session.env`: what an agent session's environment gets where level 2 is on (`netTrustEnv`, the
 * real one), for the test's programs to run with.
 *
 *   tsx fake-core.ts <dir> <socket> <egress group id> <level 2's certificate folder>
 */
import { appendFileSync, readFileSync, writeFileSync } from 'node:fs';
import { createOutwardGate, isSessionGid } from '../../../../packages/outward/src/index';
import { createEgressServer, netTrustEnv, Tickets } from '../../../../../apps/headless/src/netHold';

const [dir, socketPath, group, caDir] = process.argv.slice(2);
if (!dir || !socketPath || !group || !caDir) throw new Error('usage: fake-core.ts <dir> <socket> <egress group id> <certificate folder>');
writeFileSync(`${dir}/session.env`, Object.entries(netTrustEnv(caDir)).map(([k, v]) => `${k}=${v}\n`).join(''));
const cards = `${dir}/cards.jsonl`;
const write = (m: Record<string, unknown>) => appendFileSync(cards, `${JSON.stringify(m)}\n`);
const log = (level: string) => (m: string, meta?: unknown) => appendFileSync(`${dir}/core.log`, `${level} ${m}${meta === undefined ? '' : ` ${JSON.stringify(meta)}`}\n`);
let n = 0;
const gate = createOutwardGate({
  delayMs: () => 400,
  newId: () => `c${++n}`,
  pending: (h) => {
    write({ event: 'pending', id: h.id, kind: h.kind, tools: h.tools, labels: h.labels, actions: h.actions, via: h.via });
    const mode = readFileSync(`${dir}/mode`, 'utf8').trim();
    setTimeout(() => {
      if (mode === 'undo') gate.undo(h.id, 'person');
      if (mode === 'stop') gate.stopThread(h.threadId);
    }, 100);
  },
  settled: (s) => write({ event: 'settled', id: s.id, outcome: s.outcome, by: s.by }),
});
const server = createEgressServer({
  socketPath, gate, tickets: new Tickets(), group: Number(group),
  chat: (gid) => (isSessionGid(gid) ? { threadId: 't1', botId: 'b1' } : null),
  log: { debug: log('debug'), info: log('info'), warn: log('warn'), error: log('error') },
});
void server.listening.then(() => appendFileSync(`${dir}/core.log`, 'info listening\n'));
process.on('SIGTERM', () => { void server.stop().then(() => process.exit(0)); });
