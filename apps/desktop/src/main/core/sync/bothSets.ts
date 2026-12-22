/**
 * LABIB: both sets stay (docs/HOME-DESIGN.md). A computer and a cloud computer of the same account that never met, each
 * used: everything of both is kept, on both. The ordinary swap joins two logs, so only where the two have the same thing
 * is anything done, on the computer:
 *
 * - an agent with a name the cloud computer's has is renamed "Name (from your computer)";
 * - Labib's own manager is one per account: the cloud computer's stays, and the computer's chats with its own become
 *   chats of that one, with their files and memory (the cloud's memory as it is, the computer's lines it lacks after it);
 * - the starter agent nobody used on the computer is dropped;
 * - a password or connection entered on both is kept once, as is a chat channel both have connected (whoever either let
 *   write to it still may);
 * - where the two differ in a key, a password or a sign-in, the cloud computer's stays in use and the computer's is kept
 *   too, "(from your computer)", used by nothing until the person picks it: nothing is lost, nor dropped unsaid;
 * - a routine that already runs on the cloud (an agent copied there) is switched off here.
 *
 * `apartChannels` before the cloud computer's log is taken in; `planBoth` notes what is to be done (names only);
 * `keepValues` puts the values the cloud computer's would write over into the computer's Vault; `tidyBoth` does the rest,
 * once the cloud computer's is here. Each step finds what it already did, so it can be cut anywhere and run again.
 */
import { createHash } from 'node:crypto';
import { copyFileSync, existsSync, mkdirSync, readFileSync, renameSync, statSync } from 'node:fs';
import { dirname, join, posix } from 'node:path';
import { entryKey, memoryIsEmpty } from '@appubot/chat-core';
import { GLOBAL_INSTRUCTIONS_MAX, type Bot, type Routine, type SyncStatus } from '@appubot/protocol';
import type { CoreCtx } from '../context';
import { writeFileAtomic, type JsonFile } from '../store';
import type { DataRecord } from './dataSource';
import { renamed } from './mergeBackup';
import type { OpState } from './ops';
import type { SecretRecord, SecretSpec } from './secretSource';
import { officeManagerOf, type FolderFile, type SyncChange, type SyncOps } from './syncOps';

/** the agents Labib makes by itself, in either language (bots.ts `DEFAULT_BOT`, office-mcp `ASSISTANT_NAME`) */
export const STARTERS: ReadonlySet<string> = new Set(['Labib', 'لبيب', 'Assistant', 'المساعد']);
/** a name is this long at most: a bot's (bots.ts `cleanBotName`), a Vault item's and a connector's (protocol) */
const NAME_MAX = 60;
const ITEM_MAX = 80;
const CONNECTOR_MAX = 40;
/** what a Vault item that `keepValues` made starts its id with */
const COPY = 'vlt_pc_';

type Library = ReturnType<CoreCtx['store']['libraryFolders']['get']>;

/** What `tidyBoth` is to do, kept with the note of the merge until it is done. */
export interface Tidy {
  /** agents that take another name */
  names: Record<string, string>;
  /** the computer's starter agent nobody used */
  drop?: string;
  /** Labib's own manager: the computer's (`from`) goes into the cloud computer's (`to`) */
  manager?: { from: string; to: string };
  /** the cloud computer's agents, in their order */
  order: string[];
  /**
   * the computer's connections that the cloud computer has too: [collection, the computer's, the cloud's]. With a name:
   * the two reach it with other secrets, so the computer's stays as well, under that name, for no agent
   */
  same: [string, string, string, string?][];
  /** items of the computer's Vault that take another name (and a key another variable): theirs is another one */
  vault: { id: string; name: string; env?: string }[];
  /** agents' providers both have a key for: the computer's variables theirs has none of leave the sign-in (the Vault has them) */
  logins: { id: string; vars: string[] }[];
  /** the computer's instructions for every agent, where the cloud computer has others */
  instructions?: string;
  /** the computer's routines the cloud computer runs already */
  off: string[];
  /** the cloud computer's Telegram channels with no agent of their own, and whom they answered as there */
  answers: Record<string, string>;
  /** the Library's folders as the computer had them */
  library: Library;
  /** chat channels both have: whom only the computer's let write to it. [collection, the cloud's, the people] */
  people?: [string, string, unknown[]][];
}

/** Who may write to a channel: ids (`allowedUsers`), or people with one (`allowed`). Nobody named: nobody may. */
const mayWrite = (f: Record<string, unknown>): unknown[] => [f.allowedUsers, f.allowed].flatMap((x) => (Array.isArray(x) ? x : []));
const whoIs = (p: unknown): string => (typeof p === 'string' ? p : text(record(p).id));
/** those of `more` that `had` doesn't name */
const others = (had: unknown[], more: unknown[]): unknown[] => more.filter((p) => whoIs(p) && !had.some((x) => whoIs(x) === whoIs(p)));

const arabic = (ctx: CoreCtx): boolean => /^ar\b/i.test(ctx.deps.systemLanguage?.() ?? '');
const fromComputer = (ar: boolean, n = 1): string => `(${ar ? 'من جهازك' : 'from your computer'}${n > 1 ? ` ${n}` : ''})`;
const norm = (name: string): string => name.replace(/\s+/g, ' ').trim().toLowerCase();
const text = (v: unknown): string => (typeof v === 'string' ? v : '');
const names = (v: unknown, id: string): boolean => JSON.stringify(v)?.includes(id) ?? false;
const record = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' ? (v as Record<string, unknown>) : {});

/** `name (from your computer)`, not one of `taken` (which it joins), within `max` characters. */
function apart(name: string, max: number, ar: boolean, taken: Set<string>): string {
  let out = '';
  for (let n = 1; !out || taken.has(norm(out)); n++) {
    const suffix = ` ${fromComputer(ar, n)}`;
    out = `${name.slice(0, max - suffix.length).trim()}${suffix}`;
  }
  taken.add(norm(out));
  return out;
}

/** The same as a variable's name (`ENV_NAME`): `NAME_FROM_COMPUTER`, in either language. */
function apartEnv(name: string, taken: Set<string>): string {
  const word = name.toUpperCase().replace(/[^A-Z0-9_]+/g, '_').replace(/^_+|_+$/g, '') || 'KEY';
  const base = (/^\d/.test(word) ? `KEY_${word}` : word).slice(0, ITEM_MAX - 18);
  let out = '';
  for (let n = 1; !out || taken.has(out); n++) out = `${base}_FROM_COMPUTER${n > 1 ? `_${n}` : ''}`;
  taken.add(out);
  return out;
}

/* -------------------------------------------------------------------------------------------------- chat channels */

/** Whether two channels are the same bot, number or app of the platform's: two of them would take each other's messages. */
function sameChannel(c: string, a: Record<string, unknown>, b: Record<string, unknown>): boolean {
  // a Telegram bot's token starts with the bot's own number, also after the token is renewed
  if (c === 'channels') return !!text(a.token) && text(a.token).split(':')[0] === text(b.token).split(':')[0];
  if (c === 'messengers') {
    const key = (t: unknown) => JSON.stringify(Object.entries((t ?? {}) as Record<string, unknown>).filter(([k]) => k !== 'cursor' && k !== 'refresh').sort(([x], [y]) => (x < y ? -1 : 1)));
    return a.kind === b.kind && key(a.tokens) !== '[]' && key(a.tokens) === key(b.tokens);
  }
  const values = Object.values((b.credentials ?? {}) as Record<string, unknown>);
  return a.platform === b.platform && Object.values((a.credentials ?? {}) as Record<string, unknown>).some((v) => !!v && values.includes(v));
}
const CHANNELS: ReadonlySet<string> = new Set(['channels', 'messengers', 'chatChannels']);

interface There { id: string; fields: Record<string, unknown> }
const theirRecords = (sync: SyncOps, theirs: OpState, c: string): There[] => theirs.keys(c).map((id) => ({ id, fields: sync.read(theirs, c, id)! }));

/** The record of theirs that is the computer's `r` entered a second time (under another id). */
function twinOf(spec: SecretSpec, r: SecretRecord, there: There[]): There | undefined {
  if (CHANNELS.has(spec.c)) return there.find((x) => x.fields.enabled && sameChannel(spec.c, r.fields, x.fields));
  const key = spec.twin?.(r);
  // a model server under another name is another one: agents name their models by it
  return key ? there.find((x) => spec.twin!(x) === key && x.fields.providerKey === r.fields.providerKey) : undefined;
}

/** Whether the computer's connection is reached with a secret theirs doesn't have (a sign-in as the same account is one). */
function otherSecrets(mine: SecretRecord, theirs: Record<string, unknown>): boolean {
  type Named = { name: string; value?: string }[];
  const has = (f: string) => new Map(((theirs[f] ?? []) as Named).map((h) => [h.name, h.value]));
  if (mine.locked?.length) return true;
  if (['headers', 'env'].some((f) => ((mine.fields[f] ?? []) as Named).some((h) => !!h.value && has(f).get(h.name) !== h.value))) return true;
  const [a, b] = [record(mine.fields.oauth), record(theirs.oauth)];
  if (!a.tokens || (a.account && a.account === b.account)) return false;
  return record(a.tokens).accessToken !== record(b.tokens).accessToken;
}

/**
 * Before the cloud computer's log is taken in. The first Telegram channel is `telegram` on every computer: where the two
 * aren't the same connected bot, the computer's takes an id of its own, with its chats and the workflows that use it, and
 * goes on working. One with no agent of its own answers as the first: that one is written down, as the order changes.
 */
export function apartChannels(ctx: CoreCtx, sync: SyncOps, theirs: OpState): void {
  const { store, s } = ctx;
  const first = store.bots.get()[0]?.id;
  const changes: SyncChange[] = [];
  for (const c of [...store.channels.get()]) {
    const botId = c.botId && s.bots.get(c.botId) ? c.botId : first;
    let id = c.id;
    if (theirs.colls.get('channels')?.has(c.id)) {
      const there = sync.read(theirs, 'channels', c.id);
      // the same id every time it is asked, so doing this again finds it done
      if (!(there?.enabled && sameChannel('channels', { ...c }, there))) id = `${c.id}-${sync.node}`;
    }
    if (id === c.id && botId === c.botId) continue;
    // its chats and workflows first: cut in between, it is found by its old id again
    if (id !== c.id) rekeyChannel(ctx, sync, c.id, id);
    store.channels.update((l) => l.map((x) => (x.id === c.id ? { ...x, id, ...(botId ? { botId } : {}) } : x)));
    changes.push({ c: 'channels', k: c.id }, { c: 'channels', k: id });
  }
  if (changes.length) sync.onApplied?.(changes);
}

/** A channel's chats (`Thread.channel`) and the workflows that hear or answer through it (`via`) follow its new id. */
function rekeyChannel(ctx: CoreCtx, sync: SyncOps, old: string, id: string): void {
  for (const t of ctx.store.threads.list()) {
    if (t.channel?.startsWith(`${old}:`)) ctx.store.threads.put({ ...t, channel: `${id}${t.channel.slice(old.length)}` });
  }
  const via = <T>(v: T): T => {
    if (Array.isArray(v)) return v.map(via) as T;
    if (!v || typeof v !== 'object') return v;
    return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, k === 'via' && x === old ? id : via(x)])) as T;
  };
  for (const { c, source } of sync.specs().data) {
    const out = new Map<string, DataRecord | undefined>();
    for (const [k, r] of source.read()) {
      const next = via(r);
      if (JSON.stringify(next) === JSON.stringify(r)) continue;
      // a place a conversation was heard at is kept by the channel and the conversation
      const key = c === 'workflowPlaces' && k.startsWith(`${old}/`) ? `${id}${k.slice(old.length)}` : k;
      if (key !== k) out.set(k, undefined);
      out.set(key, next);
    }
    sync.bring(c, out);
  }
}

/* ------------------------------------------------------------------------------------------------------- the plan */

/** A starter agent nobody ever used: still as Labib made it, and nothing anywhere names it. */
function unused(ctx: CoreCtx, sync: SyncOps, b: Bot): boolean {
  const { store, s } = ctx;
  if (!STARTERS.has(b.name) || b.instructions || !memoryIsEmpty(s.bots.getMemory(b.id).memory) || sync.folderFiles(b.workspace).size) return false;
  if (store.threads.list().some((t) => t.botId === b.id && store.threads.readAllMessages(t.id).some((m) => m.role === 'user'))) return false;
  const { secrets, data } = sync.specs();
  return !names([
    store.routines.get(), store.groups.get(), store.libraryFolders.get(), store.channels.get(),
    ...secrets.map((x) => x.source.read()), ...data.map((d) => [...d.source.read()]),
  ], b.id);
}

export function planBoth(ctx: CoreCtx, sync: SyncOps, theirs: OpState): Tidy {
  const { store } = ctx;
  const mine = store.bots.get();
  const cloud = theirs.records('bots') as unknown as Bot[];
  const ours = mine.find((b) => b.id === sync.officeManager())?.id;
  const their = officeManagerOf(theirs);
  const ar = arabic(ctx);
  const manager = ours && their && ours !== their ? { from: ours, to: their } : undefined;
  const drop = cloud.some((b) => b.id !== their) ? mine.find((b) => b.id !== ours && !theirs.live('bots', b.id) && unused(ctx, sync, b))?.id : undefined;

  const renames: Record<string, string> = {};
  const taken = new Set<string>();
  // the computer's manager is new there, and it is Labib: the cloud computer's first agent is not (the office does so here)
  const gives = !!ours && !their;
  for (const b of cloud) {
    if (gives && (b.name === 'Labib' || b.name === 'لبيب') && !b.instructions) renames[b.id] = b.name === 'لبيب' || ar ? 'المساعد' : 'Assistant';
    taken.add(norm(renames[b.id] ?? b.name));
  }
  if (gives) taken.add(norm(mine.find((b) => b.id === ours)!.name));
  for (const b of mine) {
    if (b.id === ours || b.id === drop || theirs.live('bots', b.id) || !taken.has(norm(b.name))) continue;
    renames[b.id] = apart(b.name, NAME_MAX, ar, taken);
  }

  const same: Tidy['same'] = [];
  const vault: Tidy['vault'] = [];
  const logins: Tidy['logins'] = [];
  const people: NonNullable<Tidy['people']> = [];
  for (const spec of sync.specs().secrets) {
    const there = theirRecords(sync, theirs, spec.c);
    const all = spec.source.read().filter((r) => !r.id.startsWith(COPY));
    const called = new Set([...there, ...all].map((x) => norm(text(x.fields.name))));
    const envs = new Set([...there, ...all].map((x) => text(x.fields.envName)));
    for (const r of all) {
      if (spec.mine?.(r)) continue;
      if (spec.c === 'agentKeys') {
        const other = there.find((x) => x.id === r.id);
        const vars = other ? Object.keys(r.fields).filter((v) => !(v in other.fields)) : [];
        if (vars.length) logins.push({ id: r.id, vars });
        continue;
      }
      if (CHANNELS.has(spec.c)) {
        const other = there.find((x) => x.id === r.id) ?? twinOf(spec, r, there);
        const more = other ? others(mayWrite(other.fields), mayWrite(r.fields)) : [];
        if (other && more.length) people.push([spec.c, other.id, more]);
      }
      if (theirs.colls.get(spec.c)?.has(r.id)) continue;
      const twin = twinOf(spec, r, there);
      if (spec.c === 'vault') {
        // the same key under the same variable (or the very same item) is one; anything else by that name is another
        const key = (x: Record<string, unknown>) => JSON.stringify([record(x.secrets).key ?? null, x.notes ?? null]);
        if (twin && !r.locked?.length && (r.fields.kind !== 'apiKey' || key(r.fields) === key(twin.fields))) same.push([spec.c, r.id, twin.id]);
        else if (twin || there.some((x) => x.fields.kind === r.fields.kind && norm(text(x.fields.name)) === norm(text(r.fields.name)))) {
          const env = twin && r.fields.kind === 'apiKey' ? apartEnv(text(r.fields.envName), envs) : undefined;
          vault.push({ id: r.id, name: apart(text(r.fields.name), ITEM_MAX, ar, called), ...(env ? { env } : {}) });
        }
      } else if (twin) {
        const beside = spec.c === 'connectors' && otherSecrets(r, twin.fields);
        same.push(beside ? [spec.c, r.id, twin.id, apart(text(r.fields.name), CONNECTOR_MAX, ar, called)] : [spec.c, r.id, twin.id]);
      }
    }
  }
  const said = store.settings.get().globalInstructions;
  const elsewhere = sync.read(theirs, 'settings', 'settings')?.globalInstructions;

  const theirRoutines = theirs.records('routines') as unknown as Routine[];
  const when = (r: Routine) => JSON.stringify([r.prompt, r.schedule, r.once ?? null, r.timeZone ?? null]);
  const off = store.routines.get().filter((r) => {
    if (!r.enabled || theirs.live('routines', r.id)) return false;
    const name = norm(mine.find((b) => b.id === r.botId)?.name ?? '');
    const to = new Set(manager && r.botId === manager.from ? [manager.to] : cloud.filter((b) => norm(b.name) === name).map((b) => b.id));
    return theirRoutines.some((x) => x.enabled && to.has(x.botId) && when(x) === when(r));
  }).map((r) => r.id);

  const answers: Record<string, string> = {};
  for (const k of theirs.keys('channels')) if (!sync.read(theirs, 'channels', k)!.botId && cloud[0]) answers[k] = cloud[0].id;

  return {
    names: renames, ...(drop ? { drop } : {}), ...(manager ? { manager } : {}),
    order: cloud.map((b) => b.id), same, vault, logins, off, answers, library: store.libraryFolders.get(), ...(people.length ? { people } : {}),
    ...(said && typeof elsewhere === 'string' && said !== elsewhere ? { instructions: said } : {}),
  };
}

/* ------------------------------------------------------------------------------------- values that would be written over */

/** The computer's secrets in `r` that theirs, `other`, has another value for: [field, what it is called, value]. */
function differing(c: string, r: SecretRecord, other: There): [string, string, string][] {
  const [mine, theirs] = [r.fields, other.fields];
  const each = (a: unknown, b: unknown, label: (k: string) => string, skip: string[] = []): [string, string, string][] => Object.entries(record(a))
    .filter(([k, v]) => !skip.includes(k) && typeof v === 'string' && !!v && record(b)[k] !== v)
    .map(([k, v]) => [k, label(k), v as string]);
  const one = (field: string, a: unknown, b: unknown, label: string): [string, string, string][] => (typeof a === 'string' && a && a !== b ? [[field, label, a]] : []);
  // a sign-in of the same account is the same one, whatever its tokens
  const signIn = (field: string, a: unknown, b: unknown, label: string): [string, string, string][] => {
    const [x, y] = [record(a), record(b)];
    if (x.account && x.account === y.account) return [];
    const token = (z: Record<string, unknown>) => z.refreshToken ?? z.accessToken;
    return one(field, token(x), token(y), label);
  };
  switch (c) {
    // (another id's item by the same name is renamed, whole: planBoth)
    case 'vault': return r.id === other.id ? each(mine.secrets, theirs.secrets, () => text(mine.name)) : [];
    case 'agentKeys': return each(mine, theirs, (k) => k);
    case 'passwordManagers': return one('token', mine.token, theirs.token, r.id === 'onepassword' ? '1Password token' : 'Bitwarden token');
    case 'channels': return one('token', mine.token, theirs.token, 'Telegram token');
    case 'messengers': return each(mine.tokens, theirs.tokens, (k) => `${text(mine.kind)} ${k}`, ['cursor', 'refresh']);
    case 'chatChannels': return each(mine.credentials, theirs.credentials, (k) => `${text(mine.platform)} ${k}`);
    case 'endpoints': return one('apiKey', mine.apiKey, theirs.apiKey, `${text(mine.name)} key`);
    case 'apps': return r.id === 'composio' ? signIn('auth', mine.auth, theirs.auth, 'Apps sign-in')
      : signIn('tokens', { ...record(mine.tokens), account: mine.account }, { ...record(theirs.tokens), account: theirs.account }, `${r.id.replace(/^direct:/, '')} sign-in`);
    default: return [];
  }
}

/**
 * Before the cloud computer's log is taken in: each value of this computer's that theirs would write over, or leave
 * out, goes into the computer's Vault as a key of its own, where nothing uses it. Sealed like the rest of the Vault.
 * An item is named after what it is a copy of, so doing this again finds it.
 */
export function keepValues(ctx: CoreCtx, sync: SyncOps, theirs: OpState, plan: Tidy): { from: string; to: string }[] {
  const specs = sync.specs().secrets;
  const vault = specs.find((x) => x.c === 'vault');
  if (!vault) return [];
  const ar = arabic(ctx);
  const kept = theirRecords(sync, theirs, 'vault');
  const called = new Set([...kept.map((x) => norm(text(x.fields.name))), ...vault.source.read().map((x) => norm(text(x.fields.name))), ...plan.vault.map((x) => norm(x.name))]);
  const envs = new Set([...kept.map((x) => text(x.fields.envName)), ...vault.source.read().map((x) => text(x.fields.envName)), ...plan.vault.map((x) => x.env ?? '')]);
  const out: { from: string; to: string }[] = [];
  const keep = (of: string, label: string, value: string) => {
    const base = `${COPY}${createHash('sha256').update(of).digest('hex').slice(0, 16)}`;
    const all = vault.source.read();
    for (let n = 1; ; n++) {
      const id = n === 1 ? base : `${base}_${n}`;
      const had = all.find((x) => x.id === id);
      if (had) {
        if (record(had.fields.secrets).key !== value) continue;
        out.push({ from: label, to: text(had.fields.name) });
        return;
      }
      const name = apart(label, ITEM_MAX, ar, called);
      const now = Date.now();
      vault.source.write([...all, { id, fields: { kind: 'apiKey', name, envName: apartEnv(label, envs), secrets: { key: value }, createdAt: now, updatedAt: now } }], new Set([id]));
      vault.source.onWrite?.();
      out.push({ from: label, to: name });
      return;
    }
  };
  for (const spec of specs) {
    const there = theirRecords(sync, theirs, spec.c);
    for (const r of spec.source.read()) {
      if (r.id.startsWith(COPY) || spec.mine?.(r)) continue;
      const other = there.find((x) => x.id === r.id) ?? twinOf(spec, r, there);
      if (other) for (const [field, label, value] of differing(spec.c, r, other)) keep(`${spec.c}\0${r.id}\0${field}`, label, value);
    }
  }
  return out;
}

/** What the person may notice of it, by name (`SyncStatus.merged.changed`): asked before anything is renamed. */
export function changedBy(ctx: CoreCtx, sync: SyncOps, plan: Tidy, keys: { from: string; to: string }[]): NonNullable<SyncStatus['merged']>['changed'] {
  const agents = Object.entries(plan.names).flatMap(([id, to]) => { const b = ctx.s.bots.get(id); return b ? [{ from: b.name, to }] : []; });
  const routines = ctx.store.routines.get().filter((r) => plan.off.includes(r.id)).map((r) => r.name);
  const specs = sync.specs().secrets;
  const was = (c: string, id: string) => text(specs.find((x) => x.c === c)?.source.read().find((r) => r.id === id)?.fields.name);
  const all = [
    ...plan.vault.map((v) => ({ from: was('vault', v.id), to: v.name })),
    ...plan.same.flatMap(([c, id, , to]) => (to ? [{ from: was(c, id), to }] : [])),
    ...keys,
  ];
  const changed = {
    ...(agents.length ? { agents: agents.slice(0, 200) } : {}), ...(routines.length ? { routines: routines.slice(0, 200) } : {}),
    ...(all.length ? { keys: all.slice(0, 200) } : {}),
  };
  return Object.keys(changed).length ? changed : undefined;
}

/** What two people's hands may both have changed (a note, a workflow's board) under one id: the computer's is kept beside. */
export function keepBeside(sync: SyncOps, theirs: OpState): void {
  for (const spec of sync.specs().data) {
    if (!spec.both) continue;
    for (const k of theirs.keys(spec.c)) {
      const here = sync.read(sync.state, spec.c, k)?.[spec.both.f];
      const there = sync.read(theirs, spec.c, k)?.[spec.both.f];
      if (here !== undefined && there !== undefined && JSON.stringify(here) !== JSON.stringify(there)) spec.both.keep(k, here);
    }
  }
}

/* ------------------------------------------------------------------------------------------------------- the doing */

/** `theirs` as it is, with the lines of `mine` it doesn't say under a heading of their own. */
export function memoryWith(theirs: string, mine: string, heading: string): string {
  const said = (l: string) => (/^\s*(?:[-*+]|\d+[.)])\s+/.test(l) ? `e:${entryKey(l)}` : l.trim());
  const has = new Set(theirs.split('\n').map(said));
  const more = mine.split('\n').filter((l) => l.trim() && !has.has(said(l)) && (/^##+\s/.test(l) || !memoryIsEmpty(l)));
  if (!more.some((l) => !memoryIsEmpty(l))) return theirs;
  return `${theirs.trimEnd()}\n\n## ${heading}\n\n${more.join('\n')}\n`;
}

const hashFile = (abs: string): string => createHash('sha256').update(readFileSync(abs)).digest('hex');

/** The computer's manager's files into the one that stays; one it has another of under the same path goes beside it. */
function bringFiles(sync: SyncOps, from: Bot, to: Bot, ar: boolean): void {
  const there = sync.state.live('folder', to.id);
  for (const [rel, f] of sync.folderFiles(from.workspace)) {
    const path = posix.parse(rel);
    for (let n = 1; ; n++) {
      const at = n === 1 ? rel : posix.join(path.dir, `${path.name} ${fromComputer(ar, n - 1)}${path.ext}`);
      const dest = join(to.workspace, ...at.split('/'));
      // what the other copy has there, maybe still on its way, and what is on this disk
      const said = there?.get(at) as FolderFile | undefined;
      const here = existsSync(dest) ? { size: statSync(dest).size, sha256: f.sha256 ? hashFile(dest) : undefined } : undefined;
      const other = (x: { size: number; sha256?: string } | undefined) => !!x && (x.sha256 !== f.sha256 || x.size !== f.size);
      if (other(said) || other(here)) continue;
      if (!here && !said) {
        mkdirSync(dirname(dest), { recursive: true });
        // through a file beside it: a file cut short would be taken for another one
        copyFileSync(join(from.workspace, ...rel.split('/')), `${dest}.sync.tmp`);
        renameSync(`${dest}.sync.tmp`, dest);
      }
      break;
    }
  }
  sync.scanAgent(to);
}

/** Every record that names one of `ids` now names the one that stands for it. */
function remap(ctx: CoreCtx, sync: SyncOps, ids: Record<string, string>, changes: SyncChange[]): void {
  const { store, s } = ctx;
  const has = (v: unknown) => Object.keys(ids).some((id) => names(v, id));
  const list = <T>(file: JsonFile<T[]>, c: string, key: (x: T) => string) => {
    const all = file.get();
    if (has(all)) file.set(all.map((x) => { if (!has(x)) return x; changes.push({ c, k: key(x) }); return renamed(x, ids); }));
  };
  list(store.routines, 'routines', (r) => r.id);
  list(store.routineRuns, 'routineRuns', (r) => `${r.routineId}:${r.at}`);
  list(store.groups, 'groups', (g) => g.id);
  list(store.files, 'files', (f) => f.id);
  if (has(store.settings.get())) { store.settings.set(renamed(store.settings.get(), ids)); changes.push({ c: 'settings', k: 'settings' }); }

  for (const t of store.threads.list()) {
    const messages = store.threads.getMessages(t.id);
    let said = false;
    for (let i = 0; i < messages.length; i++) if (has(messages[i])) { messages[i] = renamed(messages[i]!, ids); said = true; }
    if (has(t)) {
      const next = renamed(t, ids);
      // the chat goes on in the agent's folder, in a session of its own: the one it had was the other agent's
      if (next.botId !== t.botId) { next.cwd = s.bots.get(next.botId)?.workspace ?? next.cwd; delete next.acpSessionId; }
      store.threads.put(next);
      changes.push({ c: 'threads', k: t.id });
      said = true;
    }
    if (said) store.threads.flushThread(t.id);
  }

  const { secrets, data } = sync.specs();
  for (const { c, source } of data) {
    const all = source.read();
    const out = new Map<string, DataRecord | undefined>();
    for (const [k, r] of all) {
      // a key made of ids (`bot:<id>`, `<agent>/<file>`)
      const key = k.split(/([/:])/).map((p) => (Object.hasOwn(ids, p) ? ids[p] : p)).join('');
      if (key !== k) {
        out.set(k, undefined);
        // the one that stays has its own already (its settings): that one is kept
        if (!all.has(key)) out.set(key, renamed(r, ids));
      } else if (has(r)) out.set(k, renamed(r, ids));
    }
    sync.bring(c, out);
  }
  for (const { source } of secrets) {
    const all = source.read();
    const changed = new Set(all.filter((r) => has(r.fields)).map((r) => r.id));
    if (!changed.size) continue;
    source.write(all.map((r): SecretRecord => (changed.has(r.id) ? { ...r, fields: renamed(r.fields, ids) } : r)), changed);
    source.onWrite?.();
  }
}

/** Does what `planBoth` noted, once the cloud computer's records are in this computer's store. */
export function tidyBoth(ctx: CoreCtx, sync: SyncOps, plan: Tidy): SyncChange[] {
  const { store, s } = ctx;
  const changes: SyncChange[] = [];
  const ar = arabic(ctx);
  const gone = (id: string) => {
    store.bots.set(store.bots.get().filter((b) => b.id !== id));
    changes.push({ c: 'bots', k: id, gone: true });
  };

  if (plan.drop && s.bots.get(plan.drop)) {
    for (const t of store.threads.list()) if (t.botId === plan.drop) { store.threads.delete(t.id); changes.push({ c: 'threads', k: t.id, gone: true }); }
    gone(plan.drop); // (its folder holds nothing of the person's: it stays)
  }

  for (const [id, name] of Object.entries(plan.names)) {
    const bot = s.bots.get(id);
    if (bot && bot.name !== name) s.bots.update(id, { name });
  }

  // another of theirs goes by the same name: the computer's takes its own
  const vault = sync.specs().secrets.find((x) => x.c === 'vault');
  const all0 = vault?.source.read() ?? [];
  const renamedItems = new Set(plan.vault.filter((v) => all0.some((r) => r.id === v.id && (r.fields.name !== v.name || (!!v.env && r.fields.envName !== v.env)))).map((v) => v.id));
  if (vault && renamedItems.size) {
    vault.source.write(all0.map((r): SecretRecord => {
      const to = renamedItems.has(r.id) ? plan.vault.find((v) => v.id === r.id)! : undefined;
      return to ? { ...r, fields: { ...r.fields, name: to.name, ...(to.env ? { envName: to.env } : {}) } } : r;
    }), renamedItems);
    vault.source.onWrite?.();
  }

  // a provider's sign-in is the cloud computer's alone: what only the computer's had is in the Vault
  const keys = sync.specs().secrets.find((x) => x.c === 'agentKeys');
  for (const { id, vars } of plan.logins) {
    const records = keys?.source.read() ?? [];
    const had = records.find((r) => r.id === id);
    if (!keys || !had || !vars.some((v) => v in had.fields)) continue;
    const fields = Object.fromEntries(Object.entries(had.fields).filter(([v]) => !vars.includes(v)));
    keys.source.write(records.map((r) => (r.id === id ? { id, fields } : r)), new Set([id]));
    keys.source.onWrite?.();
  }

  // entered twice: the cloud computer's stays, and what named the computer's names it
  for (const [c, ours, theirs, beside] of plan.same) {
    const spec = sync.specs().secrets.find((x) => x.c === c);
    const was = spec?.source.read().find((r) => r.id === ours);
    if (!spec || !was) continue;
    // referred to before it goes: cut in between, it is found again. (A channel's old chats are its own agent's: they
    // aren't the other channel's.)
    if (CHANNELS.has(c)) changes.push({ c, k: ours, gone: true });
    else remap(ctx, sync, { [ours]: theirs }, changes);
    // what may use it may still
    const agents = (kept: unknown) => (kept === 'all' || was.fields.bots === 'all' ? 'all' : [...new Set([...(kept as string[]), ...((was.fields.bots ?? []) as string[])])]);
    const next = spec.source.read().filter((r) => beside || r.id !== ours).map((r) => {
      if (r.id === ours) return { ...r, fields: { ...r.fields, name: beside, bots: [] } };
      return r.id === theirs && r.fields.bots !== undefined ? { ...r, fields: { ...r.fields, bots: agents(r.fields.bots) } } : r;
    });
    spec.source.write(next, new Set([ours, theirs]));
    spec.source.onWrite?.();
  }

  for (const [c, id, more] of plan.people ?? []) {
    const spec = sync.specs().secrets.find((x) => x.c === c);
    const records = spec?.source.read() ?? [];
    const had = records.find((r) => r.id === id);
    const add = had ? others(mayWrite(had.fields), more) : [];
    if (!spec || !had || !add.length) continue;
    const f = Array.isArray(had.fields.allowed) || typeof add[0] !== 'string' ? 'allowed' : 'allowedUsers';
    spec.source.write(records.map((r): SecretRecord => (r.id === id ? { ...r, fields: { ...r.fields, [f]: [...mayWrite(r.fields), ...add] } } : r)), new Set([id]));
    spec.source.onWrite?.();
  }

  const to = plan.manager && s.bots.get(plan.manager.to);
  if (plan.manager && to) {
    const from = s.bots.get(plan.manager.from);
    if (from) {
      const memory = s.bots.getMemory(to.id).memory;
      const joined = memoryWith(memory, s.bots.getMemory(from.id).memory, ar ? 'من جهازك' : 'From your computer');
      if (joined !== memory) s.bots.setMemory(to.id, joined);
      bringFiles(sync, from, to, ar);
      // instructions the person changed here aren't lost either
      const kept = join(to.workspace, ar ? `التعليمات ${fromComputer(ar)}.md` : `Instructions ${fromComputer(ar)}.md`);
      if (from.instructions && from.instructions !== to.instructions && !existsSync(kept)) { writeFileAtomic(kept, from.instructions); sync.scanAgent(to); }
    }
    // (also once it is gone: a stop may have left records naming it)
    remap(ctx, sync, { [plan.manager.from]: to.id }, changes);
    if (from) gone(from.id); // (its folder stays where it is, with whatever in it doesn't sync)
    sync.setOfficeManager(to.id);
  }

  // the Library's folders of both
  const now = store.libraryFolders.get();
  const mine = plan.manager ? renamed(plan.library, { [plan.manager.from]: plan.manager.to }) : plan.library;
  const folders = mine.folders.filter((f) => !now.folders.some((x) => x.id === f.id));
  const placed = Object.entries(mine.placed).filter(([k]) => !Object.hasOwn(now.placed, k));
  if (folders.length || placed.length) {
    store.libraryFolders.set({ ...now, rev: Math.max(now.rev, mine.rev) + 1, folders: [...now.folders, ...folders], placed: { ...now.placed, ...Object.fromEntries(placed) } });
    changes.push({ c: 'libraryFolders', k: 'library' });
  }

  // the instructions for every agent of both (where there is no room for both, the computer's are a file)
  const mineSaid = plan.instructions;
  const now0 = store.settings.get().globalInstructions;
  if (mineSaid && !now0.includes(mineSaid)) {
    const joined = now0 ? `${now0}\n\n## ${ar ? 'من جهازك' : 'From your computer'}\n\n${mineSaid}` : mineSaid;
    const first = (to ?? store.bots.get()[0])?.workspace;
    if (joined.length <= GLOBAL_INSTRUCTIONS_MAX) {
      store.settings.update((v) => ({ ...v, globalInstructions: joined }));
      changes.push({ c: 'settings', k: 'settings' });
    } else if (first) {
      writeFileAtomic(join(first, ar ? `تعليمات كل الوكلاء ${fromComputer(ar)}.md` : `Instructions for all agents ${fromComputer(ar)}.md`), mineSaid);
    }
  }

  // the cloud computer's agents first and as they were: "the first agent" there is still the same one
  const all = store.bots.get();
  const order = new Map(plan.order.map((id, i) => [id, i]));
  const sorted = [...all].sort((a, b) => (order.get(a.id) ?? order.size) - (order.get(b.id) ?? order.size));
  if (sorted.some((b, i) => b !== all[i])) store.bots.set(sorted);
  if (store.channels.get().some((c) => !c.botId && plan.answers[c.id])) {
    store.channels.update((l) => l.map((c) => (!c.botId && plan.answers[c.id] ? { ...c, botId: plan.answers[c.id] } : c)));
  }

  const off = new Set(plan.off);
  if (store.routines.get().some((r) => off.has(r.id) && r.enabled)) {
    store.routines.set(store.routines.get().map((r) => { if (!off.has(r.id) || !r.enabled) return r; changes.push({ c: 'routines', k: r.id }); return { ...r, enabled: false }; }));
  }
  store.flush();
  return changes;
}
