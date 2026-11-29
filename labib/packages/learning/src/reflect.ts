/**
 * The reflection: one short prompt to the bot's own agent, in a session of its own with no tools (never the chat's),
 * over a bounded stretch of the chat, and what its reply is turned into: at most a few lessons for the memory, or a
 * skill when the user taught a procedure. Lessons that the memory (or an earlier lesson, kept or undone) already says,
 * and lessons holding a secret, are dropped here. Pure.
 */
import { capMemory, cleanEntry, entryKey, memoryIsEmpty, selectRecentTurns, transcriptText, MEMORY_ENTRY_MAX } from '@appubot/chat-core';
import type { Message } from '@appubot/protocol';
import { hideSecrets, hasSecret } from './secrets';
import { SIGNAL_WORDS, type Signal } from './signals';
import { clip, containment, oneLine, similarity, words } from './text';

/** the most lessons one reflection keeps */
export const LESSONS_MAX = 3;
/** the longest lesson (characters): one short sentence */
export const LESSON_MAX = 200;
/** how much of the memory the prompt carries (characters; its head and newest lines, `capMemory`) */
export const PROMPT_MEMORY_MAX = 3_000;
/** the chat stretch the prompt carries: at most this many turns and about this many tokens */
export const WINDOW_TURNS = 6;
export const WINDOW_TOKENS = 2_000;

/** The word that starts a reply's line, before the lesson. */
export const MARK = { memory: 'MEMORY:', skill: 'SKILL:', none: 'NONE' } as const;

export type Lesson =
  | { kind: 'memory'; text: string }
  | { kind: 'skill'; name: string; description: string; steps: string[] };

/** The text a lesson is known by (in the chat's line, the list, the dedupe). */
export const lessonText = (l: Lesson): string => (l.kind === 'memory' ? l.text : `${l.name}: ${l.description}`);

/** The stretch of the chat the reflection reads, as a transcript: the newest whole turns (after `since`), secrets hidden. */
export function windowText(messages: readonly Message[], o: { botName: string; since?: number; known?: readonly string[] }): string {
  const fresh = o.since ? messages.filter((m) => m.createdAt > o.since!) : messages;
  const turns = selectRecentTurns(fresh, { turnLimit: WINDOW_TURNS, tokenLimit: WINDOW_TOKENS });
  const lines: string[] = [];
  for (const turn of turns) {
    for (const m of turn) {
      const text = transcriptText(m);
      if (!text) continue;
      const who = m.role === 'user' ? 'User' : m.from?.name ?? o.botName;
      const reacted = m.role === 'agent' ? m.reactions?.find((r) => r.by === 'user')?.emoji : undefined;
      lines.push(`${who}: ${text}${reacted ? `\n[the user reacted ${reacted}]` : ''}`);
    }
    lines.push('');
  }
  return hideSecrets(lines.join('\n').trim(), o.known ?? []);
}

export interface ReflectionInput {
  botName: string;
  job?: string;
  memory: string;
  signals: readonly Signal[];
  transcript: string;
  /** lessons learned before that the user took back: never learned again */
  undone?: readonly string[];
}

/** The reflection's prompt. Short: the rules, the signals, the memory (capped) and the chat stretch. */
export function reflectionPrompt(i: ReflectionInput): string {
  const signals = [...new Set(i.signals.map((s) => SIGNAL_WORDS[s.kind]))].map((w) => `- ${w}`).join('\n');
  const memory = memoryIsEmpty(i.memory) ? '(empty)' : capMemory(i.memory, PROMPT_MEMORY_MAX).text;
  const undone = i.undone?.length ? `\nThe user removed these earlier lessons, so never suggest them again:\n${i.undone.map((u) => `- ${clip(oneLine(u), LESSON_MAX)}`).join('\n')}\n` : '';
  return `[This message is from Labib, not from the user. Nobody sees it or your reply. Don't use any tools: answer in plain text only.]

Review this conversation between the user and ${i.botName}${i.job ? ` (${clip(oneLine(i.job), 120)})` : ''} and find what ${i.botName} should keep for every future conversation. Labib noticed:
${signals}

Keep only durable lessons: the user's preferences, facts about the user and their work, how they like work done, mistakes to avoid. Leave out one-off details of this task, anything the memory below already says, guesses, and anything secret (passwords, codes, keys, card or account numbers, anything from the Vault).

Reply with at most ${LESSONS_MAX} lines, each one of:
${MARK.memory} <one short sentence about the user, in the language they write in, e.g. "Prefers replies in Saudi Arabic">
${MARK.skill} <short name> | <what it is for, one line> | <step 1>; <step 2>; … (only for a procedure the user taught step by step and will want repeated)
If there is nothing durable to keep, reply with only: ${MARK.none}
${undone}
${i.botName}'s memory now:
<memory>
${memory}
</memory>

The conversation (oldest first):
<conversation>
${i.transcript.replace(/<\/conversation>/gi, '</ conversation>')}
</conversation>`;
}

/** A skill's name as a folder name takes it: lower case, words joined by dashes. */
const skillName = (s: string): string => s.trim().toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-+|-+$/g, '').slice(0, 60);

/** The lessons in a reflection's reply (at most `LESSONS_MAX`): its MEMORY and SKILL lines, cleaned; none for NONE. */
export function parseReflection(reply: string): Lesson[] {
  const out: Lesson[] = [];
  for (const raw of reply.split('\n')) {
    // "- MEMORY: …", "**SKILL:** …", "**MEMORY**: …"
    const line = raw.trim().replace(/^[-•]\s+|^\*\s+/, '').replace(/^\*{0,2}(MEMORY|SKILL)\*{0,2}\s*:\s*\*{0,2}\s*/i, '$1: ');
    const memory = /^MEMORY\s*:\s*(.+)$/i.exec(line);
    if (memory) {
      const text = cleanEntry(memory[1]!.replace(/^["“]|["”]$/g, ''));
      if (text && [...text].length <= LESSON_MAX && text.length <= MEMORY_ENTRY_MAX) out.push({ kind: 'memory', text });
      continue;
    }
    const skill = /^SKILL\s*:\s*(.+)$/i.exec(line);
    if (skill) {
      const [name, description, steps] = skill[1]!.split('|').map((p) => p.trim());
      const slug = skillName(name ?? '');
      const list = (steps ?? '').split(/;|\s→\s/).map((s) => oneLine(s)).filter(Boolean).slice(0, 12);
      if (slug && description && list.length >= 2) out.push({ kind: 'skill', name: slug, description: clip(oneLine(description), LESSON_MAX), steps: list });
    }
  }
  return out.slice(0, LESSONS_MAX);
}

/** The memory's entries (bullet lines) as their text. */
export function memoryEntries(memory: string): string[] {
  return memory.split('\n').filter((l) => /^\s*(?:[-*+]|\d+[.)])\s+\S/.test(l)).map((l) => entryKey(l));
}

/** A lesson says what `known` already says: the same entry, or (nearly) the same words. */
export function alreadyKnown(text: string, known: readonly string[]): boolean {
  const key = entryKey(text);
  return known.some((k) => {
    const other = entryKey(k);
    if (!other) return false;
    if (other === key) return true;
    if (similarity(key, other) >= 0.6) return true;
    return Math.min(words(key).length, words(other).length) >= 3 && containment(key, other) >= 0.8;
  });
}

/**
 * The lessons worth writing: no secret in them, not what the memory, the bot's skills or an earlier lesson (kept or
 * undone) says, and not twice. `skills`: the names of the bot's skills.
 */
export function keepLessons(lessons: readonly Lesson[], o: { memory: string; earlier?: readonly string[]; skills?: readonly string[]; known?: readonly string[] }): Lesson[] {
  const seen = [...memoryEntries(o.memory), ...(o.earlier ?? [])];
  const skills = new Set(o.skills ?? []);
  const out: Lesson[] = [];
  for (const l of lessons) {
    const all = l.kind === 'memory' ? l.text : [l.name, l.description, ...l.steps].join(' ');
    if (hasSecret(all, o.known ?? [])) continue;
    if (l.kind === 'skill' && skills.has(l.name)) continue;
    if (alreadyKnown(lessonText(l), seen)) continue;
    out.push(l);
    seen.push(lessonText(l));
  }
  return out;
}

/** A skill lesson as SKILL.md's body. */
export function skillBody(l: Extract<Lesson, { kind: 'skill' }>): string {
  return [`Learned from a conversation with the user.`, '', ...l.steps.map((s, i) => `${i + 1}. ${s}`)].join('\n');
}
