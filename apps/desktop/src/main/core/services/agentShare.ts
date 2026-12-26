/**
 * LABIB: sharing an agent (protocol `agentShare.ts`, wave 3 change 4). The agent's package is a bot bundle
 * (`botBundle.ts`'s zip layout, written with the same `ZipWriter` and read with the same `ZipReader`) cut down to what a
 * stranger may have: its name, the short description under it, its face, its instructions and its skills. Nothing else
 * of the bot is ever read for it: memory, chats, files, routines, connected apps, the Vault, sign-ins and the working
 * folder are not even looked at. A skill file that looks like a secret (a keys file's name, a private key, a token's
 * shape, or a value this computer keeps in its Vault or as an agent's key) stays behind, and the sharer sees what did.
 *
 * Sharing (`contents`, `file`, `pack` for a link): the person's own click is the approval (owner or a full device; a
 * team member only their own agents, as `bots.export`). Adding (`open`, then `add`): a link is fetched by this computer
 * from `https://<id>.c.labib.bot/p/<key>?get=package` alone (`parseAgentShareUrl`), with no redirect followed, a time
 * limit and a size cap; a file comes as an upload. Either is checked against the schema entry by entry (an unknown entry
 * refuses the whole package) and kept as an upload here, so Add makes the agent from exactly what the preview showed.
 * Nothing in it is run: its skills are written as plain files. The new agent runs on this computer's default agent with
 * the person's own login, on Auto (Approve for me), never Full access, and without computer use until they turn it on.
 */
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { Writable } from 'node:stream';
import { avatarForBot, savedFace } from '@labib/avatar/core';
import {
  AGENT_SHARE, AGENT_SHARE_KIND, AGENT_SKILL_NAME_RE, AgentShareBotSchema, AgentShareManifestSchema, CharacterSchema, agentPackageUrl, parseAgentShareUrl,
  type AgentShareBot, type AgentShareContents, type AgentShareLeftOut, type AgentSharePreview, type AgentShareSkill, type Bot, type Character, type FileAttachment,
} from '@appubot/protocol';
import type { CoreCtx } from '../context';
import { errMsg, RpcError } from '../util';
import { ZipReader, importName, safeRelative } from './botBundle';
import { EXCLUDED_BOT_DIRS, ZipWriter, walk } from './cloudExport';
import { parseSkillMd } from './skills';
// LABIB: Labib's own design skills stay behind: every Labib puts its own in place (feedback 2026-12-21 #6)
import { builtInSkillFile } from '@labib/doc-output/design-skills';

const SKILLS_DIR = ['.claude', 'skills'];
const SKILL_ENTRY = 'workspace/.claude/skills/';

/** a file whose name says it holds a secret: keys files, private keys, credentials, tokens */
const SECRET_NAME = /(^|\/)(\.env(\.[^/]*)?|\.npmrc|\.netrc|\.pypirc|\.git-credentials|\.htpasswd|id_(rsa|dsa|ecdsa|ed25519)(\.pub)?|credentials?(\.[^/]*)?|secrets?(\.[^/]*)?|tokens?(\.[^/]*)?|[^/]*\.(pem|key|p8|p12|pfx|keystore|jks|kdbx|ovpn|token))$/i;
/** shapes of secrets inside a text (as the Inspector's redactor knows them, detection only) */
const SECRET_SHAPES: RegExp[] = [
  /-----BEGIN [A-Z ]*PRIVATE KEY-----/,
  /\bsk-(?:ant-|proj-|or-)?[A-Za-z0-9_-]{16,}/,
  /\b(?:gh[pousr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,})/,
  /\bxox[abprs]-[A-Za-z0-9-]{10,}/,
  /\bAKIA[0-9A-Z]{16}\b/,
  /\bAIza[0-9A-Za-z_-]{30,}/,
  /\beyJ[A-Za-z0-9_-]{6,}\.[A-Za-z0-9_-]{6,}\.[A-Za-z0-9_-]{6,}/,
  // a Telegram bot's token
  /\b\d{8,10}:AA[A-Za-z0-9_-]{30,}\b/,
];
/** a known secret shorter than this is too common a string to look for */
const KNOWN_SECRET_MIN = 8;

/** whether a file (its path inside the skill and its bytes) looks like a secret, by its name, its shape or a value this computer keeps */
export function looksSecret(rel: string, data: Buffer, known: readonly string[] = []): boolean {
  if (SECRET_NAME.test(rel)) return true;
  const text = data.toString('utf8');
  if (SECRET_SHAPES.some((re) => re.test(text))) return true;
  return known.some((k) => k.length >= KNOWN_SECRET_MIN && text.includes(k));
}

/** the text of a file, when it is UTF-8 text (no NUL); undefined for anything binary */
export function textOf(data: Buffer): string | undefined {
  if (data.includes(0)) return undefined;
  try { return new TextDecoder('utf-8', { fatal: true }).decode(data); } catch { return undefined; }
}

/** a refusal the window says in words by its code (@labib/ui agentShare `labib.agentShare.error.<code>`) */
const refuse = (code: string, message: string): RpcError => new RpcError(code, message);

interface Collected {
  bot: AgentShareBot;
  character?: Character;
  skills: { name: string; description: string; files: { rel: string; data: Buffer }[] }[];
  leftOut: AgentShareLeftOut[];
  blocked?: 'instructions_secret';
}

/** what a package holds, read and checked */
interface Read {
  bot: AgentShareBot;
  character?: Character;
  skills: Map<string, { rel: string; data: Buffer }[]>;
  createdAt: number;
}

export interface AgentShareOptions {
  /** how long to wait between tries while the sharer's computer wakes (default 5 s) */
  wakeDelayMs?: number;
  /** tries while it wakes (default 6) */
  wakeTries?: number;
  /** one fetch's time limit (default 30 s) */
  timeoutMs?: number;
}

export class AgentShareService {
  constructor(private ctx: CoreCtx, private o: AgentShareOptions = {}) {}

  private botFor(id: string, member?: string): Bot {
    const bot = this.ctx.s.bots.require(id);
    // as `bots.export`: on a team's computer a member shares only their own agents
    if (member && bot.memberId && bot.memberId !== member) throw new RpcError('forbidden', 'Only the person whose agent this is can share it.');
    return bot;
  }

  /** the values this computer keeps secret (the Vault's, the agents' keys), looked for inside skill files */
  private knownSecrets(bot: Bot): string[] {
    const out: string[] = [];
    const scopes = new Set(['', this.ctx.s.logins.scopeOfBot(bot)]);
    for (const scope of scopes) {
      try {
        for (const item of this.ctx.s.vault.list(scope).items) {
          for (const field of item.secrets) {
            try { out.push(this.ctx.s.vault.reveal(item.id, field, scope).value); } catch { /* one the keychain won't open */ }
          }
        }
      } catch { /* no Vault here */ }
      try {
        for (const p of this.ctx.s.providers.list()) for (const v of Object.values(this.ctx.s.providers.secretEnv(p.id, scope) ?? {})) out.push(v);
      } catch { /* no agents' keys */ }
    }
    return out.filter((v) => typeof v === 'string' && v.length >= KNOWN_SECRET_MIN);
  }

  /** The agent's shareable parts, read from its folder: what goes, and what stays behind and why. */
  private collect(bot: Bot): Collected {
    const known = this.knownSecrets(bot);
    const shared = AgentShareBotSchema.parse({
      name: bot.name, job: bot.job ?? '', instructions: (bot.instructions ?? '').slice(0, AGENT_SHARE.instructionsMax),
      // the face it wears, written out: a face derived from its id would change under the copy's new id
      avatarStyle: avatarForBot({ id: bot.id, name: bot.name, color: bot.color, avatarStyle: bot.avatarStyle }),
    });
    const character = bot.characterId ? this.ctx.s.characters?.get(bot.characterId) : undefined;
    const leftOut: AgentShareLeftOut[] = [];
    const skills: Collected['skills'] = [];
    const root = join(bot.workspace, ...SKILLS_DIR);
    let files = 0;
    let bytes = 0;
    if (existsSync(root)) {
      const bySkill = new Map<string, { rel: string; abs: string; size: number }[]>();
      const builtIn = builtInSkillFile(root); // LABIB: feedback 2026-12-21 #6
      for (const f of walk(root, (abs, _rel, isDir) => !isDir || !EXCLUDED_BOT_DIRS.has(abs.split(/[\\/]/).pop()!))) {
        if (builtIn(f.rel)) continue;
        const [name, ...rest] = f.rel.split('/');
        if (!name || !rest.length || !AGENT_SKILL_NAME_RE.test(name)) continue;
        const list = bySkill.get(name) ?? [];
        list.push({ rel: rest.join('/'), abs: f.abs, size: f.st.size });
        bySkill.set(name, list);
      }
      for (const [name, list] of [...bySkill].sort(([a], [b]) => a.localeCompare(b))) {
        const md = list.find((f) => f.rel === 'SKILL.md');
        if (!md) continue;
        if (skills.length >= AGENT_SHARE.skillsMax) { leftOut.push({ path: `${name}/SKILL.md`, reason: 'too_many' }); continue; }
        // SKILL.md first: without it the skill is nothing, so a SKILL.md that stays behind keeps the skill behind whole
        const kept: { rel: string; data: Buffer }[] = [];
        for (const f of [md, ...list.filter((f) => f !== md)]) {
          const path = `${name}/${f.rel}`;
          if (f.size > AGENT_SHARE.fileBytesMax || bytes + f.size > AGENT_SHARE.unpackedBytesMax) { leftOut.push({ path, reason: 'too_large' }); if (f === md) break; continue; }
          if (files >= AGENT_SHARE.filesMax) { leftOut.push({ path, reason: 'too_many' }); if (f === md) break; continue; }
          let data: Buffer;
          try { data = readFileSync(f.abs); } catch { if (f === md) break; continue; }
          if (looksSecret(f.rel, data, known)) { leftOut.push({ path, reason: 'secret' }); if (f === md) break; continue; }
          kept.push({ rel: f.rel, data });
          files++;
          bytes += data.length;
        }
        if (kept[0]?.rel !== 'SKILL.md') continue;
        skills.push({ name, description: parseSkillMd(kept[0]!.data.toString('utf8')).description, files: kept });
      }
    }
    const blocked = looksSecret('', Buffer.from(shared.instructions), known) ? 'instructions_secret' as const : undefined;
    return { bot: shared, ...(character ? { character } : {}), skills, leftOut, ...(blocked ? { blocked } : {}) };
  }

  /** `bots.share.contents`: exactly what a share of this agent would carry, and what stays behind */
  contents(id: string, member?: string): AgentShareContents {
    const c = this.collect(this.botFor(id, member));
    return { ...previewOf(c, 0, Date.now()), leftOut: c.leftOut, ...(c.blocked ? { blocked: c.blocked } : {}) };
  }

  /** The agent packed (a link keeps these bytes as its snapshot; a file hands them out). */
  async pack(id: string, member?: string): Promise<{ bytes: Buffer; contents: AgentShareContents; bot: Bot }> {
    const bot = this.botFor(id, member);
    const c = this.collect(bot);
    if (c.blocked) throw refuse('agent_share_secret', 'Its instructions hold something that looks like a key or a password. Take it out of them, then share again.');
    const createdAt = Date.now();
    const chunks: Buffer[] = [];
    const sink = new Writable({ write(chunk: Buffer, _enc, done) { chunks.push(Buffer.from(chunk)); done(); } });
    const zip = new ZipWriter(sink);
    await zip.bytes('manifest.json', Buffer.from(JSON.stringify({ kind: AGENT_SHARE_KIND, version: 1, createdAt }, null, 2)));
    await zip.bytes('bot.json', Buffer.from(JSON.stringify(c.bot, null, 2)));
    if (c.character) await zip.bytes('character.json', Buffer.from(JSON.stringify(c.character, null, 2)));
    for (const s of c.skills) for (const f of s.files) await zip.bytes(`${SKILL_ENTRY}${s.name}/${f.rel}`, f.data);
    await zip.finish();
    const bytes = Buffer.concat(chunks);
    if (bytes.length > AGENT_SHARE.packageBytesMax) throw refuse('agent_share_too_large', `The agent comes to ${Math.ceil(bytes.length / 1000)} KB; a shared agent may be ${AGENT_SHARE.packageBytesMax / 1_000_000} MB at most (its skills' files).`);
    return { bytes, contents: { ...previewOf(c, bytes.length, createdAt), leftOut: c.leftOut }, bot };
  }

  /** `bots.share.file`: the package as a file of this computer, for the window to save */
  async file(id: string, member?: string): Promise<{ file: FileAttachment; contents: AgentShareContents }> {
    const { bytes, contents, bot } = await this.pack(id, member);
    // the previous file of this agent goes: the new one replaces it
    const name = `${bot.slug}${AGENT_SHARE.ext}`;
    for (const rec of this.ctx.store.files.get()) {
      if (rec.name === name && !rec.threadId) this.dropUpload(rec.id);
    }
    const file = this.ctx.s.files.upload(bytes, name, AGENT_SHARE.mime);
    this.ctx.log.info(`agent share: ${bot.id} packed as a file, ${bytes.length} bytes, ${contents.skills.length} skills`);
    return { file, contents };
  }

  /* ------------------------------------------------------------------ adding */

  /** `bots.share.open`: a link or an uploaded file read into a preview; kept here (`fileId`) for Add */
  async open(p: { url?: string; fileId?: string }): Promise<{ fileId: string; preview: AgentSharePreview; from?: string }> {
    if (!!p.url === !!p.fileId) throw new RpcError('invalid_params', 'Give a link or a file.');
    if (p.fileId) {
      const rec = this.ctx.s.files.getRecord(p.fileId);
      if (!rec) throw new RpcError('not_found', 'That file isn’t on this computer (upload it first).');
      if (rec.size > AGENT_SHARE.packageBytesMax) { this.dropUpload(rec.id); throw refuse('agent_share_too_large', 'That file is too large to be a shared agent.'); }
      let read: Read;
      try { read = readPackage(readFileSync(rec.storedPath)); } catch (e) { this.dropUpload(rec.id); throw e; }
      return { fileId: rec.id, preview: previewOfRead(read, rec.size) };
    }
    const link = parseAgentShareUrl(p.url);
    if (!link) throw refuse('agent_share_link', 'That isn’t a link to a shared Labib agent (https://….c.labib.bot/p/…).');
    const bytes = await this.fetchPackage(link);
    const read = readPackage(bytes);
    const file = this.ctx.s.files.upload(bytes, `shared${AGENT_SHARE.ext}`, AGENT_SHARE.mime);
    return { fileId: file.id, preview: previewOfRead(read, bytes.length), from: new URL(link).hostname };
  }

  /** the package behind a share link: HTTPS to that computer alone, no redirect, a time limit, at most the size cap */
  private async fetchPackage(link: string): Promise<Buffer> {
    const doFetch = this.ctx.deps.fetch ?? fetch;
    const tries = this.o.wakeTries ?? 6;
    for (let i = 0; ; i++) {
      let res: Response;
      try {
        res = await doFetch(agentPackageUrl(link), { redirect: 'manual', signal: AbortSignal.timeout(this.o.timeoutMs ?? 30_000), headers: { accept: AGENT_SHARE.mime } });
      } catch (e) {
        throw refuse('agent_share_unreachable', `Couldn’t reach the computer that shared it: ${errMsg(e)}`);
      }
      if (res.status === 404 || res.status === 410) throw refuse('agent_share_gone', 'That link has expired or was revoked.');
      if (res.status === 429) throw refuse('agent_share_busy', 'Too many requests to that link. Try again in a minute.');
      const type = (res.headers.get('content-type') ?? '').split(';')[0]!.trim().toLowerCase();
      if (res.status === 200 && type === AGENT_SHARE.mime) return readCapped(res, AGENT_SHARE.packageBytesMax);
      await res.body?.cancel().catch(() => undefined);
      // a sleeping computer: its host answers a "waking up" page meanwhile
      if (res.status >= 200 && res.status < 300 && type === 'text/html' && i + 1 < tries) {
        await new Promise((r) => setTimeout(r, this.o.wakeDelayMs ?? 5000));
        continue;
      }
      if (type === 'text/html' && res.status < 300) throw refuse('agent_share_waking', 'The computer that shared it is waking up. Try again in a minute.');
      throw refuse('agent_share_unreachable', `The link answered ${res.status}, not a shared agent.`);
    }
  }

  /** `bots.share.add`: the agent made from the copy the preview showed, on this computer's own agent and login, on Auto */
  async add(p: { fileId: string; nameIfTaken?: string }, member?: string): Promise<{ bot: Bot }> {
    const rec = this.ctx.s.files.getRecord(p.fileId);
    if (!rec) throw refuse('agent_share_gone', 'That shared agent isn’t here any more. Open the link or file again.');
    let read: Read;
    try { read = readPackage(readFileSync(rec.storedPath)); } catch (e) { this.dropUpload(rec.id); throw e; }
    const bot = this.ctx.s.bots.create({
      name: importName(read.bot.name, p.nameIfTaken, this.ctx.s.bots.list().map((b) => b.name)),
      job: read.bot.job, instructions: read.bot.instructions, ...(read.bot.avatarStyle ? { avatarStyle: read.bot.avatarStyle } : {}),
      // this computer's own default agent (and so the person's own login there), never the sharer's model
      providerId: this.ctx.s.settings.get().defaultProviderId,
      // Auto (Approve for me), never Full access, whatever Settings' default is; the screen stays theirs until they allow it
      modeId: 'auto', computerUse: false,
    }, { ...(member ? { memberId: member } : {}) });
    try {
      for (const [name, files] of read.skills) {
        for (const f of files) {
          const dest = join(bot.workspace, ...SKILLS_DIR, name, ...f.rel.split('/'));
          mkdirSync(dirname(dest), { recursive: true });
          // plain files: nothing in the package is made runnable or run
          writeFileSync(dest, f.data, { mode: 0o644 });
        }
      }
      if (read.character && this.ctx.s.characters) {
        const c = read.character;
        const have = this.ctx.s.characters.list().find((x) => x.name === c.name && x.body === c.body)
          ?? this.ctx.s.characters.save({ name: c.name, body: c.body, face: c.face, source: c.source });
        this.ctx.s.bots.update(bot.id, { characterId: have.id });
      }
    } catch (e) {
      await this.ctx.s.bots.delete(bot.id, true).catch(() => undefined);
      throw new RpcError('internal', `Adding the agent failed: ${errMsg(e)}`);
    } finally {
      this.dropUpload(rec.id);
    }
    const made = this.ctx.s.bots.require(bot.id);
    this.ctx.bus.emit('bot.updated', made);
    this.ctx.log.info(`agent share: ${made.id} added, ${read.skills.size} skills`);
    return { bot: made };
  }

  private dropUpload(id: string): void {
    try { rmSync(join(this.ctx.paths.filesDir, id), { recursive: true, force: true }); } catch { /* gone */ }
    this.ctx.store.files.update((l) => l.filter((f) => f.id !== id));
  }
}

/* ---------------------------------------------------------------- helpers */

function skillsPreview(skills: { name: string; description: string; files: { rel: string; data: Buffer }[] }[]): AgentShareSkill[] {
  return skills.map((s) => ({
    name: s.name, description: s.description,
    files: s.files.map((f) => { const text = textOf(f.data); return { path: f.rel, bytes: f.data.length, ...(text !== undefined ? { text } : {}) }; }),
  }));
}

function previewOf(c: Collected, bytes: number, createdAt: number): AgentSharePreview {
  return {
    name: c.bot.name, job: c.bot.job, instructions: c.bot.instructions, ...(c.bot.avatarStyle ? { avatarStyle: c.bot.avatarStyle } : {}),
    ...(c.character ? { character: c.character } : {}), skills: skillsPreview(c.skills), bytes, createdAt,
  };
}

function previewOfRead(r: Read, bytes: number): AgentSharePreview {
  const skills = [...r.skills].map(([name, files]) => ({ name, description: parseSkillMd(files.find((f) => f.rel === 'SKILL.md')!.data.toString('utf8')).description, files }));
  return previewOf({ bot: r.bot, ...(r.character ? { character: r.character } : {}), skills, leftOut: [] }, bytes, r.createdAt);
}

/** a response's body, refused past `max` bytes as it comes (never read whole first) */
async function readCapped(res: Response, max: number): Promise<Buffer> {
  const declared = Number(res.headers.get('content-length') ?? '');
  if (Number.isFinite(declared) && declared > max) { await res.body?.cancel().catch(() => undefined); throw refuse('agent_share_too_large', 'That shared agent is too large.'); }
  if (!res.body) return Buffer.alloc(0);
  const reader = res.body.getReader();
  const parts: Buffer[] = [];
  let n = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    n += value.byteLength;
    if (n > max) { await reader.cancel().catch(() => undefined); throw refuse('agent_share_too_large', 'That shared agent is too large.'); }
    parts.push(Buffer.from(value));
  }
  return Buffer.concat(parts);
}

const invalid = (why: string): RpcError => refuse('agent_share_invalid', `That isn’t a shared Labib agent (${why}).`);

/**
 * A package read and checked entry by entry: manifest.json, bot.json, character.json and skill files under
 * `workspace/.claude/skills/<name>/` alone (anything else refuses it whole), every path inside its skill's folder,
 * every skill with a SKILL.md, and every size within `AGENT_SHARE` before a byte is inflated.
 */
export function readPackage(buf: Buffer): Read {
  if (buf.length > AGENT_SHARE.packageBytesMax) throw refuse('agent_share_too_large', 'That shared agent is too large.');
  let zip: ZipReader;
  try { zip = new ZipReader(buf); } catch (e) { throw invalid(errMsg(e)); }
  const entries = zip.entries();
  if (entries.length > AGENT_SHARE.filesMax + 3) throw invalid('too many files');
  let total = 0;
  for (const e of entries) {
    total += e.size;
    if (e.size > AGENT_SHARE.fileBytesMax || total > AGENT_SHARE.unpackedBytesMax) throw refuse('agent_share_too_large', 'That shared agent is too large.');
  }
  const read = (name: string): Buffer | undefined => { try { return zip.read(name, AGENT_SHARE.fileBytesMax); } catch (e) { throw invalid(errMsg(e)); } };
  const json = (name: string): unknown => {
    const b = read(name);
    if (!b) return undefined;
    try { return JSON.parse(b.toString('utf8')); } catch { throw invalid(`${name} isn’t JSON`); }
  };
  const manifest = AgentShareManifestSchema.safeParse(json('manifest.json'));
  if (!manifest.success) throw invalid('no manifest');
  const bot = AgentShareBotSchema.safeParse(json('bot.json'));
  if (!bot.success) throw invalid('bot.json');
  // an agent shared with an older look arrives with a character that suits its name
  const face = savedFace((json('bot.json') as { avatarStyle?: unknown }).avatarStyle, bot.data.name);
  if (face) bot.data.avatarStyle = face;
  let character: Character | undefined;
  const rawCharacter = json('character.json');
  if (rawCharacter !== undefined) {
    const c = CharacterSchema.safeParse(rawCharacter);
    if (!c.success) throw invalid('character.json');
    character = c.data;
  }
  const skills = new Map<string, { rel: string; data: Buffer }[]>();
  for (const e of entries) {
    if (e.name === 'manifest.json' || e.name === 'bot.json' || e.name === 'character.json') continue;
    if (!e.name.startsWith(SKILL_ENTRY)) throw invalid(`an unexpected entry, ${e.name.slice(0, 80)}`);
    if (e.name.endsWith('/')) continue;
    const rel = safeRelative(e.name.slice(SKILL_ENTRY.length));
    const [name, ...rest] = rel.split('/');
    if (!rel || !name || !rest.length || !AGENT_SKILL_NAME_RE.test(name) || rest.some((x) => !x || x === '.' || x === '..')) throw invalid(`a path outside its skill, ${e.name.slice(0, 80)}`);
    const data = read(e.name);
    if (!data) continue;
    const list = skills.get(name) ?? [];
    list.push({ rel: rest.join('/'), data });
    skills.set(name, list);
  }
  if (skills.size > AGENT_SHARE.skillsMax) throw invalid('too many skills');
  for (const [name, files] of skills) if (!files.some((f) => f.rel === 'SKILL.md')) throw invalid(`the skill ${name} has no SKILL.md`);
  return { bot: bot.data, ...(character ? { character } : {}), skills, createdAt: manifest.data.createdAt };
}
