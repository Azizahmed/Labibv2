/**
 * A note on disk: a plain Markdown file, `<id>.md`, whose header (between two `---` lines) holds what the list needs,
 * one `key: value` a line with each value written as JSON (which is YAML too, so other Markdown apps read it). Pure.
 * A `.md` file dropped in the folder without a header reads as a note too: its name is its id, its first line its title.
 */
import { NoteSchema, type Note } from '@appubot/protocol';
import { titleFrom } from './text';

/** a note's id as a file name may hold it */
export const NOTE_ID_RE = /^[A-Za-z0-9_-]{1,80}$/;

const KEYS = ['id', 'title', 'tags', 'owner', 'shared', 'pinned', 'source', 'created', 'updated'] as const;

export function formatNote(n: Note): string {
  const head: Record<(typeof KEYS)[number], unknown> = {
    id: n.id, title: n.title, tags: n.tags, owner: n.owner, shared: n.shared, pinned: n.pinned, source: n.source, created: n.createdAt, updated: n.updatedAt,
  };
  const lines = KEYS.filter((k) => head[k] !== undefined).map((k) => `${k}: ${JSON.stringify(head[k])}`);
  return `---\n${lines.join('\n')}\n---\n${n.body}`;
}

/**
 * The note a file holds, or null when it can't be read as one. `name`: the file's name without `.md`, the id of a
 * file without a header; `mtime`: its last change, the times of a file without them.
 */
export function parseNote(text: string, name: string, mtime: number): Note | null {
  const t = text.replace(/^﻿/, '').replace(/\r\n/g, '\n');
  let head: Record<string, unknown> = {};
  let body = t;
  if (t.startsWith('---\n')) {
    const end = t.indexOf('\n---', 4);
    if (end >= 0 && (t[end + 4] === '\n' || end + 4 === t.length)) {
      for (const line of t.slice(4, end).split('\n')) {
        const m = /^([A-Za-z_]+):\s*(.*)$/.exec(line);
        if (!m) continue;
        try { head[m[1]!] = JSON.parse(m[2]!); } catch { head[m[1]!] = m[2]; }
      }
      body = t.slice(end + 5);
    } else head = {};
  }
  const id = typeof head.id === 'string' && NOTE_ID_RE.test(head.id) ? head.id : name;
  if (!NOTE_ID_RE.test(id)) return null;
  const r = NoteSchema.safeParse({
    id,
    title: typeof head.title === 'string' ? head.title : titleFrom(body),
    body,
    tags: Array.isArray(head.tags) ? head.tags.filter((x) => typeof x === 'string' && x.trim()) : [],
    ...(typeof head.owner === 'string' && head.owner ? { owner: head.owner } : {}),
    shared: head.shared === true,
    pinned: head.pinned === true,
    source: head.source && typeof head.source === 'object' ? head.source : { kind: 'person' },
    createdAt: typeof head.created === 'number' ? head.created : Math.floor(mtime),
    updatedAt: typeof head.updated === 'number' ? head.updated : Math.floor(mtime),
  });
  return r.success ? r.data : null;
}
