/**
 * The golden star a leader wears on its face, as on the computer (@labib/ui BotAvatar.tsx, the same path, colours and
 * sizes): who wears it, where it sits, and the round piece cut out of the face behind it. The cut is a mask in the
 * face's own SVG, so whatever is behind the face shows through it. Pure: ui/BotFace.tsx draws it.
 */
import { groupLead } from '@appubot/chat-core';
import type { Bot, Group } from '@appubot/protocol';

/** smaller faces go without, as on the computer */
export const STAR_FROM = 24;

/** The Office manager (Labib) always wears it, any other bot when the person made it a chief. */
export const isLeader = (bot: { id: string; chief?: boolean }, managerId: string | undefined): boolean => !!bot.chief || bot.id === managerId;

/** In a team its lead wears it, and Labib; a chief who doesn't lead this team doesn't. */
export const leadsTeam = (botId: string, group: Pick<Group, 'botIds' | 'leadId'>, bots: readonly Bot[], managerId: string | undefined): boolean =>
  botId === managerId || botId === groupLead(group, bots)?.id;

/** A team's faces, stacked: at most `most`, its lead always among them and last, on top, where nothing covers its star. */
export function teamFaces(group: Pick<Group, 'botIds' | 'leadId'>, bots: readonly Bot[], most = 3): { bot: Bot; leader: boolean }[] {
  const members = group.botIds.flatMap((id) => bots.find((b) => b.id === id) ?? []);
  const lead = groupLead(group, bots);
  const rest = members.filter((b) => b.id !== lead?.id).slice(0, lead ? most - 1 : most);
  return [...rest.map((bot) => ({ bot, leader: false })), ...(lead ? [{ bot: lead, leader: true }] : [])];
}

/** The star's box on a face of `size`, how far it stands out over the face's corner, and the cut's radius, in px. */
export function starBox(size: number): { size: number; out: number; cut: number } {
  // the computer's faces are never under 28 px, where its star stops at 15; in a header here (24, 26) that would cut into an eye
  const star = Math.max(11, Math.round(size * 0.4));
  return { size: star, out: 2, cut: Math.round(star * 0.54) };
}

/**
 * The top corner it sits on: the right one in either language; at the free end of a row of overlapping faces (`starEnd`),
 * the left one in Arabic. A face showing what it does (`marked`) has its mark on the right, so the star steps to the left.
 */
export const starSide = (rtl: boolean, starEnd?: boolean, marked?: boolean): 'left' | 'right' => (marked || (starEnd && rtl) ? 'left' : 'right');

/** Its place over the face, on the same corner as its cut. The face is a `PICTURE_BOX` (core/sides.ts), or Arabic would part the two. */
export function starPlace(size: number, side: 'left' | 'right') {
  const { out } = starBox(size);
  return { position: 'absolute' as const, top: -out, ...(side === 'left' ? { left: -out } : { right: -out }) };
}

/** The face's SVG (its viewBox is 100 x 100) with the star's round piece cut out of its top corner. */
export function cutForStar(xml: string, size: number, id: string, side: 'left' | 'right' = 'right'): string {
  const { size: star, out, cut } = starBox(size);
  const px = (n: number) => +((n * 100) / size).toFixed(2);
  const at = px(star / 2 - out);
  const mask = `<mask id="${id}" maskUnits="userSpaceOnUse" x="0" y="0" width="100" height="100"><rect x="0" y="0" width="100" height="100" fill="#ffffff"/><circle cx="${side === 'right' ? 100 - at : at}" cy="${at}" r="${px(cut)}" fill="#000000"/></mask>`;
  return xml.replace(/^(\s*<svg\b[^>]*>)([\s\S]*)(<\/svg>\s*)$/, (_, open: string, inner: string, close: string) => `${open}<defs>${mask}</defs><g mask="url(#${id})">${inner}</g>${close}`);
}

const PATH = 'M12 2.4l2.82 5.72 6.31.92-4.56 4.45 1.08 6.28L12 16.8l-5.65 2.97 1.08-6.28-4.56-4.45 6.31-.92L12 2.4z';

/** the star in its box, 84% of it, its soft shadow drawn as a second star under it */
export const STAR_XML = '<svg viewBox="-2.3 -2.3 28.6 28.6"><defs><linearGradient id="star" x1="0" y1="0" x2="0" y2="1">'
  + '<stop offset="0" stop-color="#FFE575"/><stop offset="0.55" stop-color="#F5B82E"/><stop offset="1" stop-color="#D68608"/></linearGradient></defs>'
  + `<path d="${PATH}" transform="translate(0 1.2)" fill="#000000" fill-opacity="0.16"/>`
  + `<path d="${PATH}" fill="url(#star)" stroke="#B86D04" stroke-width="0.7" stroke-linejoin="round"/></svg>`;
