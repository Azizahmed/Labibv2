/**
 * The golden star a leader wears on the phone: the computer's own star, on the same bots (Labib, a chief, a team's lead).
 */
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { avatarForBot, styleSvg } from '@labib/avatar';
import type { Bot } from '@appubot/protocol';
import { describe, expect, test } from 'vitest';
import { cutForStar, isLeader, leadsTeam, STAR_XML, starBox, starPlace, starSide, teamFaces } from './leaderStar';
import { nativeSafeSvg } from './nativeSvg';
import { PICTURE_BOX, textSide } from './sides';
import { teamAr, teamEn } from './teamStrings';

const ROOT = join(__dirname, '../..');
const read = (p: string) => readFileSync(join(ROOT, p), 'utf8');
const bot = (id: string, chief = false) => ({ id, chief }) as Bot;
const bots = [bot('a'), bot('b', true), bot('c'), bot('d'), bot('labib')];

describe('who wears the star', () => {
  test('Labib by the computer’s officeManagerId, and every chief', () => {
    expect(bots.filter((b) => isLeader(b, 'labib')).map((b) => b.id)).toEqual(['b', 'labib']);
    expect(isLeader(bot('a'), undefined)).toBe(false);
  });

  test('in a team its lead, and Labib; a chief who doesn’t lead it goes without', () => {
    const g = { botIds: ['a', 'b', 'c', 'labib'], leadId: 'c' };
    expect(g.botIds.filter((id) => leadsTeam(id, g, bots, 'labib'))).toEqual(['c', 'labib']);
    expect(leadsTeam('b', { botIds: ['a', 'b'] }, bots, 'labib')).toBe(true);
  });

  test('a team’s stacked faces hold its lead, last and on top, so no face covers the star', () => {
    const ids = (g: { botIds: string[]; leadId?: string }) => teamFaces(g, bots).map((f) => f.bot.id + (f.leader ? '*' : ''));
    expect(ids({ botIds: ['b', 'a', 'c', 'd'], leadId: 'b' })).toEqual(['a', 'c', 'b*']);
    expect(ids({ botIds: ['a', 'c', 'd', 'labib'], leadId: 'labib' })).toEqual(['a', 'c', 'labib*']);
    expect(ids({ botIds: ['a', 'c', 'd', 'gone'] })).toEqual(['a', 'c', 'd']);
  });
});

describe('the star', () => {
  test('is the computer’s: its path, its gold, its sizes', () => {
    const desktop = read('../packages/ui/src/BotAvatar.tsx');
    for (const d of [...STAR_XML.matchAll(/ d="([^"]+)"/g)]) expect(desktop).toContain(`d="${d[1]}"`);
    for (const c of ['#FFE575', '#F5B82E', '#D68608', '#B86D04']) { expect(desktop).toContain(c); expect(STAR_XML).toContain(c); }
    expect(desktop).toContain('Math.round(size * 0.4)');
    expect(desktop).toContain('Math.round(starSize * 0.54)');
    expect(desktop).toContain('isLeader && size >= 24');
    expect([26, 52, 88].map((n) => starBox(n).size)).toEqual([11, 21, 35]);
  });

  test('its round piece is cut out of the face, at the corner it sits on', () => {
    const face = nativeSafeSvg(styleSvg(avatarForBot({ id: 'b', color: '#e8383f' }), { id: 'f', state: 'idle', framed: false }));
    const cut = cutForStar(face, 50, 'f-star');
    expect(cut).toMatch(/^<svg[^>]*><defs><mask id="f-star"[\s\S]*<g mask="url\(#f-star\)">[\s\S]*<\/g><\/svg>$/);
    expect(cut).toContain('<circle cx="84" cy="16" r="22" fill="#000000"/>');
    expect(cutForStar(face, 50, 'f-star', 'left')).toContain('<circle cx="16" cy="16" r="22"');
  });

  test('sits on its cut in both languages: top right on one face, at the free end of overlapping ones', () => {
    /** where a style's side lands: React Native started in Arabic (`swaps`) reads left as the start, laid out by the box's direction */
    const lands = (key: 'left' | 'right', swaps: boolean, box: 'rtl' | 'ltr') => (swaps && box === 'rtl' ? (key === 'left' ? 'right' : 'left') : key);
    const seen: string[] = [];
    for (const rtl of [false, true]) {
      for (const starEnd of [false, true]) {
        const side = starSide(rtl, starEnd);
        const place = starPlace(50, side);
        const cx = Number(/<circle cx="([\d.]+)"/.exec(cutForStar('<svg></svg>', 50, 'x', side))![1]);
        // a language changed since the app started leaves React Native in the old one: the star doesn't move for it
        for (const swaps of [false, true]) expect(lands('left' in place ? 'left' : 'right', swaps, PICTURE_BOX.direction)).toBe(cx > 50 ? 'right' : 'left');
        seen.push(`${rtl ? 'ar' : 'en'}${starEnd ? ' row' : ''}: ${side}`);
      }
    }
    expect(seen).toEqual(['en: right', 'en row: right', 'ar: right', 'ar row: left']);
    expect(read('src/ui/BotFace.tsx')).toContain('style={[PICTURE_BOX, {');
  });

  test('a text’s own side: React Native reads left as the start, so it turns with the app', () => {
    expect([textSide('ltr', false), textSide('rtl', false)]).toEqual(['left', 'right']);
    expect([textSide('ltr', true), textSide('rtl', true)]).toEqual(['right', 'left']);
  });
});

describe('on the phone’s screens', () => {
  test('no mark beside Labib’s name and no computer badge on a face; a screen reader still hears who it is', () => {
    for (const dir of ['app/(tabs)', 'app/bot', 'app/bot-settings', 'app/group', 'src/ui']) {
      for (const f of readdirSync(join(ROOT, dir)).filter((x) => x.endsWith('.tsx'))) expect(read(`${dir}/${f}`), f).not.toMatch(/LabibAgentBadge|DeviceBadge/);
    }
    for (const f of ['app/(tabs)/index.tsx', 'app/(tabs)/team.tsx', 'app/bot/[id].tsx', 'app/bot-settings/[id].tsx']) expect(read(f), f).toMatch(/accessibilityLabel=\{[^\n]*leaderWords\(/);
    expect(teamEn['team.leader']).toBe('Leader');
    expect(teamAr['team.leader']).toBe('قائد');
  });
});
