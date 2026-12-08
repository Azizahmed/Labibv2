/**
 * LABIB: sharing an agent (wave 3, change 4; the owner's decisions of 2026-12-08). A person shares one of their agents
 * as a link on their cloud computer (`https://<id>.c.labib.bot/p/<key>`, a share link like a shared page) or, without
 * one, as a file (`<slug>.labib-agent`). Either way it is the same package: a bot bundle (`bots.export`'s zip layout)
 * cut down to what a stranger may have:
 *
 *   manifest.json   `AgentShareManifestSchema`
 *   bot.json        `AgentShareBotSchema`: name, the short description under it (`job`), its face, its instructions
 *   character.json  the custom character it wears, when it wears one
 *   workspace/.claude/skills/<name>/…   its skills, file by file
 *
 * Never: memory, chats, files, routines, connected apps, Vault values, sign-ins, model logins or the working folder; a
 * skill file that looks like a secret is left out too. It is a snapshot: later edits never reach those who added it.
 *
 * Whoever adds one reads it in full first (its instructions and every skill's text become orders to their own agent),
 * and it arrives on Auto (Approve for me), on the receiver's own agent and login. A link is fetched by the receiver's
 * computer, so only `https://<id>.c.labib.bot/p/<key>` is ever fetched (`parseAgentShareUrl`): no other host, port,
 * scheme or path.
 */
import { z } from 'zod';
import { lenient } from '@labib/avatar/style';
import { CharacterSchema } from './characters';

export const AGENT_SHARE = {
  /** the package as it travels (the link's download, the file) */
  packageBytesMax: 5_000_000,
  /** every file inside, unpacked, together */
  unpackedBytesMax: 10_000_000,
  /** one skill file */
  fileBytesMax: 2_000_000,
  /** files in all its skills */
  filesMax: 300,
  /** skills */
  skillsMax: 50,
  /** the instructions */
  instructionsMax: 100_000,
  /** the file's own ending */
  ext: '.labib-agent',
  /** what the link's download is */
  mime: 'application/vnd.labib.agent+zip',
} as const;

/** the package's kind and version (manifest.json) */
export const AGENT_SHARE_KIND = 'labib-agent';

/** a cloud computer's own name: `<id>.c.labib.bot`, one label of letters, digits and dashes */
const SHARE_HOST_RE = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.c\.labib\.bot$/;
const SHARE_PATH_RE = /^\/p\/[A-Za-z0-9_-]{43}$/;

/**
 * A shared agent's link as the one address a computer may fetch, `https://<id>.c.labib.bot/p/<43-char key>`, or null.
 * Anything else is refused: another scheme, host, port, a user name, a path or query of another shape (the computer
 * fetching it must never reach anything but a share link: no SSRF).
 */
export function parseAgentShareUrl(text: string | null | undefined): string | null {
  const s = (text ?? '').trim();
  if (!s || s.length > 300) return null;
  let u: URL;
  try { u = new URL(s); } catch { return null; }
  if (u.protocol !== 'https:' || u.username || u.password || u.port || u.search || u.hash) return null;
  const host = u.hostname.toLowerCase();
  if (!SHARE_HOST_RE.test(host) || !SHARE_PATH_RE.test(u.pathname)) return null;
  return `https://${host}${u.pathname}`;
}

/** the address of a link's package (`?get=package` on the same path, so a sleeping computer wakes for it as for the page) */
export const agentPackageUrl = (link: string): string => `${link}?get=package`;

/** `labib://agent/add?link=<link>`: what the link page's "Add to Labib" opens, on the computer and the phone */
export const agentDeepLink = (link: string): string => `labib://agent/add?link=${encodeURIComponent(link)}`;

/** A `labib://agent/add?link=…` link's share link, or null (only a link `parseAgentShareUrl` takes goes on). */
export function parseAgentDeepLink(url: string): string | null {
  let u: URL;
  try { u = new URL(url.trim()); } catch { return null; }
  if (u.protocol !== 'labib:') return null;
  // host `agent`, path `/add` (some platforms fold the host into the path)
  const path = `${u.host}${u.pathname}`.replace(/^\/+|\/+$/g, '').toLowerCase();
  if (path !== 'agent/add') return null;
  return parseAgentShareUrl(u.searchParams.get('link'));
}

/** a skill's folder name, as the bot's `.claude/skills/<name>/` has it */
export const AGENT_SKILL_NAME_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/;

export const AgentShareManifestSchema = z.object({
  kind: z.literal(AGENT_SHARE_KIND),
  version: z.literal(1),
  createdAt: z.number().int().nonnegative(),
});
export type AgentShareManifest = z.infer<typeof AgentShareManifestSchema>;

/** bot.json: what of the agent itself travels, nothing else */
export const AgentShareBotSchema = z.object({
  name: z.string().trim().min(1).max(80),
  job: z.string().max(300).default(''),
  instructions: z.string().max(AGENT_SHARE.instructionsMax).default(''),
  /** its face, as it wore it (a derived face written out, so the copy keeps it under a new id) */
  avatarStyle: z.unknown().transform((v) => lenient(v) ?? undefined).optional(),
});
export type AgentShareBot = z.infer<typeof AgentShareBotSchema>;

/** one file of a skill: its path inside the skill's folder, its size, and its text when it is text (shown in full) */
export const AgentShareFileSchema = z.object({
  path: z.string(),
  bytes: z.number().int().nonnegative(),
  text: z.string().optional(),
});
export type AgentShareFile = z.infer<typeof AgentShareFileSchema>;

export const AgentShareSkillSchema = z.object({
  name: z.string(),
  description: z.string().default(''),
  files: z.array(AgentShareFileSchema),
});
export type AgentShareSkill = z.infer<typeof AgentShareSkillSchema>;

/** what a shared agent holds, read in full: the sharer's check before it goes, the receiver's before Add */
export const AgentSharePreviewSchema = z.object({
  name: z.string(),
  job: z.string(),
  instructions: z.string(),
  avatarStyle: z.unknown().optional(),
  character: CharacterSchema.optional(),
  skills: z.array(AgentShareSkillSchema),
  /** the package's size */
  bytes: z.number().int().nonnegative(),
  createdAt: z.number().int().nonnegative(),
});
export type AgentSharePreview = z.infer<typeof AgentSharePreviewSchema>;

/**
 * Why one of the agent's skill files stays behind: it looks like a secret (a keys file, a private key, a token's shape,
 * a Vault value), it is too big, or there are too many. A skill whose SKILL.md stays behind stays behind whole.
 */
export const AgentShareLeftOutSchema = z.object({
  path: z.string(),
  reason: z.enum(['secret', 'too_large', 'too_many']),
});
export type AgentShareLeftOut = z.infer<typeof AgentShareLeftOutSchema>;

/** `bots.share.contents`: exactly what a share would carry, what stays behind, and whether it can go at all */
export const AgentShareContentsSchema = AgentSharePreviewSchema.extend({
  leftOut: z.array(AgentShareLeftOutSchema),
  /** set when nothing can be shared until the person fixes it: its instructions hold what looks like a secret */
  blocked: z.enum(['instructions_secret']).optional(),
});
export type AgentShareContents = z.infer<typeof AgentShareContentsSchema>;

/** What never travels with a shared agent, in the order the sharer's dialog lists it. */
export const AGENT_SHARE_NEVER = ['memory', 'chats', 'files', 'routines', 'connectors', 'vault', 'signIns', 'folder'] as const;
export type AgentShareNever = (typeof AGENT_SHARE_NEVER)[number];
