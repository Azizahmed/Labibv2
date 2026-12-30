/**
 * The words of a dictation, from the engine's events to the text in the box. Pure: no window, no engine.
 */
export interface EngineWord { text: string; start: number; end: number; /** written without a space before it */ join?: boolean }
export type EngineEvent =
  | { type: 'commit'; words: EngineWord[] }
  | { type: 'replace'; words: EngineWord[] }
  | { type: 'partial'; open: EngineWord[]; tail: EngineWord[] }
  | { type: 'eou'; at: number; p: number };

export function joinWords(words: readonly EngineWord[]): string {
  let s = '';
  for (const w of words) s += s && !w.join ? ` ${w.text}` : w.text;
  return s.trim();
}

/** What was heard so far: words that no longer change, then the ones the engine may still correct. */
export class Heard {
  private done: EngineWord[] = [];
  private open: EngineWord[] = [];

  /** takes the engine's events; true when the text changed */
  take(events: readonly EngineEvent[]): boolean {
    const before = this.text;
    for (const e of events) {
      if (e.type === 'commit') { this.done.push(...e.words); this.open = []; }
      else if (e.type === 'replace') { this.done = [...e.words]; this.open = []; }
      else if (e.type === 'partial') this.open = [...e.open, ...e.tail];
    }
    return this.text !== before;
  }

  get text(): string { return joinWords([...this.done, ...this.open]); }
}

const count = (s: string): number => (s.match(/[\p{L}\p{N}]+/gu) ?? []).length;

/** the share of the live words the second reading must have, to be the one kept */
export const KEEP_SHARE = 0.9;

/**
 * The text kept at the end. The second reading (the whole recording, with a wider search) is the better one and brings
 * back a sentence's first word where live lost it; but it can lose what follows a pause (TinyASR issue 107), so one
 * that is clearly shorter than what the person saw is not used.
 */
export function finalText(live: string, reread: string | null): string {
  const second = reread?.trim();
  if (!second) return live.trim();
  return count(second) >= count(live) * KEEP_SHARE ? second : live.trim();
}

/** The dictated part of a draft: where it starts, and what was put there last (the space before it with it). */
export interface Placed { draft: string; at: number; put: string }

/** A dictation begins at the end of the draft. */
export const placeAtEnd = (draft: string): Placed => ({ draft, at: draft.length, put: '' });

/**
 * The draft with its dictated part now `next` ('' takes it out). `current` is the box as it is: when something else
 * was put in it meanwhile, the dictated part is found again by its words and the rest is kept. Null when those words
 * are not there any more: nothing is written over what took their place.
 */
export function placeNext(placed: Placed, current: string, next: string): Placed | null {
  let at = placed.at;
  if (current !== placed.draft) {
    at = placed.put ? current.lastIndexOf(placed.put) : current.length;
    if (at < 0) return null;
  }
  const head = current.slice(0, at);
  const put = next ? `${head && !/\s$/.test(head) ? ' ' : ''}${next}` : '';
  return { draft: head + put + current.slice(at + placed.put.length), at, put };
}
