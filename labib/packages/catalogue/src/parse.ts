/**
 * The `@@@` format (Labib (Rust) `labib-store/src/catalogue/format.rs`): an index file listing entry files, and entry
 * files, each a skill, a team or a starter, in English, Arabic or both.
 *
 * A file is a sequence of sections. A line that starts with `@@@ ` begins a section; the first section is the file's
 * header. Field sections hold `key: value` lines; body sections hold text up to the next section line, without its
 * leading and trailing blank lines. Everything read here is data: parsing never runs, fetches or writes anything, and a
 * file that breaks a rule is refused whole, with the line.
 *
 * Ready agents are full templates (2026-12-04; the Rust format has none of this, and every part is optional, so older
 * files read as before). Beside its skills a starter, and each member of a team (`agent N` before each section name),
 * may carry:
 *  - `apps: gmail, jadawel, site:x.com` in its plan section: apps Labib connects, or sites read in the person's own
 *    signed-in browser (at most 8);
 *  - `@@@ <lang> knowledge`: a body, one line per fact or official source (a leading "- " is dropped), seeded into the
 *    agent's memory on hire;
 *  - `@@@ routine N` with `when: daily 07:00 | workdays 07:00 | weekly sun 09:00 | monthly 1 10:00 | every 2h | request`
 *    and `@@@ <lang> routine N` with `name:` and `what:` in each language the entry has: made as the agent's routines
 *    on hire (`request` is shown, never scheduled). Routines are numbered 1, 2, … without gaps.
 */
import { fail } from './errors';
import { checkFace, parseFaceLine, FaceLineError } from './face';
import * as L from './limits';
import { WhenLineError, parseApp, parseWhen, writeApp } from './plan';
import { badChar, byteLen, cpLen, isAlphanumeric, looksSecret, sha256Hex } from './text';
import {
  ANSWER_MODES, ASK_KINDS, ENGINE_HINTS, TEMPERAMENTS, isLang,
  type AgentFace, type AgentPlan, type AnswerMode, type AskKind, type EngineHint, type Entry, type EntryBody,
  type FirstQuestion, type Index, type Lang, type RoomPlan, type RoutineWhen, type RoutineWords, type SkillContent, type SkillFace,
  type Starter, type StarterFace, type Team, type TeamFace, type Temperament,
} from './types';

/* ---------- sections ---------- */

interface Section {
  /** the words after `@@@ ` */
  words: string[];
  /** the section line's number */
  line: number;
  /** the lines that follow, with their numbers */
  lines: { n: number; text: string }[];
}

const nameOf = (s: Section): string => s.words.join(' ');

/** The body: the lines joined, without leading and trailing blank lines. */
function bodyOf(s: Section): string {
  const lines = s.lines.map((l) => l.text);
  const start = lines.findIndex((l) => l.trim() !== '');
  let end = -1;
  for (let i = lines.length - 1; i >= 0; i--) {
    if (lines[i]!.trim() !== '') { end = i; break; }
  }
  return start < 0 || end < 0 ? '' : lines.slice(start, end + 1).join('\n');
}

class Fields {
  constructor(private map: Map<string, { n: number; v: string }>, readonly line: number, private section: string) {}
  get(key: string): { n: number; v: string } | undefined { return this.map.get(key); }
  need(key: string): { n: number; v: string } {
    const f = this.map.get(key);
    if (!f) return fail(this.line, `[${this.section}] needs "${key}"`);
    if (!f.v) return fail(f.n, `"${key}" is empty`);
    return f;
  }
}

/** The `key: value` lines; a key twice, a line without `:` or a key not in `known` is refused. */
function fieldsOf(s: Section, known: readonly string[]): Fields {
  const map = new Map<string, { n: number; v: string }>();
  for (const { n, text } of s.lines) {
    if (text.trim() === '') continue;
    const at = text.indexOf(':');
    if (at < 0) return fail(n, `expected "key: value" in [${nameOf(s)}]`);
    const k = text.slice(0, at).trim();
    if (!known.includes(k)) return fail(n, `unknown key ${JSON.stringify(k)} in [${nameOf(s)}]`);
    if (map.has(k)) return fail(n, `${JSON.stringify(k)} given twice`);
    map.set(k, { n, v: text.slice(at + 1).trim() });
  }
  return new Fields(map, s.line, nameOf(s));
}

function splitSections(input: string, header: string, max: number): Section[] {
  if (byteLen(input) > max) fail(0, `the file is larger than ${max} bytes`);
  const text = input.startsWith('﻿') ? input.slice(1) : input;
  const sections: Section[] = [];
  const rawLines = text.split('\n');
  for (let i = 0; i < rawLines.length; i++) {
    const n = i + 1;
    const raw = rawLines[i]!;
    const line = raw.endsWith('\r') ? raw.slice(0, -1) : raw;
    for (const c of line) {
      if (badChar(c)) fail(n, `a character a catalogue never holds (U+${c.codePointAt(0)!.toString(16).toUpperCase().padStart(4, '0')})`);
    }
    if (line.startsWith('@@@ ')) {
      const words = line.slice(4).split(/\s+/).filter(Boolean);
      if (words.length === 0) fail(n, 'a section line without a name');
      sections.push({ words, line: n, lines: [] });
    } else if (line.startsWith('@@@')) {
      fail(n, 'a line that starts with @@@ is only a section line');
    } else if (sections.length > 0) {
      sections[sections.length - 1]!.lines.push({ n, text: line });
    } else if (line.trim() !== '') {
      fail(n, `the file must start with "@@@ ${header}"`);
    }
  }
  const first = sections[0];
  if (!first) fail(0, `the file must start with "@@@ ${header}"`);
  if (nameOf(first) !== header) fail(first.line, `the file must start with "@@@ ${header}"`);
  return sections;
}

/* ---------- small checks ---------- */

/** An entry's or an index's id: `a-z`, `0-9` and `-`, starting with a letter or digit, at most 40. */
export const idOk = (id: string): boolean => id.length > 0 && id.length <= L.ID_MAX && /^[a-z0-9-]+$/.test(id) && !id.startsWith('-');

function oneLine(n: number, what: string, v: string, max: number): string {
  const t = v.trim();
  if (t === '') return fail(n, `${what} is empty`);
  if (cpLen(t) > max) return fail(n, `${what} is longer than ${max} characters`);
  return t;
}

/** a role line: one line of at most `ROLE_LINE_WORDS` words and `ROLE_LINE_MAX` characters */
function roleLineOf(n: number, v: string): string {
  const t = oneLine(n, 'the role line', v.replace(/\s+/g, ' '), L.ROLE_LINE_MAX);
  if (t.split(' ').length > L.ROLE_LINE_WORDS) fail(n, `the role line is at most ${L.ROLE_LINE_WORDS} words`);
  return t;
}

function versionOf(n: number, v: string): number {
  const x = /^\d+$/.test(v) ? Number(v) : NaN;
  if (!Number.isInteger(x) || x < 1 || x > L.VERSION_MAX) return fail(n, `the version is a whole number from 1 to ${L.VERSION_MAX}`);
  return x;
}

const list = (v: string): string[] => v.split(',').map((s) => s.trim()).filter(Boolean);

function noSecret(n: number, text: string): void {
  if (looksSecret(text)) fail(n, 'something that looks like a key or a token');
}

/** Whether `path` may be listed in an index: relative, `/`-separated, at most 3 folders deep, ending in `.md`. */
export function pathOk(path: string): boolean {
  const parts = path.split('/');
  return (
    path.length <= L.PATH_MAX && path.endsWith('.md') && parts.length <= 4 &&
    parts.every((p) => p !== '' && !p.startsWith('.') && /^[A-Za-z0-9_.-]+$/.test(p))
  );
}

/* ---------- the index ---------- */

/** Reads an index file. */
export function parseIndex(text: string): Index {
  const sections = splitSections(text, L.INDEX_HEADER, L.INDEX_MAX);
  const head = fieldsOf(sections[0]!, ['id', 'version', 'title', 'description']);
  const id = head.need('id');
  if (!idOk(id.v)) fail(id.n, 'the id is a-z, 0-9 and -, at most 40 characters');
  const version = versionOf(head.need('version').n, head.need('version').v);
  const t = head.need('title');
  const title = oneLine(t.n, 'the title', t.v, L.TITLE_MAX);
  const d = head.get('description');
  const description = d && d.v ? oneLine(d.n, 'the description', d.v, L.DESCRIPTION_MAX) : '';
  noSecret(head.line, `${title}\n${description}`);
  const entries: string[] = [];
  let seen = false;
  for (const s of sections.slice(1)) {
    if (nameOf(s) !== 'entries' || seen) fail(s.line, `an index has one [entries] section, not [${nameOf(s)}]`);
    seen = true;
    for (const { n, text: l } of s.lines) {
      const p = l.trim();
      if (p === '') continue;
      if (!pathOk(p)) fail(n, `${JSON.stringify(p)} is not a path an index may list`);
      if (entries.includes(p)) fail(n, `${JSON.stringify(p)} is listed twice`);
      entries.push(p);
      if (entries.length > L.ENTRIES_MAX) fail(n, `an index lists at most ${L.ENTRIES_MAX} entries`);
    }
  }
  return { id: id.v, version, title, description, entries };
}

/* ---------- an entry ---------- */

function languagesOf(n: number, v: string): Lang[] {
  const out: Lang[] = [];
  for (const code of list(v)) {
    if (!isLang(code)) return fail(n, `${JSON.stringify(code)} is not a language Labib knows (en, ar)`);
    if (out.includes(code)) return fail(n, `${JSON.stringify(code)} is given twice`);
    out.push(code);
  }
  if (out.length === 0) fail(n, 'an entry is written in at least one language');
  return out;
}

function tagsOf(n: number, v: string | undefined): string[] {
  const tags = v ? list(v) : [];
  if (tags.length > L.TAGS_MAX) fail(n, `at most ${L.TAGS_MAX} tags`);
  for (const t of tags) {
    if (cpLen(t) > L.TAG_MAX || ![...t].every((c) => isAlphanumeric(c) || c === '-' || c === ' ')) fail(n, `${JSON.stringify(t)} is not a tag`);
  }
  return tags.map((t) => t.toLowerCase());
}

/** Reads an entry file. */
export function parseEntry(text: string): Entry {
  const sections = splitSections(text, L.ENTRY_HEADER, L.ENTRY_MAX);
  const head = fieldsOf(sections[0]!, ['kind', 'id', 'version', 'tags', 'languages']);
  const id = head.need('id');
  if (!idOk(id.v)) fail(id.n, 'the id is a-z, 0-9 and -, at most 40 characters');
  const v = head.need('version');
  const version = versionOf(v.n, v.v);
  const tags = tagsOf(head.line, head.get('tags')?.v);
  const l = head.need('languages');
  const languages = languagesOf(l.n, l.v);
  const kind = head.need('kind');
  const rest = sections.slice(1);
  let body: EntryBody;
  switch (kind.v) {
    case 'skill': body = { kind: 'skill', faces: skillBody(rest, languages, head.line) }; break;
    case 'team': body = { kind: 'team', team: teamBody(rest, languages, head.line) }; break;
    case 'starter': body = { kind: 'starter', starter: starterBody(rest, languages, head.line) }; break;
    default: return fail(kind.n, `${JSON.stringify(kind.v)} is not a kind (skill, team, starter)`);
  }
  return { id: id.v, version, tags, languages, sha256: sha256Hex(text), body };
}

function langOf(s: Section, languages: Lang[]): Lang {
  const w = s.words[0]!;
  if (isLang(w)) {
    if (languages.includes(w)) return w;
    return fail(s.line, `[${nameOf(s)}] is in ${w}, which the header does not list`);
  }
  return fail(s.line, `[${nameOf(s)}] is not a section of this kind`);
}

/* skills */

const SKILL_NAME_OK = (name: string): boolean => {
  const chars = [...name];
  return chars.length > 0 && chars.length <= L.SKILL_NAME_MAX && isAlphanumeric(chars[0]!) && chars.every((c) => isAlphanumeric(c) || c === '-' || c === '_');
};

function filePathOk(path: string): boolean {
  if (path === '' || path.startsWith('/') || path.endsWith('/')) return false;
  const parts = path.split('/');
  if (parts.length > L.SKILL_FILE_DEPTH_MAX + 1 || path.toLowerCase() === 'skill.md') return false;
  for (const part of parts) {
    const chars = [...part];
    const first = chars[0];
    if (first === undefined) return false;
    const okFirst = isAlphanumeric(first) || first === '_';
    const okChars = chars.every((c) => isAlphanumeric(c) || ' _-.()+@'.includes(c));
    if (chars.length > 100 || !okFirst || !okChars || part.endsWith(' ') || part === '.' || part === '..' || part.includes('..')) return false;
  }
  return true;
}

/** The library's own limits for a skill (names, sizes, files, secrets); throws with `what` naming the problem. */
export function checkSkillContent(c: SkillContent): string | undefined {
  if (!SKILL_NAME_OK(c.name)) return `${JSON.stringify(c.name)} is not a skill name`;
  const description = c.description.trim();
  if (description === '' || description.includes('\n') || cpLen(description) > L.SKILL_DESCRIPTION_MAX) return 'the description is one line of at most 200 characters';
  if (c.instructions.trim() === '') return 'the skill has no instructions';
  if (cpLen(c.instructions) > L.SKILL_INSTRUCTIONS_MAX) return 'the instructions are too long';
  const paths = Object.keys(c.files);
  if (paths.length > L.SKILL_FILES_MAX) return `a skill has at most ${L.SKILL_FILES_MAX} files`;
  let total = 0;
  for (const path of paths) {
    if (!filePathOk(path)) return `${JSON.stringify(path)} is not a file path a skill may have`;
    if (paths.some((o) => o.startsWith(`${path}/`))) return `${JSON.stringify(path)} is also a folder`;
    const bytes = byteLen(c.files[path]!);
    if (bytes > L.SKILL_FILE_MAX_BYTES) return `the file ${JSON.stringify(path)} is too large`;
    total += bytes;
    if (c.files[path]!.includes('\0') || looksSecret(c.files[path]!)) return `the file ${JSON.stringify(path)} is not plain text without a key`;
  }
  if (total > L.SKILL_FILES_MAX_BYTES) return 'the files are too large';
  for (const t of [c.name, c.description, c.instructions]) if (t.includes('\0') || looksSecret(t)) return 'something that looks like a key or a token';
  return undefined;
}

function skillBody(sections: Section[], languages: Lang[], head: number): Partial<Record<Lang, SkillFace>> {
  interface Draft { title?: string; name?: string; description?: string; instructions?: string; files: Record<string, string>; line: number }
  const drafts = new Map<Lang, Draft>();
  for (const s of sections) {
    const lang = langOf(s, languages);
    let d = drafts.get(lang);
    if (!d) { d = { files: {}, line: 0 }; drafts.set(lang, d); }
    const second = s.words[1];
    if (second === undefined) {
      if (d.title !== undefined) fail(s.line, `[${nameOf(s)}] is given twice`);
      const f = fieldsOf(s, ['name', 'title', 'description']);
      const t = f.need('title');
      d.title = oneLine(t.n, 'the title', t.v, L.TITLE_MAX);
      d.name = f.need('name').v;
      d.description = f.need('description').v;
      d.line = s.line;
    } else if (second === 'instructions' && s.words.length === 2) {
      if (d.instructions !== undefined) fail(s.line, `[${nameOf(s)}] is given twice`);
      d.instructions = bodyOf(s);
    } else if (second === 'file' && s.words.length >= 3) {
      const path = s.words.slice(2).join(' ');
      if (Object.hasOwn(d.files, path)) fail(s.line, `the file ${JSON.stringify(path)} is given twice`);
      d.files[path] = bodyOf(s);
    } else {
      fail(s.line, `[${nameOf(s)}] is not a section of a skill`);
    }
  }
  const faces: Partial<Record<Lang, SkillFace>> = {};
  for (const lang of languages) {
    const d = drafts.get(lang);
    if (!d || d.title === undefined || d.name === undefined || d.description === undefined) return fail(head, `the skill has no [${lang}] section`);
    if (d.instructions === undefined) return fail(head, `the skill has no [${lang} instructions]`);
    const content: SkillContent = { name: d.name, description: d.description, instructions: d.instructions, files: d.files };
    const problem = checkSkillContent(content);
    if (problem) fail(d.line, `${problem} (${lang})`);
    noSecret(d.line, d.title);
    faces[lang] = { title: d.title, content };
  }
  return faces;
}

/* agents */

function agentPlanOf(s: Section, f: Fields): AgentPlan {
  const e = f.get('engine');
  let engine: EngineHint = 'any';
  if (e) {
    if (!(ENGINE_HINTS as readonly string[]).includes(e.v)) fail(e.n, `${JSON.stringify(e.v)} is not an engine (claude-code, codex, openai-compatible, any)`);
    engine = e.v as EngineHint;
  }
  const skills = f.get('skills') ? list(f.get('skills')!.v) : [];
  if (skills.length > L.AGENT_SKILLS_MAX || skills.some((x) => !idOk(x))) fail(s.line, `skills are at most ${L.AGENT_SKILLS_MAX} entry ids`);
  const asks: AskKind[] = [];
  for (const a of f.get('asks') ? list(f.get('asks')!.v) : []) {
    if (!(ASK_KINDS as readonly string[]).includes(a)) fail(s.line, `${JSON.stringify(a)} is not an action (write, edit, delete, command, network)`);
    if (!asks.includes(a as AskKind)) asks.push(a as AskKind);
  }
  const apps: string[] = [];
  const appsField = f.get('apps');
  for (const v of appsField ? list(appsField.v) : []) {
    const need = cpLen(v) <= L.APP_MAX ? parseApp(v) : undefined;
    if (!need) fail(appsField!.n, `${JSON.stringify(v)} is not an app (a slug such as gmail, or site:<domain>)`);
    const out = writeApp(need);
    if (apps.includes(out)) fail(appsField!.n, `${JSON.stringify(v)} is given twice`);
    apps.push(out);
  }
  if (apps.length > L.APPS_MAX) fail(appsField!.n, `at most ${L.APPS_MAX} apps`);
  const faceField = f.get('face');
  // the routines' schedules come from their own sections (`@@@ routine N`) and are set by the body that reads them
  const plan: AgentPlan = { engine, skills, asks, apps, routines: [] };
  if (faceField) {
    try {
      plan.face = parseFaceLine(faceField.v);
      checkFace(plan.face);
    } catch (err) {
      if (err instanceof FaceLineError) return fail(faceField.n, `the face: ${err.message}`);
      throw err;
    }
  }
  return plan;
}

function agentNumber(n: number, w: string): number {
  const x = /^\d+$/.test(w) ? Number(w) : NaN;
  if (!Number.isInteger(x) || x < 1 || x > L.MAX_MEMBERS) return fail(n, `an agent's number is 1 to ${L.MAX_MEMBERS}`);
  return x - 1;
}

const reserved = (name: string): boolean => L.RESERVED_NAMES.some((r) => r.toLowerCase() === name.toLowerCase());

/* the parts beside the skills: knowledge and routines (apps are a field of the agent's section) */

function routineNumber(n: number, w: string): number {
  const x = /^\d+$/.test(w) ? Number(w) : NaN;
  if (!Number.isInteger(x) || x < 1 || x > L.ROUTINES_MAX) return fail(n, `a routine's number is 1 to ${L.ROUTINES_MAX}`);
  return x - 1;
}

/** `when: …` of a routine's own section. */
function routineWhenOf(s: Section): RoutineWhen {
  const w = fieldsOf(s, ['when']).need('when');
  try {
    return parseWhen(w.v);
  } catch (err) {
    if (err instanceof WhenLineError) return fail(w.n, `when: ${err.message}`);
    throw err;
  }
}

/** `name` and `what` of a routine in one language. */
function routineWordsOf(s: Section): RoutineWords {
  const f = fieldsOf(s, ['name', 'what']);
  const nm = f.need('name');
  const wt = f.need('what');
  return { name: oneLine(nm.n, "the routine's name", nm.v, L.ROUTINE_NAME_MAX), what: oneLine(wt.n, 'what the routine asks', wt.v, L.ROUTINE_WHAT_MAX) };
}

/** A knowledge body: one memory line per line (a leading "- " or "* " dropped), blank lines skipped. */
function knowledgeOf(s: Section): string[] {
  const lines = s.lines
    .map(({ n, text }) => ({ n, text: text.trim().replace(/^[-*]\s+/, '').trim() }))
    .filter((l) => l.text !== '');
  if (lines.length > L.KNOWLEDGE_LINES_MAX) fail(s.line, `knowledge is at most ${L.KNOWLEDGE_LINES_MAX} lines`);
  for (const l of lines) if (cpLen(l.text) > L.KNOWLEDGE_LINE_MAX) fail(l.n, `a knowledge line is at most ${L.KNOWLEDGE_LINE_MAX} characters`);
  return lines.map((l) => l.text);
}

/** The schedules by number, held to 1, 2, 3… without gaps. */
function whensInOrder(whens: Map<number, RoutineWhen>, head: number, who: string): RoutineWhen[] {
  for (let i = 0; i < whens.size; i++) if (!whens.has(i)) fail(head, `${who}routines are numbered 1, 2, 3… without gaps`);
  return [...Array(whens.size).keys()].map((i) => whens.get(i)!);
}

/** A language's routine words, one for each schedule: none missing and none extra. */
function wordsInOrder(words: Map<number, RoutineWords>, count: number, lang: Lang, head: number, who: string): RoutineWords[] {
  if ([...words.keys()].some((k) => k >= count)) fail(head, `${who}[${lang}] names a routine with no [routine N] schedule`);
  return [...Array(count).keys()].map((i) => words.get(i) ?? fail(head, `${who}routine ${i + 1} has no [${lang} routine ${i + 1}]`));
}

/* teams */

function teamBody(sections: Section[], languages: Lang[], head: number): Team {
  let room: RoomPlan | undefined;
  const plans = new Map<number, AgentPlan>();
  interface FaceDraft {
    fields?: { title: string; description: string; room: string | undefined };
    agents: Map<number, { who?: { name: string; role: string; roleLine: string }; soul?: string; knowledge?: string[]; routines: Map<number, RoutineWords> }>;
    line: number;
  }
  const whens = new Map<number, Map<number, RoutineWhen>>();
  const whensOf = (i: number) => {
    let m = whens.get(i);
    if (!m) { m = new Map(); whens.set(i, m); }
    return m;
  };
  const faces = new Map<Lang, FaceDraft>();
  const faceOf = (lang: Lang): FaceDraft => {
    let d = faces.get(lang);
    if (!d) { d = { agents: new Map(), line: 0 }; faces.set(lang, d); }
    return d;
  };
  const slotOf = (d: FaceDraft, i: number) => {
    let s = d.agents.get(i);
    if (!s) { s = { routines: new Map() }; d.agents.set(i, s); }
    return s;
  };
  for (const s of sections) {
    const w = s.words;
    if (w.length === 1 && w[0] === 'room') {
      if (room) fail(s.line, '[room] is given twice');
      const f = fieldsOf(s, ['answers', 'hops', 'lead']);
      const answers = f.get('answers')?.v ?? 'everyone';
      if (!(ANSWER_MODES as readonly string[]).includes(answers)) fail(s.line, `${JSON.stringify(answers)} is not a way to answer (everyone, lead, auto)`);
      const h = f.get('hops');
      let hops = L.DEFAULT_HOPS;
      if (h) {
        const x = /^\d+$/.test(h.v) ? Number(h.v) : NaN;
        if (!(x >= 1 && x <= L.MAX_HOPS)) fail(h.n, `hops is 1 to ${L.MAX_HOPS}`);
        hops = x;
      }
      const ld = f.get('lead');
      const lead = ld ? agentNumber(ld.n, ld.v) : 0;
      room = { answers: answers as AnswerMode, hops, lead };
    } else if (w.length === 4 && w[0] === 'agent' && w[2] === 'routine') {
      const i = agentNumber(s.line, w[1]!);
      const r = routineNumber(s.line, w[3]!);
      const m = whensOf(i);
      if (m.has(r)) fail(s.line, `[${nameOf(s)}] is given twice`);
      m.set(r, routineWhenOf(s));
    } else if (w.length === 2 && w[0] === 'agent') {
      const i = agentNumber(s.line, w[1]!);
      const plan = agentPlanOf(s, fieldsOf(s, ['engine', 'skills', 'asks', 'face', 'apps']));
      if (plans.has(i)) fail(s.line, `[agent ${w[1]}] is given twice`);
      plans.set(i, plan);
    } else if (w.length === 1) {
      const lang = langOf(s, languages);
      const d = faceOf(lang);
      if (d.fields) fail(s.line, `[${nameOf(s)}] is given twice`);
      const f = fieldsOf(s, ['title', 'description', 'room']);
      const t = f.need('title');
      const de = f.need('description');
      const r = f.get('room');
      d.fields = {
        title: oneLine(t.n, 'the title', t.v, L.TITLE_MAX),
        description: oneLine(de.n, 'the description', de.v, L.DESCRIPTION_MAX),
        room: r && r.v ? oneLine(r.n, "the room's name", r.v, L.ROOM_NAME_MAX) : undefined,
      };
      d.line = s.line;
    } else if (w.length === 3 && w[1] === 'agent') {
      const lang = langOf(s, languages);
      const i = agentNumber(s.line, w[2]!);
      const f = fieldsOf(s, ['name', 'role', 'role line']);
      const nm = f.need('name');
      const name = oneLine(nm.n, 'the name', nm.v, L.AGENT_NAME_MAX);
      if (reserved(name)) fail(nm.n, `${JSON.stringify(name)} is a name Labib keeps for itself`);
      const r = f.get('role');
      const role = r && r.v ? oneLine(r.n, 'the role', r.v, L.ROLE_MAX) : '';
      const rl = f.get('role line');
      const slot = slotOf(faceOf(lang), i);
      if (slot.who) fail(s.line, `[${nameOf(s)}] is given twice`);
      slot.who = { name, role, roleLine: rl && rl.v ? roleLineOf(rl.n, rl.v) : '' };
    } else if (w.length === 4 && w[1] === 'agent' && (w[3] === 'soul' || w[3] === 'instructions')) {
      const lang = langOf(s, languages);
      const i = agentNumber(s.line, w[2]!);
      const body = bodyOf(s);
      if (cpLen(body) > L.AGENT_INSTRUCTIONS_MAX) fail(s.line, `an agent's soul is at most ${L.AGENT_INSTRUCTIONS_MAX} characters`);
      const slot = slotOf(faceOf(lang), i);
      if (slot.soul !== undefined) fail(s.line, `[${nameOf(s)}] is given twice`);
      slot.soul = body;
    } else if (w.length === 4 && w[1] === 'agent' && w[3] === 'knowledge') {
      const lang = langOf(s, languages);
      const slot = slotOf(faceOf(lang), agentNumber(s.line, w[2]!));
      if (slot.knowledge !== undefined) fail(s.line, `[${nameOf(s)}] is given twice`);
      slot.knowledge = knowledgeOf(s);
    } else if (w.length === 5 && w[1] === 'agent' && w[3] === 'routine') {
      const lang = langOf(s, languages);
      const slot = slotOf(faceOf(lang), agentNumber(s.line, w[2]!));
      const r = routineNumber(s.line, w[4]!);
      if (slot.routines.has(r)) fail(s.line, `[${nameOf(s)}] is given twice`);
      slot.routines.set(r, routineWordsOf(s));
    } else {
      fail(s.line, `[${nameOf(s)}] is not a section of a team`);
    }
  }
  const count = plans.size;
  if (count === 0) fail(head, 'a team has at least one [agent N]');
  for (let i = 0; i < count; i++) if (!plans.has(i)) fail(head, 'the agents are numbered 1, 2, 3… without gaps');
  if (count >= 2 && !room) fail(head, 'a team of two or more has a [room]');
  if (count === 1 && room) fail(head, 'a team of one agent has no room');
  if (room && room.lead >= count) fail(head, "the room's lead is not one of the agents");
  if ([...whens.keys()].some((k) => k >= count)) fail(head, 'a routine names an agent the team does not have');
  for (let i = 0; i < count; i++) plans.get(i)!.routines = whensInOrder(whens.get(i) ?? new Map(), head, `agent ${i + 1}: `);
  const out: Partial<Record<Lang, TeamFace>> = {};
  for (const lang of languages) {
    const d = faces.get(lang);
    if (!d || !d.fields) return fail(head, `the team has no [${lang}] section`);
    const { title, description, room: roomName } = d.fields;
    if (count >= 2 && roomName === undefined) fail(d.line, 'a team with a room names it (room: …)');
    const agents: AgentFace[] = [];
    for (let i = 0; i < count; i++) {
      const slot = d.agents.get(i);
      if (!slot || !slot.who || slot.soul === undefined) return fail(head, `agent ${i + 1} has no [${lang} agent ${i + 1}] and its soul`);
      if (slot.soul.trim() === '') fail(head, `agent ${i + 1} has no soul in ${lang}`);
      const routines = wordsInOrder(slot.routines, plans.get(i)!.routines.length, lang, head, `agent ${i + 1}: `);
      agents.push({ name: slot.who.name, role: slot.who.role, roleLine: slot.who.roleLine, soul: slot.soul, knowledge: slot.knowledge ?? [], routines });
    }
    if ([...d.agents.keys()].some((k) => k >= count)) fail(head, 'a language section names an agent the team does not have');
    const lower = agents.map((a) => a.name.toLowerCase());
    for (let i = 1; i < lower.length; i++) if (lower.slice(0, i).includes(lower[i]!)) fail(d.line, 'two agents of the team have the same name');
    let all = `${title}\n${description}\n${roomName ?? ''}`;
    for (const a of agents) all += `\n${a.name}\n${a.role}\n${a.roleLine}\n${a.soul}\n${a.knowledge.join('\n')}\n${a.routines.map((r) => `${r.name}\n${r.what}`).join('\n')}`;
    noSecret(d.line, all);
    out[lang] = { title, description, room: roomName, agents };
  }
  return { room, agents: [...Array(count).keys()].map((i) => plans.get(i)!), faces: out };
}

/* starters */

function checkQuestion(q: FirstQuestion): string | undefined {
  if (q.text.trim() === '' || cpLen(q.text) > L.QUESTION_MAX) return `a question is 1 to ${L.QUESTION_MAX} characters`;
  if (cpLen(q.note) > L.QUESTION_NOTE_MAX) return `a question's note is at most ${L.QUESTION_NOTE_MAX} characters`;
  if (q.choices.length < L.CHOICES_MIN || q.choices.length > L.CHOICES_MAX) return `a question has ${L.CHOICES_MIN} to ${L.CHOICES_MAX} choices`;
  if (q.choices.some((c) => c.trim() === '' || cpLen(c) > L.CHOICE_MAX)) return `a choice is 1 to ${L.CHOICE_MAX} characters`;
  return undefined;
}

function starterBody(sections: Section[], languages: Lang[], head: number): Starter {
  interface Draft {
    who?: { name: string; role: string; roleLine: string };
    work?: string;
    first?: string;
    question?: { text: string; note: string; line: number };
    choices?: { choices: string[]; line: number };
    knowledge?: string[];
    routines: Map<number, RoutineWords>;
    line: number;
  }
  const whens = new Map<number, RoutineWhen>();
  let plan: { agent: AgentPlan; temperament: Temperament } | undefined;
  const drafts = new Map<Lang, Draft>();
  const twice = (s: Section): never => fail(s.line, `[${nameOf(s)}] is given twice`);
  for (const s of sections) {
    const w = s.words;
    if (w.length === 1 && w[0] === 'agent') {
      if (plan) twice(s);
      const f = fieldsOf(s, ['engine', 'skills', 'asks', 'face', 'temperament', 'apps']);
      const agent = agentPlanOf(s, f);
      let temperament: Temperament = 'calm';
      const t = f.get('temperament');
      if (t) {
        if (!(TEMPERAMENTS as readonly string[]).includes(t.v)) fail(t.n, `${JSON.stringify(t.v)} is not a temperament (calm, warm, brisk, careful)`);
        temperament = t.v as Temperament;
      }
      plan = { agent, temperament };
      continue;
    }
    if (w.length === 2 && w[0] === 'routine') {
      const r = routineNumber(s.line, w[1]!);
      if (whens.has(r)) twice(s);
      whens.set(r, routineWhenOf(s));
      continue;
    }
    const lang = langOf(s, languages);
    let d = drafts.get(lang);
    if (!d) { d = { line: 0, routines: new Map() }; drafts.set(lang, d); }
    if (w.length === 3 && w[1] === 'routine') {
      const r = routineNumber(s.line, w[2]!);
      if (d.routines.has(r)) twice(s);
      d.routines.set(r, routineWordsOf(s));
      continue;
    }
    const rest = w.slice(1).join(' ');
    switch (rest) {
      case '': {
        if (d.who) twice(s);
        const f = fieldsOf(s, ['name', 'role', 'role line']);
        const nm = f.need('name');
        const name = oneLine(nm.n, 'the name', nm.v, L.AGENT_NAME_MAX);
        if (reserved(name)) fail(nm.n, `${JSON.stringify(name)} is a name Labib keeps for itself`);
        const r = f.need('role');
        const rl = f.get('role line');
        d.who = { name, role: oneLine(r.n, 'the role', r.v, L.ROLE_MAX), roleLine: rl && rl.v ? roleLineOf(rl.n, rl.v) : '' };
        d.line = s.line;
        break;
      }
      case 'work':
        if (d.work !== undefined) twice(s);
        d.work = bodyOf(s);
        break;
      case 'first words':
        if (d.first !== undefined) twice(s);
        d.first = bodyOf(s);
        break;
      case 'question': {
        if (d.question) twice(s);
        const f = fieldsOf(s, ['text', 'note']);
        d.question = { text: f.need('text').v, note: f.get('note')?.v ?? '', line: s.line };
        break;
      }
      case 'knowledge':
        if (d.knowledge !== undefined) twice(s);
        d.knowledge = knowledgeOf(s);
        break;
      case 'question choices':
        if (d.choices) twice(s);
        d.choices = { choices: s.lines.map((l) => l.text.trim()).filter((l) => l !== ''), line: s.line };
        break;
      default:
        fail(s.line, `[${nameOf(s)}] is not a section of a starter`);
    }
  }
  if (!plan) return fail(head, 'a starter has an [agent] section');
  plan.agent.routines = whensInOrder(whens, head, '');
  const faces: Partial<Record<Lang, StarterFace>> = {};
  for (const lang of languages) {
    const d = drafts.get(lang);
    if (!d || !d.who) return fail(head, `the starter has no [${lang}] section`);
    const work = d.work ?? '';
    if (work.trim() === '') fail(head, `the starter has no [${lang} work]`);
    if (cpLen(work) > L.AGENT_INSTRUCTIONS_MAX) fail(d.line, `its work is at most ${L.AGENT_INSTRUCTIONS_MAX} characters`);
    const firstWords = d.first ?? '';
    if (firstWords.trim() === '') fail(head, `the starter has no [${lang} first words]`);
    if (cpLen(firstWords) > L.GREETING_MAX) fail(d.line, `first words are at most ${L.GREETING_MAX} characters`);
    let question: FirstQuestion | undefined;
    if (d.question && d.choices) {
      question = { text: d.question.text, note: d.question.note, choices: d.choices.choices };
      const problem = checkQuestion(question);
      if (problem) fail(d.question.line, problem);
    } else if (d.question) {
      fail(d.question.line, `[${lang} question] needs [${lang} question choices]`);
    } else if (d.choices) {
      fail(d.choices.line, `[${lang} question choices] needs [${lang} question]`);
    }
    const knowledge = d.knowledge ?? [];
    const routines = wordsInOrder(d.routines, plan.agent.routines.length, lang, head, '');
    let all = `${d.who.name}\n${d.who.role}\n${d.who.roleLine}\n${work}\n${firstWords}\n${knowledge.join('\n')}`;
    for (const r of routines) all += `\n${r.name}\n${r.what}`;
    if (question) all += `\n${question.text}\n${question.note}\n${question.choices.join('\n')}`;
    noSecret(d.line, all);
    faces[lang] = { name: d.who.name, role: d.who.role, roleLine: d.who.roleLine, work, firstWords, question, knowledge, routines };
  }
  return { agent: plan.agent, temperament: plan.temperament, faces };
}
