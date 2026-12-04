/**
 * The core's side of the network hold for the egress's integration test (run.sh): the real gate (`createOutwardGate`,
 * a 400 ms countdown) behind the real egress socket (`createEgressServer` from apps/headless/src/netHold.ts), with a
 * stand-in for the person: when a card appears, it reads `<dir>/mode` and presses Undo (`undo`), stops the turn
 * (`stop`), or lets the countdown run out (`go`). Every card and how it settled go to `<dir>/cards.jsonl`.
 *
 *   tsx fake-core.ts <dir> <socket> <egress group id>
 */
import { appendFileSync, readFileSync } from 'node:fs';
import { createOutwardGate, isSessionGid } from '../../../../packages/outward/src/index';
import { createEgressServer, Tickets } from '../../../../../apps/headless/src/netHold';

const [dir, socketPath, group] = process.argv.slice(2);
if (!dir || !socketPath || !group) throw new Error('usage: fake-core.ts <dir> <socket> <egress group id>');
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
