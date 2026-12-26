import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { avatarForBot, isPortrait, portraitFor, portraitStyle, shapeStyle, styleSvg } from '@labib/avatar';
import { BotAvatar, activityOf, faceOf, type BotFace } from '../src/BotAvatar';

const html = (props: Parameters<typeof BotAvatar>[0]) => renderToStaticMarkup(createElement(BotAvatar, props));
const bot = (over: Partial<BotFace> = {}): BotFace => ({ id: 'bot_123', shape: 'circle', color: '#ee7944', ...over });

describe('which face a bot wears', () => {
  it('is its saved style', () => {
    const saved = portraitStyle('woman-2', 14);
    expect(faceOf({ bot: bot({ avatarStyle: saved }) })).toEqual(saved);
    // one saved before the characters is worn as one of them
    expect(isPortrait(faceOf({ bot: bot({ avatarStyle: shapeStyle('pebble', 8) }) }).character)).toBe(true);
  });

  it('is derived from its id when it has none, and never an orange shape for AppuBot\'s default colour', () => {
    expect(faceOf({ bot: bot() })).toEqual(portraitFor('bot_123'));
    expect(faceOf({ bot: bot({ id: 'bot_456' }) })).toEqual(portraitFor('bot_456'));
  });

  it('turns a colour somebody chose into its nearest background', () => {
    expect(faceOf({ bot: bot({ color: '#2E8EFF' }) })).toEqual(avatarForBot({ id: 'bot_123', color: '#2E8EFF' }));
    expect(faceOf({ bot: bot({ color: '#2E8EFF' }) }).colour).toBe(14);
  });

  it('is derived from what a look is made of when there is no bot (a preview, an export, the welcome pages): the same each time', () => {
    const a = faceOf({ shape: 'cloud', color: '#FF7A1F' });
    expect(faceOf({ shape: 'cloud', color: '#FF7A1F' })).toEqual(a);
    expect(faceOf({ shape: 'circle', color: '#FF7A1F' })).not.toEqual(a);
    expect(isPortrait(faceOf({ figure: 'drop', color: '#16C47A' }).character)).toBe(true);
  });

  it('keeps a bot with no id (the part of a bot a look has) to the same rule', () => {
    const a = faceOf({ bot: { shape: 'hex', color: '#16C47A', characterId: undefined } });
    expect(a).toEqual(faceOf({ bot: { shape: 'hex', color: '#16C47A', characterId: undefined } }));
  });

  it('is not the bot\'s own when a preview gives a figure or a shape over it', () => {
    const saved = portraitStyle('man-1');
    expect(faceOf({ bot: bot({ avatarStyle: saved }), shape: 'cloud' })).not.toEqual(saved);
  });

  it('wears the happy expression for the app\'s happy eyes', () => {
    expect(faceOf({ color: '#FF7A1F', happy: true }).expression).toBe('happy');
  });
});

describe('what the face does', () => {
  it('maps AppuBot\'s moods to the face\'s activity', () => {
    expect(activityOf('working')).toEqual({ turn: 'thinking' });
    expect(activityOf('needs-you')).toEqual({ waiting: true });
    expect(activityOf('rest')).toEqual({});
  });

  it('thinks while the bot works, waits while it needs you, and is idle at rest', () => {
    expect(html({ bot: bot(), mood: 'working' })).toContain('data-state="thinking"');
    expect(html({ bot: bot(), mood: 'needs-you' })).toContain('data-state="notification"');
    expect(html({ bot: bot(), mood: 'rest' })).toContain('data-state="idle"');
    // the presence badge sets the mood too
    expect(html({ bot: bot(), presence: 'working' })).toContain('data-state="thinking"');
    expect(html({ bot: bot(), presence: 'needs-you' })).toContain('data-state="notification"');
  });

  it('moves all the time only while it works or waits, and `still` stops it', () => {
    expect(html({ bot: bot(), mood: 'working' })).toContain('data-animate="always"');
    expect(html({ bot: bot(), mood: 'needs-you' })).toContain('data-animate="always"');
    expect(html({ bot: bot() })).not.toContain('data-animate');
    expect(html({ bot: bot(), mood: 'working', still: true })).not.toContain('data-animate');
  });

  it('draws the face\'s SVG, sized as asked, with the badge in a logical corner', () => {
    const out = html({ bot: bot({ avatarStyle: shapeStyle('cloud', 7) }), size: 40, presence: 'working' });
    expect(out).toContain('width:40px;height:40px');
    expect(out).toContain('class="lb-bot"');
    expect(out).toContain('class="lb-bot-dot" data-presence="working"');
    expect(out).toContain(styleSvg(shapeStyle('cloud', 7), { id: 'x' }).slice(0, 60));
    expect(html({ bot: bot(), size: 40 })).not.toContain('lb-bot-dot');
  });

  it('draws no AppuBot robot: none of its classes, its visor or its glass', () => {
    for (const p of [{ bot: bot() }, { shape: 'hex' as const, color: '#FF4A5A' }, { color: '#FF7A1F', happy: true }, { bot: bot(), mood: 'working' as const }]) {
      expect(html(p)).not.toMatch(/ab-bot|visor|glass|ab-bot-eye/);
    }
  });

  it('gives each face ids of its own, so two of the same bot do not share filters', () => {
    const two = renderToStaticMarkup(createElement('div', null, createElement(BotAvatar, { bot: bot() }), createElement(BotAvatar, { bot: bot() })));
    const ids = [...two.matchAll(/<filter id="([^"]+)"/g)].map((m) => m[1]);
    expect(new Set(ids).size).toBe(ids.length);
  });
});
