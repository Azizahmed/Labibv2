/**
 * Meetings in the core (`CoreDeps.meetings`, apps/desktop/src/main/core/context.ts `MeetingsHost`).
 * Storage layout per meeting:
 *   `<dataDir>/labib-meetings/<id>/meeting.json`       (metadata, atomic 0o600 write)
 *   `<dataDir>/labib-meetings/<id>/transcript.jsonl`   (append-only JSON lines, 0o600)
 * Removed meetings move to `<dataDir>/labib-meetings/.trash/<id>.<ts>`.
 */
import { appendFileSync, chmodSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { MeetingSchema, MeetingSegmentSchema, type Meeting, type MeetingSegment, type MethodParams, type MethodResult } from '@appubot/protocol';
import { MeetingBook } from './book';
import { MEETING_ID_RE } from './format';
import { MeetingError, PERSON_VIAS, type MeetingViewer } from './rules';

export const MEETINGS_DIR = 'labib-meetings';

export interface MeetingCaller {
  role: 'owner' | 'full' | 'limited' | 'agent';
  member?: string;
  agent?: { botId: string; threadId: string };
}

export interface MeetingsCore {
  paths: { dataDir: string };
  bus: { emit(event: 'meetings.changed', payload: { at: number; id?: string }): void };
  log: { warn(msg: string, ...a: unknown[]): void };
  s: {
    bots: { get(id: string): { memberId?: string } | undefined };
    threads: { messages(id: string, o?: { before?: number; limit?: number }): { role: string; via?: string }[] };
  };
}

export interface MeetingsHostApi {
  list(p: MethodParams<'meetings.list'>, who: MeetingCaller): MethodResult<'meetings.list'>;
  get(p: MethodParams<'meetings.get'>, who: MeetingCaller): MethodResult<'meetings.get'>;
  start(p: MethodParams<'meetings.start'>, who: MeetingCaller): MethodResult<'meetings.start'>;
  append(p: MethodParams<'meetings.append'>, who: MeetingCaller): MethodResult<'meetings.append'>;
  finish(p: MethodParams<'meetings.finish'>, who: MeetingCaller): MethodResult<'meetings.finish'>;
  update(p: MethodParams<'meetings.update'>, who: MeetingCaller): MethodResult<'meetings.update'>;
  remove(p: MethodParams<'meetings.remove'>, who: MeetingCaller): MethodResult<'meetings.remove'>;
}

export interface MeetingsHostOptions {
  fail: (code: string, message: string) => Error;
  now?: () => number;
}

function writePrivate(file: string, text: string): void {
  const tmp = `${file}.${process.pid}.tmp`;
  writeFileSync(tmp, text, { mode: 0o600 });
  renameSync(tmp, file);
  try { chmodSync(file, 0o600); } catch { /* not every file system keeps modes */ }
}

function readSegments(file: string): MeetingSegment[] {
  if (!existsSync(file)) return [];
  const raw = readFileSync(file, 'utf8');
  const out: MeetingSegment[] = [];
  for (const line of raw.split('\n')) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    try {
      const parsed = MeetingSegmentSchema.safeParse(JSON.parse(trimmed));
      if (parsed.success) out.push(parsed.data);
    } catch { /* ignore truncated trailing line after crash */ }
  }
  return out;
}

export function readMeetings(root: string): Meeting[] {
  if (!existsSync(root)) return [];
  const out: Meeting[] = [];
  for (const name of readdirSync(root)) {
    if (!MEETING_ID_RE.test(name)) continue;
    const folder = join(root, name);
    try {
      if (!statSync(folder).isDirectory()) continue;
      const metaFile = join(folder, 'meeting.json');
      if (!existsSync(metaFile)) continue;
      const meta = JSON.parse(readFileSync(metaFile, 'utf8')) as Record<string, unknown>;
      const segments = readSegments(join(folder, 'transcript.jsonl'));
      const parsed = MeetingSchema.safeParse({ ...meta, id: name, segments });
      if (parsed.success) out.push(parsed.data);
    } catch { /* unreadable meeting skipped so others remain available */ }
  }
  return out;
}

export function createMeetingsHost(core: MeetingsCore, o: MeetingsHostOptions): MeetingsHostApi {
  const root = join(core.paths.dataDir, MEETINGS_DIR);
  const now = o.now ?? Date.now;

  const folderOf = (id: string): string => {
    if (!MEETING_ID_RE.test(id)) throw new MeetingError('invalid_params', `No meeting ${id}.`);
    return join(root, id);
  };

  const persist = (id: string, meeting: Meeting | null, appended?: MeetingSegment[]) => {
    try {
      const folder = folderOf(id);
      if (!meeting) {
        if (existsSync(folder)) {
          const trash = join(root, '.trash');
          mkdirSync(trash, { recursive: true, mode: 0o700 });
          renameSync(folder, join(trash, `${id}.${now()}`));
        }
        return;
      }
      mkdirSync(folder, { recursive: true, mode: 0o700 });
      const { segments: _segments, ...meta } = meeting;
      writePrivate(join(folder, 'meeting.json'), JSON.stringify(meta, null, 2));
      if (appended?.length) {
        const file = join(folder, 'transcript.jsonl');
        const lines = appended.map((s) => JSON.stringify(s)).join('\n') + '\n';
        appendFileSync(file, lines, { mode: 0o600 });
        try { chmodSync(file, 0o600); } catch { /* ignore */ }
      }
    } catch (e) {
      core.log.warn(`meetings: couldn’t keep meeting ${id}: ${e instanceof Error ? e.message : String(e)}`);
    }
  };

  const book = new MeetingBook(readMeetings(root), {
    now,
    onChange: (id, meeting, appended) => {
      persist(id, meeting, appended);
      core.bus.emit('meetings.changed', { at: now(), id });
    },
  });

  const askedByPerson = (threadId: string): boolean => {
    try {
      const last = core.s.threads.messages(threadId, { limit: 30 }).filter((m) => m.role === 'user').at(-1);
      return !!last && PERSON_VIAS.has(last.via ?? 'desktop');
    } catch {
      return false;
    }
  };

  const viewerOf = (who: MeetingCaller): MeetingViewer => {
    if (who.role === 'agent') {
      if (!who.agent) throw o.fail('forbidden', 'No agent session.');
      const { botId, threadId } = who.agent;
      const member = core.s.bots.get(botId)?.memberId;
      return { kind: 'bot', botId, ...(member ? { member } : {}), askedByPerson: () => askedByPerson(threadId) };
    }
    const admin = who.role === 'owner' || (who.role === 'full' && !who.member);
    return { kind: 'person', admin, ...(who.member ? { member: who.member } : {}) };
  };

  const run = <T>(fn: () => T): T => {
    try { return fn(); } catch (e) {
      if (e instanceof MeetingError) throw o.fail(e.code, e.message);
      throw e;
    }
  };

  return {
    list: (p, who) => run(() => book.list(viewerOf(who), { ...(p?.query ? { query: p.query } : {}), ...(p?.botId ? { botId: p.botId } : {}) })),
    get: (p, who) => run(() => book.get(p.id, viewerOf(who))),
    start: (p, who) => run(() => book.start(p ?? {}, viewerOf(who), who.agent ? { threadId: who.agent.threadId } : {})),
    append: (p, who) => run(() => book.append(p.id, p.segments, viewerOf(who))),
    finish: (p, who) => run(() => book.finish(p.id, { ...(p.durationMs !== undefined ? { durationMs: p.durationMs } : {}), ...(p.summary !== undefined ? { summary: p.summary } : {}) }, viewerOf(who))),
    update: (p, who) => run(() => book.update(p.id, p.patch, viewerOf(who))),
    remove: (p, who) => run(() => { book.remove(p.id, viewerOf(who)); return { ok: true as const }; }),
  };
}
