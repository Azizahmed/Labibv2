/**
 * Moving computers, rehearsed for real on this machine (README, "Moving computers"): two throwaway hosts, each with its own
 * Docker, labib-hostd, nginx and labib-nginx-sync, and the real backend with Postgres. Only the desktop, Chromium, gVisor,
 * disk quotas and Let's Encrypt are left out. Nothing outside this machine is reached or touched; the names it uses
 * (reh-a, reh-b) exist only on its own network.
 *
 *   node rehearse.mjs build      the images (minutes the first time)
 *   node rehearse.mjs up         the two hosts and the backend, and one computer on reh-a
 *   node rehearse.mjs check      move it about, cut things in the middle, compare every file (SIZE_MB=1500: how much it holds)
 *   node rehearse.mjs down       remove all of it
 */
import { spawn, spawnSync } from 'node:child_process';
import { createHmac, randomBytes } from 'node:crypto';
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = fileURLToPath(new URL('.', import.meta.url)), hostdDir = resolve(here, '..'), root = resolve(here, '../../..');
const STATE = join(tmpdir(), 'labib-move-rehearsal.json');
const SIZE_MB = Number(process.env.SIZE_MB ?? 1500);
const ONLY = (process.env.ONLY ?? '').split(',').filter(Boolean);
const secret = () => randomBytes(24).toString('hex');
/** made up for each rehearsal, and worth nothing outside it */
const state = existsSync(STATE) ? JSON.parse(readFileSync(STATE, 'utf8')) : { KNOCK_TOKEN: secret(), DB_PASSWORD: secret(), SERVER_SECRET: secret(), TOKEN_A: secret(), TOKEN_B: secret(), PASSWORD: `Reh-${secret()}` };
const env = { ...process.env, ...state, MSYS_NO_PATHCONV: '1' };
const compose = ['compose', '-f', join(here, 'compose.yml')];

function run(args, o = {}) {
  const r = spawnSync('docker', args, { env, encoding: 'utf8', input: o.input, stdio: o.show ? ['pipe', 'inherit', 'inherit'] : 'pipe', maxBuffer: 1 << 28, windowsHide: true });
  if (r.status !== 0 && !o.may) throw new Error(`docker ${args.slice(0, 8).join(' ').slice(0, 160)}: ${(r.stderr ?? '').trim().slice(-600)}`);
  return (r.stdout ?? '').trim();
}
const dc = (...args) => run([...compose, ...args]);
const inside = (service, cmd, o) => run([...compose, 'exec', '-T', service, 'sh', '-c', cmd], o);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const say = (s) => console.log(`${new Date().toISOString().slice(11, 19)} ${s}`);
let bad = 0;
const check = (what, ok, more = '') => { if (!ok) bad++; say(`${ok ? 'PASS' : 'FAIL'} ${what}${more ? ` (${more})` : ''}`); };
async function until(what, f, seconds = 300, every = 1500) {
  const end = Date.now() + seconds * 1000;
  let last;
  while (Date.now() < end) {
    try { const v = await f(); if (v) return v; last = v; } catch (e) { last = e.message; }
    await sleep(every);
  }
  throw new Error(`timed out waiting for ${what}: ${String(last).slice(0, 300)}`);
}

/** one HTTP call from inside the rehearsal's network */
function http(method, url, o = {}) {
  const js = `let s='';process.stdin.on('data',d=>s+=d).on('end',async()=>{const q=JSON.parse(s);try{const r=await fetch(q.url,{method:q.method,redirect:'manual',headers:q.headers,body:q.body,signal:AbortSignal.timeout(30000)});const t=await r.text();console.log(JSON.stringify({status:r.status,text:t}))}catch(e){console.log(JSON.stringify({status:0,text:String(e.cause??e)}))}})`;
  const out = run([...compose, 'exec', '-T', 'api', 'node', '-e', js], { input: JSON.stringify({ url, method, headers: { ...(o.body ? { 'content-type': 'application/json' } : {}), ...o.headers }, body: o.body ? JSON.stringify(o.body) : undefined }) });
  const r = JSON.parse(out);
  try { r.json = JSON.parse(r.text); } catch { r.json = null; }
  return r;
}
/** the operator's authenticator, made by the server's own command, and the code it shows now (RFC 6238, as panel/totp.ts) */
function authenticatorCode() {
  const secret = /secret: ([A-Z2-7]+)/.exec(run([...compose, 'exec', '-T', 'api', 'labib/server/node_modules/.bin/tsx', 'labib/server/src/admin/panelEnrol.ts', 'boss@example.com', '--replace']))[1];
  const bits = [...secret].map((c) => 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'.indexOf(c).toString(2).padStart(5, '0')).join('');
  const key = Buffer.from(bits.match(/.{8}/g).map((b) => parseInt(b, 2)));
  const step = Buffer.alloc(8);
  step.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 30_000)));
  const mac = createHmac('sha1', key).update(step).digest();
  return String((mac.readUInt32BE(mac[19] & 15) & 0x7fffffff) % 1_000_000).padStart(6, '0');
}
let op;
function admin(method, path, body) {
  if (!op) {
    http('POST', 'http://127.0.0.1:8080/v1/auth/password/sign-up', { body: { email: 'boss@example.com', password: state.PASSWORD, device: { name: 'rehearsal', platform: 'web' } } });
    sql("update accounts set email_verified = true where email = 'boss@example.com'");
    const r = http('POST', 'http://127.0.0.1:8080/v1/admin/login', { body: { email: 'boss@example.com', password: state.PASSWORD, code: authenticatorCode() } });
    if (!r.json?.panelToken) throw new Error(`signing in to the console: ${r.status} ${r.text.slice(0, 300)}`);
    op = { authorization: `Bearer ${r.json.token}`, 'x-panel-token': r.json.panelToken };
  }
  const r = http(method, `http://127.0.0.1:8080${path}`, { body, headers: op });
  if (r.status !== 200) throw new Error(`${method} ${path}: ${r.status} ${r.text.slice(0, 300)}`);
  return r.json;
}
const sql = (q) => run([...compose, 'exec', '-T', 'db', 'psql', '-U', 'postgres', '-At', '-F', '\t', '-c', q]);
const inner = (host, args, o) => run([...compose, 'exec', '-T', `docker-${host}`, 'docker', ...args], o);
const running = (host) => inner(host, ['ps', '--format', '{{.Names}}'], { may: true }).split('\n').filter((n) => /^lc-c[a-z0-9]{11}$/.test(n));

const computers = () => sql('select id, provider_id, public_url, state, moving, last_heartbeat_at from computers where deleted_at is null order by created_at').split('\n').filter(Boolean).map((l) => { const [id, provider, url, st, moving, beat] = l.split('\t'); return { id, host: provider?.split(':')[0].replace('reh-', ''), cid: provider?.split(':')[1], url, state: st, moving, beat: Number(beat) }; });
const computer = (id) => computers().find((c) => c.id === id);
const control = (c, url = c.url, path = '/health', method = 'GET', body) => http(method, `${url}/control${path}`, { headers: { authorization: `Bearer ctl_${createHmac('sha256', state.SERVER_SECRET).update(`control:${c.id}`).digest('hex').slice(0, 48)}` }, body });
const move = (id) => { const [step, error, closed, back, copy, tries] = sql(`select step, error, closed_at, back_at, copy, tries from computer_moves where id = '${id}'`).split('\t'); return { step, error, down: closed && back ? (back - closed) / 1000 : null, copy, tries: Number(tries) }; };
const OVER = ['done', 'failed', 'cancelled', 'undone'];

/** everything the person has: each file's hash, mode, owner and time, each link, each folder */
const LIST = `cd /data && find home/rehearsal workspace/rehearsal \\( -type f -exec sh -c 'for f; do printf "%s %s\\n" "$(sha256sum "$f")" "$(stat -c "%a %u:%g %Y" "$f")"; done' _ {} + \\) -o \\( -type l -printf "%p -> %l\\n" \\) -o -printf "%p %m\\n" | sort | sha256sum`;
const files = (c) => inner(c.host, ['exec', `lc-${c.cid}`, 'sh', '-c', LIST]);
const FILL = `set -e; rm -rf /data/home/rehearsal /data/workspace/rehearsal; mkdir -p /data/home/rehearsal/many "/data/workspace/rehearsal/مجلد فيه مسافات" /data/home/.cache/rehearsal; cd /data/home/rehearsal
head -c ${SIZE_MB}M /dev/urandom > big.bin; i=0; while [ $i -lt 3000 ]; do echo "file $i" > many/$i.txt; i=$((i+1)); done
echo secret > key; chmod 600 key; printf '#!/bin/sh\\n' > tool; chmod 755 tool; ln -s many/1.txt link; ln -s /nowhere dangling; : > empty; chown 1234:1234 empty; touch -d 2020-01-02 key
echo مرحبا > "/data/workspace/rehearsal/مجلد فيه مسافات/ملف.txt"; echo left out > /data/home/.cache/rehearsal/cache`;

/** watches both hosts all the while: no computer may run on both at once */
function watch() {
  const seen = { both: [], looks: 0 };
  let on = true;
  const loop = (async () => {
    while (on) {
      const [a, b] = await Promise.all(['a', 'b'].map((h) => new Promise((res) => {
        const p = spawn('docker', [...compose, 'exec', '-T', `docker-${h}`, 'docker', 'ps', '--format', '{{.Names}}'], { env, windowsHide: true });
        let s = ''; p.stdout.on('data', (d) => { s += d; }); p.on('close', () => res(s.split('\n').filter((n) => /^lc-c[a-z0-9]{11}$/.test(n))));
      })));
      seen.looks++;
      for (const n of a) if (b.includes(n)) seen.both.push(n);
      await sleep(400);
    }
  })();
  return { async stop() { on = false; await loop; return seen; } };
}

/** `cut(step)` is called at each new step */
async function follow(id, cut = async () => {}, seconds = 1500) {
  let last = '', t = Date.now();
  return until(`move ${id}`, async () => {
    const m = move(id);
    if (m.step !== last) { if (last) say(`  ${last} took ${((Date.now() - t) / 1000).toFixed(0)} s`); last = m.step; t = Date.now(); await cut(m.step); }
    return OVER.includes(m.step) ? m : null;
  }, seconds, 700);
}
/** the move is over: the computer works on `host`, and has all it had */
async function well(id, host, was, o = {}) {
  const c = await until(`the computer to run on reh-${host}`, () => { const x = computer(id); return x.state === 'running' && !x.moving && x.host === host ? x : null; }, 240);
  const other = host === 'a' ? 'b' : 'a';
  check(`it runs on reh-${host} only`, running(host).includes(`lc-${c.cid}`) && !running(other).includes(`lc-${c.cid}`));
  const now = files(c);
  check('every file is as it was: content, mode, owner, time, links', now === was);
  check('it answers at its address', control(c).status === 200, c.url);
  if (!o.quick) {
    const t = c.beat;
    const beat = await until('a heartbeat after the move', () => computer(id).beat > t, 150, 3000).catch(() => false);
    check('the backend hears from it', !!beat);
  }
  const said = inner(host, ['exec', `lc-${c.cid}`, 'sh', '-c', 'cat /data/core/.labib/logs/* 2>/dev/null || true']) || inner(host, ['logs', `lc-${c.cid}`]);
  const last = [...said.matchAll(/control: state (\S+) -> (\S+)/g)].at(-1);
  check('it was held, then told it may work', last?.[2] === 'ok', last?.[0] ?? 'never told');
  // the mark that holds it goes with the first heartbeat after that
  if (!o.quick) check('nothing holds it any more', inner(host, ['exec', `lc-${c.cid}`, 'sh', '-c', 'ls /data/core/.labib/hold-until-told 2>/dev/null || true']) === '');
  return c;
}
const start = (c, to) => admin('POST', '/v1/admin/moves', { computerId: c.id, to: `reh-${to}`, confirm: state.emails[c.id] }).id;
/** the network's names; `local`: asked for an IPv6 address, the answer is that there is none */
const NAMES = (oldNames = '10.213.7.10') => `printf '%s\\n' ${Object.entries({ 'reh-a.c': oldNames, 'reh-b.c': '10.213.7.20', 'reh-a': '10.213.7.10', 'reh-b': '10.213.7.20', 'api.reh': '10.213.7.4' }).map(([n, ip]) => `address=/${n}.labib.bot/${ip} local=/${n}.labib.bot/`).join(' ')} > /names/reh.conf`;
/** where reh-a's computers' names lead */
const pointNames = (ip) => { inside('dns', NAMES(ip)); dc('restart', '-t', '1', 'dns'); };

/** the backend stops dead and starts again; its locks run out at once instead of in minutes */
async function killBackend() {
  dc('kill', 'api'); await sleep(2000); dc('start', 'api');
  await until('the backend', () => http('GET', 'http://127.0.0.1:8080/v1/health').status === 200, 90);
  sql(`update jobs set locked_until = 0 where status = 'running'`);
}
async function give(email) {
  const r = admin('POST', '/v1/admin/free', { email, plan: 'starter', server: 'reh-a' });
  state.emails = { ...state.emails, [r.computerId]: email }; writeFileSync(STATE, JSON.stringify(state));
  return until(`${email}'s computer`, () => { const c = computer(r.computerId); if (c?.state === 'failed') throw new Error('it failed'); return c?.state === 'running' ? c : null; }, 400);
}

const scenes = {
  async plain() {
    say('--- a plain move, a to b, with a large archive');
    let c = computers()[0];
    if (c.host !== 'a') { await follow(start(c, 'a')); c = await until('it on reh-a', () => { const x = computer(c.id); return x.host === 'a' && x.state === 'running' ? x : null; }, 240); }
    inner('a', ['exec', `lc-${c.cid}`, 'sh', '-c', FILL]);
    const was = files(c), w = watch(), id = start(c, 'b');
    const m = await follow(id);
    const seen = await w.stop();
    check('the move is done', m.step === 'done', `${m.down} s without the computer, ${SIZE_MB} MB; ${m.error ?? 'no error'}`);
    check('it never ran on both', !seen.both.length, `${seen.looks} looks`);
    const n = await well(c.id, 'b', was);
    check('its old address leads to it', control(n, c.url).status === 200, c.url);
    check('what a backup leaves out stayed behind', inner('b', ['exec', `lc-${n.cid}`, 'sh', '-c', 'ls /data/home/.cache/rehearsal 2>/dev/null || true']) === '');
    check('the old copy is kept, stopped', inner('a', ['ps', '-a', '--filter', `name=lc-${c.cid}`, '--format', '{{.State}}']) === 'exited');
    for (const h of ['a', 'b']) check(`labib-hostd on reh-${h} was never short of its 192 MB`, inside(`hostd-${h}`, 'grep -c "^oom_kill 0" /sys/fs/cgroup/memory.events') === '1', `${Math.round(Number(inside(`hostd-${h}`, "sed -n 's/^anon //p' /sys/fs/cgroup/memory.stat")) / 1048576)} MB of its own now`);
  },
  async alias() {
    say('--- the old name\'s DNS is pointed at the new host, and the old host goes away');
    const c = computers()[0], old = c.url.replace('reh-b', 'reh-a');
    pointNames('10.213.7.20');
    await until('the old name\'s certificate on reh-b', () => inside('nginx-b', `ls /etc/nginx/labib/certs/${new URL(old).hostname}.crt`, { may: true }), 200);
    dc('stop', '-t', '2', 'nginx-a', 'hostd-a');
    const r = await until('the old name on reh-b', () => { const x = control(c, old); return x.status === 200 ? x : null; }, 30).catch(() => null);
    check('its old address works without its old host', !!r, old);
    pointNames('10.213.7.10');
    dc('start', 'nginx-a', 'hostd-a');
    await until('reh-a', () => http('GET', 'https://reh-a.labib.bot/health').status > 0, 60);
  },
  async cuts() {
    say('--- moves with a crash in the middle: the backend, each labib-hostd and the network');
    for (const [at, what] of [['saving', 'backend'], ['saving', 'hostd-from'], ['copying', 'backend'], ['copying', 'hostd-from'], ['copying', 'hostd-to'], ['copying', 'network'], ['filling', 'hostd-to'], ['filling', 'backend'], ['checking', 'backend']]) {
      if (ONLY[1] && ONLY[1] !== at) continue;
      const c = computers()[0], to = c.host === 'a' ? 'b' : 'a', was = files(c), w = watch(), id = start(c, to);
      say(`${what} cut while ${at}, reh-${c.host} to reh-${to}`);
      let did = false;
      const m = await follow(id, async (step) => {
        if (step !== at || did) return;
        did = true; await sleep(1500);
        say(`  cut at ${move(id).step}`);
        if (what === 'backend') await killBackend();
        else if (what === 'network') { run(['network', 'disconnect', '-f', 'labib-move-reh_net', `labib-move-reh-docker-${to}-1`]); await sleep(20_000); run(['network', 'connect', '--ip', to === 'a' ? '10.213.7.10' : '10.213.7.20', 'labib-move-reh_net', `labib-move-reh-docker-${to}-1`]); }
        else { const h = `hostd-${what === 'hostd-from' ? c.host : to}`; dc('kill', h); await sleep(5000); dc('start', h); }
      });
      const seen = await w.stop();
      check('it was cut, and the move went on to its end', did && m.step === 'done', `${m.step}, ${m.down} s without the computer; ${m.error || 'no error'}`);
      check('it never ran on both', !seen.both.length, `${seen.looks} looks`);
      await well(c.id, m.step === 'done' ? to : c.host, was, { quick: true });
    }
  },
  async switched() {
    say('--- the backend stops dead right at the switch, and right after the computer may work');
    // over in a blink, so the database holds its breath there: the move's own row isn't written yet when the backend dies
    for (const [step, when] of [['opening', 'the computer\'s row is switched, the move doesn\'t know it yet'], ['retiring', 'it was told it may work, the move doesn\'t know it yet']]) {
      const c = computers()[0], to = c.host === 'a' ? 'b' : 'a', was = files(c);
      sql(`create or replace function reh_hold() returns trigger as $$ begin if new.step = '${step}' and old.step <> new.step then perform pg_sleep(20); end if; return new; end $$ language plpgsql; drop trigger if exists reh_hold on computer_moves; create trigger reh_hold before update on computer_moves for each row execute function reh_hold()`);
      const w = watch(), id = start(c, to);
      await until('the moment', () => sql("select count(*) from pg_stat_activity where wait_event = 'PgSleep'") !== '0', 300, 300);
      dc('kill', 'api');
      const at = [move(id).step, computer(c.id).host];
      sql("select pg_terminate_backend(pid) from pg_stat_activity where wait_event = 'PgSleep'; drop trigger reh_hold on computer_moves");
      check(`cut where ${when}`, at[1] === to && at[0] !== step, at.join(', reh-'));
      await sleep(3000); dc('start', 'api');
      await until('the backend', () => http('GET', 'http://127.0.0.1:8080/v1/health').status === 200, 90);
      sql("update jobs set locked_until = 0 where status = 'running'");
      const m = await follow(id), seen = await w.stop();
      check('the move went on to its end', m.step === 'done', m.error || 'no error');
      check('it never ran on both', !seen.both.length, `${seen.looks} looks`);
      await well(c.id, to, was, { quick: true });
    }
  },
  async lost() {
    say('--- the new server is gone for good in the middle');
    const c = computers()[0], to = c.host === 'a' ? 'b' : 'a', was = files(c), id = start(c, to);
    let cut = 0;
    const m = await follow(id, async (step) => {
      if (step !== 'copying') return;
      dc('pause', `docker-${to}`, `hostd-${to}`, `nginx-${to}`); cut = Date.now();
      await until('the first unanswered call', () => sql(`select quiet_at from computer_moves where id = '${id}'`), 120);
      sql(`update computer_moves set quiet_at = quiet_at - 600000 where id = '${id}'`); // ten minutes later
      say('  ten minutes without an answer, on the database\'s clock');
      await until('the old one to be back', () => computer(c.id).state === 'running', 200);
      check('its person has it back while the new server is still gone', true, `${Math.round((Date.now() - cut) / 1000)} s after the cut (and the ten minutes)`);
      dc('unpause', `docker-${to}`, `hostd-${to}`, `nginx-${to}`);
    });
    check('the move failed, and says why', m.step === 'failed' && !!m.error, m.error);
    await well(c.id, c.host, was);
    check('nothing is left on the new server', !inner(to, ['ps', '-a', '--format', '{{.Names}}']).includes(c.cid) && !inner(to, ['volume', 'ls', '-q']).includes(c.cid));
  },
  async cancel() {
    say('--- cancelled while the copy travels');
    const c = computers()[0], to = c.host === 'a' ? 'b' : 'a', was = files(c), id = start(c, to);
    const m = await follow(id, async (step) => { if (step === 'copying') admin('POST', `/v1/admin/moves/${id}/cancel`, {}); });
    check('it is cancelled', m.step === 'cancelled', `${m.down} s without the computer`);
    await well(c.id, c.host, was);
  },
  async asleep() {
    say('--- a sleeping computer: it moves asleep, and its old address wakes it');
    const c = computers()[0], to = c.host === 'a' ? 'b' : 'a', was = files(c);
    // nobody has used it for a day, on the database's clock; the next sweep lets it sleep
    const sleeps = (host) => until('it to fall asleep', () => { sql(`update computers set last_active_at = 1 where id = '${c.id}' and state = 'running'`); return computer(c.id).state === 'asleep' && !running(host).includes(`lc-${c.cid}`); }, 200, 3000);
    await sleeps(c.host);
    const w = watch(), m = await follow(start(c, to)), seen = await w.stop();
    check('the move is done', m.step === 'done', `${m.down} s closed; ${m.error || 'no error'}`);
    check('it never ran on both', !seen.both.length, `${seen.looks} looks`);
    // it was woken for the check, and is setting its programs up again: it sleeps as any other once that is done
    await sleeps(to);
    const knock = http('GET', `${c.url}/secure`);
    check('its old address knocks on its new host', knock.status === 503, String(knock.status));
    await well(c.id, to, was);
  },
  async refused() {
    say('--- what is refused before anything is touched, and an archive nobody was given');
    const c = computers()[0], to = c.host === 'a' ? 'b' : 'a';
    admin('GET', '/v1/admin/moves');
    const ask = (body, headers = op) => { const r = http('POST', 'http://127.0.0.1:8080/v1/admin/moves', { headers, body: { computerId: c.id, to: `reh-${to}`, confirm: state.emails[c.id], ...body } }); return `${r.status} ${r.json?.error?.code ?? ''}`; };
    const says = (w, got, wanted) => check(w, wanted.test(got), got);
    says('nobody signed in', ask({}, {}), /^401/);
    says('the wrong name typed', ask({ confirm: 'someone@example.com' }), /confirmMismatch/);
    says('a server that isn\'t there', ask({ to: 'reh-x' }), /noServer/);
    says('the server it is on', ask({ to: `reh-${c.host}` }), /sameServer/);
    admin('POST', `/v1/admin/servers/reh-${to}/state`, { state: 'draining' });
    says('a server that takes no computers', ask({}), /draining/);
    admin('POST', `/v1/admin/servers/reh-${to}/state`, { state: 'active' });
    check('it still runs', control(computer(c.id)).status === 200 && computer(c.id).state === 'running');
    const base = `https://reh-${c.host}.labib.bot`;
    const s1 = http('GET', `${base}/transfer`, { headers: { 'x-labib-grant': 'x'.repeat(43) } }).status, s2 = http('POST', `${base}/v1/computers/${c.cid}/export`, { body: { key: 'k' } }).status;
    check('no archive without its grant, none made without the host\'s token', [401, 403, 404].includes(s1) && s2 === 401, `${s1}, ${s2}`);
  },
  async drain() {
    say('--- everything off reh-a, and back to an old copy');
    let c = computers()[0];
    if (c.host !== 'a') { const was = files(c); await follow(start(c, 'a')); c = await well(c.id, 'a', was); }
    const second = computers()[1] ?? await give('second@example.com');
    inner(second.host, ['exec', `lc-${second.cid}`, 'sh', '-c', FILL.replace(`${SIZE_MB}M`, '5M')]);
    const was = [files(c), files(second)], w = watch();
    const r = admin('POST', '/v1/admin/servers/reh-a/move-all', { to: 'reh-b', confirm: 'reh-a' });
    say(`  asked: ${JSON.stringify(r).slice(0, 200)}`);
    const ids = sql(`select id from computer_moves where live is not null order by created_at`).split('\n');
    for (const id of ids) { const m = await follow(id); check('moved', m.step === 'done', `${m.down} s without the computer`); }
    const seen = await w.stop();
    check('none ever ran on both', !seen.both.length);
    await well(c.id, 'b', was[0]); await well(second.id, 'b', was[1]);
    check('reh-a runs nothing', !running('a').length);
    // the second one: back to the copy reh-a kept
    inner('b', ['exec', `lc-${second.cid}`, 'sh', '-c', 'echo later > /data/home/rehearsal/later']);
    admin('POST', `/v1/admin/moves/${ids[1]}/back`, { confirm: state.emails[second.id] });
    await until('the way back', () => move(ids[1]).step === 'undone', 200);
    await well(second.id, 'a', was[1]);
    // the first one: its old copy is deleted before its day
    admin('POST', `/v1/admin/moves/${ids[0]}/forget`, { confirm: state.emails[c.id] });
    await until('the old copy to go', () => move(ids[0]).copy === 'deleted', 60);
    check('the deleted copy left nothing on reh-a', !inner('a', ['volume', 'ls', '-q']).includes(c.cid) && !inner('a', ['ps', '-a', '--format', '{{.Names}}']).includes(c.cid) && !inside('hostd-a', 'ls /srv/labib/backups').includes(c.cid));
    check('and the computer goes on, its old address too', control(computer(c.id)).status === 200 && control(computer(c.id), c.url).status === 200);
  },
  async logs() {
    say('--- what was written down');
    const all = dc('logs', '--no-color', 'api', 'hostd-a', 'hostd-b', 'nginx-a', 'nginx-b');
    check('no token, grant or password in any log', ![state.TOKEN_A, state.TOKEN_B, state.SERVER_SECRET, state.DB_PASSWORD, state.KNOCK_TOKEN].some((s) => all.includes(s)) && !/bk_\S+~\d+\.|ctl_[0-9a-f]{20}|x-labib-grant: ?\S/i.test(all));
    for (const h of ['a', 'b']) check(`nginx -t on reh-${h}`, /successful/.test(inside(`nginx-${h}`, 'nginx -t 2>&1')));
  },
};

const what = process.argv[2];
if (what === 'build') {
  // the hosts' own part first (seconds); HOST_ONLY=1 stops there
  // SOURCE: another checkout of the repository to build from (one with LF line endings, on Windows)
  const src = process.env.SOURCE ? resolve(process.env.SOURCE) : root;
  run(['build', '-f', join(here, 'Dockerfile.host'), '-t', 'labib-move-reh-host', hostdDir], { show: true });
  if (process.env.HOST_ONLY) process.exit(0);
  run(['build', '-f', join(src, 'Dockerfile.hostd'), '-t', 'labib-move-reh-hostd', src], { show: true });
  run(['build', '-f', join(here, 'Dockerfile.computer'), '--target', 'repo', '-t', 'labib-move-reh-repo', src], { show: true });
  run(['build', '-f', join(here, 'Dockerfile.computer'), '-t', 'labib-move-reh-computer', src], { show: true });
} else if (what === 'up') {
  writeFileSync(STATE, JSON.stringify(state), { mode: 0o600 });
  const vol = (v) => `labib-move-reh_${v}`;
  dc('create', 'dns');
  run(['run', '--rm', '-v', `${vol('pki')}:/pki`, '-v', `${vol('names')}:/names`, 'labib-move-reh-host', 'sh', '-c', `[ -s /pki/ca.crt ] || openssl req -x509 -newkey ec -pkeyopt ec_paramgen_curve:prime256v1 -nodes -days 30 -subj "/CN=Labib move rehearsal" -keyout /pki/ca.key -out /pki/ca.crt; chmod 644 /pki/ca.crt; ${NAMES()}`]);
  dc('up', '-d', 'dns', 'db', 'docker-a', 'docker-b');
  for (const h of ['a', 'b']) {
    await until(`Docker on reh-${h}`, () => { inner(h, ['version']); return true; }, 90);
    if (!inner(h, ['images', '-q', 'labib-move-reh-computer'])) await new Promise((ok, no) => {
      const save = spawn('docker', ['save', 'labib-move-reh-computer:latest'], { env, windowsHide: true }), load = spawn('docker', [...compose, 'exec', '-T', `docker-${h}`, 'docker', 'load', '-q'], { env, windowsHide: true });
      save.stdout.pipe(load.stdin); load.on('close', (c) => (c === 0 ? ok() : no(new Error(`loading the image: ${c}`))));
    });
  }
  dc('up', '-d');
  await until('the backend', () => http('GET', 'http://127.0.0.1:8080/v1/health').status === 200, 120);
  for (const h of ['a', 'b']) await until(`reh-${h}`, () => http('GET', `https://reh-${h}.labib.bot/health`).status > 0, 90);
  const c = await give('first@example.com');
  say(`up: ${c.id} runs on reh-${c.host} as ${c.url}`);
} else if (what === 'check') {
  await until('an earlier move to end', () => sql('select count(*) from computer_moves where live is not null') === '0', 300);
  for (const [name, f] of Object.entries(scenes)) {
    if (ONLY.length && ONLY[0] !== name) continue;
    // an emptied server stays closed to computers until it is opened again, and an earlier scene may have left ours asleep
    for (const h of ['a', 'b']) admin('POST', `/v1/admin/servers/reh-${h}/state`, { state: 'active' });
    const c = computers()[0];
    if (c.state === 'asleep') { http('GET', `${c.url}/secure`); await until('it to wake', () => computer(c.id).state === 'running', 200); }
    await f();
  }
  say(bad ? `VERDICT: ${bad} check(s) FAILED` : 'VERDICT: all passed');
  process.exitCode = bad ? 1 : 0;
} else if (what === 'down') {
  run([...compose, 'down', '-v', '--remove-orphans', '-t', '2']);
  run(['volume', 'rm', '-f', 'labib-move-reh_pki'], { may: true });
  rmSync(STATE, { force: true });
  say('removed (the images stay: docker rmi labib-move-reh-host labib-move-reh-hostd labib-move-reh-repo labib-move-reh-computer)');
} else { console.log('node rehearse.mjs build | up | check | down'); process.exitCode = 2; }
