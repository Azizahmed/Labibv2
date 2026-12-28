import { afterEach, describe, expect, it } from 'vitest';
import { existsSync, mkdirSync, mkdtempSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ThreadSchema, type Thread } from '@appubot/protocol';
import type { CoreCtx } from '../context';
import { silentLogger } from '../util';
import { measureAgentSessions, pruneIdleAgentSessions, resolveAgentSessionDirs } from './agentSessions';
import { loadSqlite } from './usageSqlite';

const DAY = 24 * 60 * 60 * 1000;
const dirs: string[] = [];
afterEach(() => { for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true }); });

function makeThread(id: string, acpSessionId: string, ageDays: number, status: Thread['status'] = 'idle'): Thread {
  const at = Date.now() - ageDays * DAY;
  return ThreadSchema.parse({
    id, botId: 'bot_1', title: id, providerId: 'claude-code', acpSessionId, cwd: '/tmp',
    status, createdAt: at, updatedAt: at, lastActiveAt: at,
  });
}

function setup(opts: { cloud?: boolean; threads: Thread[]; liveThreadIds?: string[] }) {
  const root = mkdtempSync(join(tmpdir(), 'labib-sessions-'));
  dirs.push(root);
  const homeDir = join(root, 'home');
  mkdirSync(homeDir, { recursive: true });
  let threads = opts.threads.map((t) => ({ ...t }));
  const live = new Set(opts.liveThreadIds ?? []);
  const ctx = {
    deps: {
      homeDir,
      ...(opts.cloud ? { cloud: { publicUrl: 'https://c.test', controlToken: 't', backendUrl: 'https://b.test', backendToken: 'b', maxLiveSessions: 2 } } : {}),
    },
    paths: { dataDir: join(root, 'data'), filesDir: join(root, 'data', 'files'), logsDir: join(root, 'logs') },
    log: silentLogger,
    store: {
      threads: {
        list: () => threads,
        put: (t: Thread) => { threads = threads.map((x) => (x.id === t.id ? t : x)); },
      },
    },
    s: {
      providers: { list: () => [] },
      chat: { liveThreadIds: () => live },
      threads: {
        update: (id: string, patch: Partial<Thread>, touch = true) => {
          threads = threads.map((x) => (x.id === id ? { ...x, ...patch, updatedAt: touch ? Date.now() : x.updatedAt } : x));
          return threads.find((x) => x.id === id)!;
        },
      },
    },
  } as unknown as CoreCtx;
  return { root, homeDir, ctx, threads: () => threads };
}

// LABIB: an OpenCode account of its own
it('looks in the folder of every OpenCode account', async () => {
  const s = setup({ threads: [] });
  s.ctx.s.providers.list = () => [{ profile: { of: 'opencode', name: 'Work', home: join(s.root, 'work') } }] as never;
  const { opencode } = await resolveAgentSessionDirs(s.ctx);
  expect(opencode).toHaveLength(2);
  expect(opencode[1]).toBe(join(s.root, 'work', 'opencode'));
});

describe('pruneIdleAgentSessions', () => {
  it('on desktop prunes only idle Labib thread sessions and never touches live, recent, or personal non-Labib sessions', async () => {
    const idleClaude = makeThread('thr_idle_claude', 'sess_idle_c', 20);
    const liveClaude = makeThread('thr_live_claude', 'sess_live_c', 30);
    const recentClaude = makeThread('thr_recent_claude', 'sess_recent_c', 3);
    const idleCodex = makeThread('thr_idle_codex', 'sess_idle_x', 20);
    const s = setup({
      cloud: false,
      threads: [idleClaude, liveClaude, recentClaude, idleCodex],
      liveThreadIds: ['thr_live_claude'],
    });

    const claudeDir = join(s.homeDir, '.claude', 'projects', '-proj-a');
    const codexDir = join(s.homeDir, '.codex', 'sessions', '2026', '11');
    mkdirSync(claudeDir, { recursive: true });
    mkdirSync(codexDir, { recursive: true });

    const fIdleC = join(claudeDir, 'sess_idle_c.jsonl');
    const fLiveC = join(claudeDir, 'sess_live_c.jsonl');
    const fRecentC = join(claudeDir, 'sess_recent_c.jsonl');
    const fPersonalC = join(claudeDir, 'personal-cli-session.jsonl');
    const fIdleX = join(codexDir, 'rollout-2026-11-01-sess_idle_x.jsonl');
    const fPersonalX = join(codexDir, 'rollout-2026-11-01-personal-x.jsonl');

    for (const f of [fIdleC, fLiveC, fRecentC, fPersonalC, fIdleX, fPersonalX]) {
      writeFileSync(f, 'x'.repeat(500));
      utimesSync(f, (Date.now() - 40 * DAY) / 1000, (Date.now() - 40 * DAY) / 1000);
    }

    const beforeMeasure = await measureAgentSessions(s.ctx);
    // Desktop measurement counts only Labib's 4 thread sessions (not the 2 personal CLI files)
    expect(beforeMeasure.count).toBe(4);
    expect(beforeMeasure.bytes).toBe(2000);

    const res = await pruneIdleAgentSessions(s.ctx, { days: 14, now: Date.now() });
    expect(res.removedFiles).toBe(2);
    expect(res.freedBytes).toBe(1000);
    expect(res.prunedThreads).toBe(2);

    expect(existsSync(fIdleC)).toBe(false);
    expect(existsSync(fIdleX)).toBe(false);
    expect(existsSync(fLiveC)).toBe(true);
    expect(existsSync(fRecentC)).toBe(true);
    expect(existsSync(fPersonalC)).toBe(true);
    expect(existsSync(fPersonalX)).toBe(true);

    // Cleared acpSessionId on pruned threads without bumping updatedAt
    const afterThreads = s.threads();
    expect(afterThreads.find((t) => t.id === 'thr_idle_claude')?.acpSessionId).toBeUndefined();
    expect(afterThreads.find((t) => t.id === 'thr_idle_claude')?.updatedAt).toBe(idleClaude.updatedAt);
    expect(afterThreads.find((t) => t.id === 'thr_idle_codex')?.acpSessionId).toBeUndefined();
    expect(afterThreads.find((t) => t.id === 'thr_live_claude')?.acpSessionId).toBe('sess_live_c');
    expect(afterThreads.find((t) => t.id === 'thr_recent_claude')?.acpSessionId).toBe('sess_recent_c');
  });

  it('on cloud computers also removes orphaned stale .jsonl files untouched past sessionDays', async () => {
    const s = setup({ cloud: true, threads: [] });
    const claudeDir = join(s.homeDir, '.claude', 'projects', '-cloud');
    mkdirSync(claudeDir, { recursive: true });
    const orphanOld = join(claudeDir, 'orphan_old.jsonl');
    const orphanFresh = join(claudeDir, 'orphan_fresh.jsonl');
    writeFileSync(orphanOld, 'o'.repeat(700));
    writeFileSync(orphanFresh, 'f'.repeat(700));
    utimesSync(orphanOld, (Date.now() - 25 * DAY) / 1000, (Date.now() - 25 * DAY) / 1000);

    const res = await pruneIdleAgentSessions(s.ctx, { days: 14, now: Date.now() });
    expect(res.removedFiles).toBe(1);
    expect(res.freedBytes).toBe(700);
    expect(existsSync(orphanOld)).toBe(false);
    expect(existsSync(orphanFresh)).toBe(true);
  });

  it('prunes idle OpenCode sessions from opencode.db and vacuums cleanly when node:sqlite is available', async () => {
    const sqlite = loadSqlite();
    if (!sqlite) return;
    const idleOc = makeThread('thr_oc_idle', 'oc_sess_old', 20);
    const liveOc = makeThread('thr_oc_live', 'oc_sess_live', 20);
    const s = setup({ cloud: false, threads: [idleOc, liveOc], liveThreadIds: ['thr_oc_live'] });

    const ocDir = join(s.homeDir, '.local', 'share', 'opencode');
    mkdirSync(ocDir, { recursive: true });
    const dbPath = join(ocDir, 'opencode.db');
    const db = new sqlite.DatabaseSync(dbPath);
    db.exec(`
      CREATE TABLE session (id TEXT PRIMARY KEY, directory TEXT, time_created INTEGER, time_updated INTEGER);
      CREATE TABLE message (id TEXT PRIMARY KEY, session_id TEXT, data TEXT, time_created INTEGER);
    `);
    const oldTs = Date.now() - 20 * DAY;
    db.prepare('INSERT INTO session VALUES (?, ?, ?, ?)').run('oc_sess_old', '/tmp', oldTs, oldTs);
    db.prepare('INSERT INTO session VALUES (?, ?, ?, ?)').run('oc_sess_live', '/tmp', oldTs, oldTs);
    db.prepare('INSERT INTO session VALUES (?, ?, ?, ?)').run('oc_sess_other', '/tmp', oldTs, oldTs);
    const bigPayload = 'M'.repeat(40_000);
    for (let i = 0; i < 6; i++) {
      db.prepare('INSERT INTO message VALUES (?, ?, ?, ?)').run(`m_old_${i}`, 'oc_sess_old', bigPayload, oldTs);
    }
    db.prepare('INSERT INTO message VALUES (?, ?, ?, ?)').run('m_live', 'oc_sess_live', 'keep', oldTs);
    db.prepare('INSERT INTO message VALUES (?, ?, ?, ?)').run('m_other', 'oc_sess_other', 'keep', oldTs);
    db.close();

    const res = await pruneIdleAgentSessions(s.ctx, { days: 14, now: Date.now() });
    expect(res.freedBytes).toBeGreaterThan(0);

    const check = new sqlite.DatabaseSync(dbPath, { readOnly: true });
    const remaining = check.prepare('SELECT id FROM session ORDER BY id').all().map((r) => r.id);
    const remainingMsgs = check.prepare('SELECT id FROM message ORDER BY id').all().map((r) => r.id);
    check.close();
    expect(remaining).toEqual(['oc_sess_live', 'oc_sess_other']);
    expect(remainingMsgs).toEqual(['m_live', 'm_other']);
  });

  it('keeps everything when sessionDays is 0', async () => {
    const idle = makeThread('thr_1', 'sess_keep', 100);
    const s = setup({ cloud: true, threads: [idle] });
    const claudeDir = join(s.homeDir, '.claude', 'projects', '-p');
    mkdirSync(claudeDir, { recursive: true });
    const f = join(claudeDir, 'sess_keep.jsonl');
    writeFileSync(f, 'keep');
    utimesSync(f, (Date.now() - 100 * DAY) / 1000, (Date.now() - 100 * DAY) / 1000);

    const res = await pruneIdleAgentSessions(s.ctx, { days: 0, now: Date.now() });
    expect(res).toEqual({ freedBytes: 0, prunedThreads: 0, removedFiles: 0 });
    expect(existsSync(f)).toBe(true);
    expect(s.threads()[0]!.acpSessionId).toBe('sess_keep');
  });
});
