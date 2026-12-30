/**
 * The meeting book: every meeting of one workspace, and the only place they change. Pure (no disk): `host.ts` persists
 * metadata + append-only JSONL segments; `preview.ts` runs the exact same book in memory.
 */
import type { Meeting, MeetingSegment, MeetingStartInput, MeetingSummary, MeetingUpdatePatch } from '@appubot/protocol';
import { foldSearchText, searchTerms, summarizeMeeting } from './format';
import { canSee, checkAppend, checkChange, checkFinish, checkRemove, checkStart, MeetingError, type MeetingViewer } from './rules';

export interface MeetingBookOptions {
  now?: () => number;
  newId?: () => string;
  /** Called whenever a meeting is created/changed/removed; `appended` is set on `append` so the host appends JSONL lines. */
  onChange?: (id: string, meeting: Meeting | null, appended?: MeetingSegment[]) => void;
}

let seq = 0;
const defaultId = (): string => `mtg_${Date.now().toString(36)}${(seq++).toString(36)}${Math.random().toString(36).slice(2, 6)}`;

function matchesQuery(m: Meeting, terms: string[]): boolean {
  if (!terms.length) return true;
  const hay = foldSearchText([m.title, m.summary ?? '', ...m.segments.map((s) => `${s.speakerName ?? ''} ${s.text}`)].join(' '));
  return terms.every((t) => hay.includes(t));
}

export class MeetingBook {
  private readonly items = new Map<string, Meeting>();
  private readonly now: () => number;
  private readonly newId: () => string;

  constructor(items: Meeting[] = [], private readonly o: MeetingBookOptions = {}) {
    for (const m of items) this.items.set(m.id, m);
    this.now = o.now ?? Date.now;
    this.newId = o.newId ?? defaultId;
  }

  all(): Meeting[] { return [...this.items.values()]; }

  get(id: string, v: MeetingViewer): Meeting {
    const m = this.items.get(id);
    if (!m || !canSee(m, v)) throw new MeetingError('not_found', `No meeting ${id}.`);
    return m;
  }

  list(v: MeetingViewer, o: { query?: string; botId?: string } = {}): { items: MeetingSummary[] } {
    const terms = searchTerms(o.query ?? '');
    const hits = this.all()
      .filter((m) => canSee(m, v))
      .filter((m) => !o.botId || m.botId === o.botId)
      .filter((m) => matchesQuery(m, terms));
    hits.sort((a, b) => (a.status === 'live' ? -1 : 0) - (b.status === 'live' ? -1 : 0) || b.startedAt - a.startedAt);
    return { items: hits.map(summarizeMeeting) };
  }

  start(input: MeetingStartInput, v: MeetingViewer, from: { threadId?: string } = {}): Meeting {
    checkStart(input, v);
    const now = this.now();
    const ended = !!input.ended || input.mode === 'composio';
    const segments = input.segments ?? [];
    const durationMs = input.durationMs ?? (segments.length ? Math.max(...segments.map((s) => s.atMs)) : 0);
    const meeting: Meeting = {
      id: this.newId(),
      title: (input.title ?? '').trim(),
      mode: input.mode ?? 'online',
      status: ended ? 'ended' : 'live',
      language: input.language ?? 'auto',
      // A bot's import is always attributed to itself and its chat; never trusts a spoofed botId
      ...(v.kind === 'bot' ? { botId: v.botId } : input.botId ? { botId: input.botId } : {}),
      ...(v.kind === 'bot' ? (from.threadId ? { threadId: from.threadId } : {}) : input.threadId ? { threadId: input.threadId } : {}),
      ...(input.summary ? { summary: input.summary } : {}),
      ...(v.member ? { owner: v.member } : {}),
      shared: v.kind === 'person' ? !!input.shared : false,
      taskIds: [],
      startedAt: now,
      ...(ended ? { endedAt: now } : {}),
      durationMs,
      segments: [...segments],
      createdAt: now,
      updatedAt: now,
    };
    this.items.set(meeting.id, meeting);
    this.o.onChange?.(meeting.id, meeting, segments.length ? segments : undefined);
    return meeting;
  }

  append(id: string, incoming: MeetingSegment[], v: MeetingViewer): { count: number; updatedAt: number } {
    const before = this.items.get(id);
    if (!before) throw new MeetingError('not_found', `No meeting ${id}.`);
    checkAppend(before, v);
    const seen = new Set(before.segments.map((s) => s.id));
    const added = incoming.filter((s) => !seen.has(s.id));
    if (!added.length) return { count: before.segments.length, updatedAt: before.updatedAt };
    const nextSegments = [...before.segments, ...added];
    const maxAt = added.reduce((mx, s) => Math.max(mx, s.atMs), before.durationMs);
    const updatedAt = Math.max(this.now(), before.updatedAt + 1);
    const next: Meeting = { ...before, segments: nextSegments, durationMs: maxAt, updatedAt };
    this.items.set(id, next);
    this.o.onChange?.(id, next, added);
    return { count: nextSegments.length, updatedAt };
  }

  finish(id: string, o: { durationMs?: number; summary?: string }, v: MeetingViewer): Meeting {
    const before = this.items.get(id);
    if (!before) throw new MeetingError('not_found', `No meeting ${id}.`);
    checkFinish(before, v);
    const now = this.now();
    const durationMs = Math.max(before.durationMs, o.durationMs ?? (before.endedAt ? before.durationMs : now - before.startedAt));
    const next: Meeting = {
      ...before,
      status: 'ended',
      endedAt: before.endedAt ?? now,
      durationMs: Math.max(0, Math.round(durationMs)),
      ...(o.summary !== undefined ? { summary: o.summary } : {}),
      updatedAt: Math.max(now, before.updatedAt + 1),
    };
    this.items.set(id, next);
    this.o.onChange?.(id, next);
    return next;
  }

  update(id: string, patch: MeetingUpdatePatch, v: MeetingViewer): Meeting {
    const before = this.items.get(id);
    if (!before) throw new MeetingError('not_found', `No meeting ${id}.`);
    checkChange(before, patch, v);
    const next: Meeting = { ...before };
    if (patch.title !== undefined) next.title = patch.title.trim();
    if (patch.botId !== undefined) { if (patch.botId === null) delete next.botId; else next.botId = patch.botId; }
    if (patch.threadId !== undefined) { if (patch.threadId === null) delete next.threadId; else next.threadId = patch.threadId; }
    if (patch.noteId !== undefined) { if (patch.noteId === null) delete next.noteId; else next.noteId = patch.noteId; }
    if (patch.taskIds !== undefined) next.taskIds = [...new Set(patch.taskIds)];
    if (patch.summary !== undefined) next.summary = patch.summary;
    if (patch.shared !== undefined) next.shared = patch.shared;
    next.updatedAt = Math.max(this.now(), before.updatedAt + 1);
    this.items.set(id, next);
    this.o.onChange?.(id, next);
    return next;
  }

  remove(id: string, v: MeetingViewer): void {
    const before = this.items.get(id);
    if (!before) throw new MeetingError('not_found', `No meeting ${id}.`);
    checkRemove(before, v);
    this.items.delete(id);
    this.o.onChange?.(id, null);
  }
}
