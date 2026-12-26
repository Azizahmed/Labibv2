/**
 * LABIB: a face sent by an app from before the characters (a phone or an extension not updated yet) is an old look: a
 * shape in a colour. The protocol's schema turns it into a character without knowing the agent's name, so a woman's name
 * could wear a man's face. This does it first, with the name; a character is left exactly as it was picked.
 */
import { savedFace } from '@labib/avatar/core';

type Fields = Record<string, unknown>;
const fields = (v: unknown): Fields | undefined => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Fields) : undefined);
const text = (v: unknown): string | undefined => (typeof v === 'string' ? v : undefined);

function suited(bot: Fields, name: string | undefined): Fields {
  const face = bot.avatarStyle ? savedFace(bot.avatarStyle, name) : null;
  return face ? { ...bot, avatarStyle: face } : bot;
}

/** The params of `bots.create` and `bots.update` before they are checked; any other method's, untouched. */
export function suitIncomingFace(method: string, params: unknown, nameOf: (botId: string) => string | undefined): unknown {
  const p = fields(params);
  if (!p) return params;
  if (method === 'bots.create') return suited(p, text(p.name));
  if (method !== 'bots.update') return params;
  const patch = fields(p.patch);
  return patch?.avatarStyle ? { ...p, patch: suited(patch, text(patch.name) ?? nameOf(String(p.id))) } : params;
}
