import { readFileSync } from 'node:fs';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import {
  DEFAULT_FACE, LabibAvatar, avatarForBot, characterStyle, isPortrait, portraitFor, portraitStyle, resolveStyle, safeId, shapeStyle,
  styleSvg, styleToWire, withExpression, wornStyle, type AvatarStyle,
} from '../src';

const html = (props: Parameters<typeof LabibAvatar>[0]) => renderToStaticMarkup(createElement(LabibAvatar, props));

describe('LabibAvatar', () => {
  it('renders the face\'s SVG in a box of the given size', () => {
    const out = html({ style: shapeStyle('cloud', 7), size: 64, id: 'c1' });
    expect(out).toContain('class="ff-host"');
    expect(out).toContain('style="width:64px;height:64px"');
    expect(out).toContain('<svg class="ff" viewBox="0 0 100 100"');
    expect(out).toContain('id="c1-f"');
    expect(out).toContain('data-state="idle"');
    expect(out).toContain(styleSvg(shapeStyle('cloud', 7), { id: 'c1' }));
  });

  it('defaults to 40 pixels', () => {
    expect(html({ style: DEFAULT_FACE, id: 'd' })).toContain('width:40px;height:40px');
  });

  it('derives the face from the slug when it has no style, and wears the default face with neither', () => {
    expect(html({ slug: 'bot-42', id: 's' })).toContain(styleSvg(portraitFor('bot-42'), { id: 's' }));
    expect(html({ id: 's' })).toContain(styleSvg(DEFAULT_FACE, { id: 's' }));
    expect(html({ style: null, slug: 'bot-42', id: 's' })).toContain(styleSvg(portraitFor('bot-42'), { id: 's' }));
  });

  it('shows what the agent is doing, and moves all the time only while it works or waits', () => {
    const thinking = html({ style: characterStyle('malu'), activity: { turn: 'thinking' }, id: 't' });
    expect(thinking).toContain('data-state="thinking"');
    expect(thinking).toContain('class="ff-thinking"');
    expect(thinking).toContain('data-animate="always"');
    const working = html({ style: characterStyle('malu'), activity: { turn: 'working' }, id: 'k' });
    expect(working).toContain('data-state="working"');
    expect(working).toContain('class="ff-cog"');
    expect(working).toContain('data-animate="always"');
    const writing = html({ style: characterStyle('malu'), activity: { turn: 'writing' }, id: 'w' });
    expect(writing).toContain('class="ff-pencil"');
    expect(writing).toContain('data-animate="always"');
    const waiting = html({ style: characterStyle('malu'), activity: { turn: 'writing', waiting: true }, id: 'n' });
    expect(waiting).toContain('class="ff-ping"');
    const unread = html({ style: characterStyle('malu'), activity: { unread: true }, id: 'u' });
    expect(unread).toContain('class="ff-ping"');
    expect(unread).not.toContain('data-animate');
    const failed = html({ style: characterStyle('malu'), activity: { failed: true }, id: 'f' });
    expect(failed).toContain('data-state="failed"');
    const asleep = html({ style: characterStyle('malu'), activity: { asleep: true }, id: 'a' });
    expect(asleep).toContain('class="ff-zzz"');
    const idle = html({ style: characterStyle('malu'), id: 'i' });
    expect(idle).not.toContain('data-animate');
  });

  it('lets a given state and animate flag win over the activity', () => {
    const out = html({ style: characterStyle('malu'), activity: { turn: 'thinking' }, state: 'wink', animate: false, id: 'x' });
    expect(out).toContain('data-state="wink"');
    expect(out).not.toContain('data-animate');
    expect(html({ style: characterStyle('malu'), animate: true, id: 'y' })).toContain('data-animate="always"');
  });

  it('is decoration without a title and an image with one', () => {
    expect(html({ style: DEFAULT_FACE, id: 'a' })).toContain('aria-hidden="true"');
    const titled = html({ style: DEFAULT_FACE, title: 'Lamia', id: 'a' });
    expect(titled).toContain('role="img"');
    expect(titled).toContain('aria-label="Lamia"');
    expect(titled).toContain('title="Lamia"');
    expect(titled).not.toContain('<span class="ff-host" aria-hidden');
  });

  it('adds the caller\'s class, a frame, the greeting and the studio transition', () => {
    const out = html({ style: DEFAULT_FACE, className: 'mine', framed: true, greet: true, enter: 'pop', id: 'g' });
    expect(out).toContain('class="ff-host ff-enter-pop mine"');
    expect(out).toContain('data-greet=""');
    expect(out).toContain('height="100" rx="0"'); // the background fills the square
    expect(html({ style: DEFAULT_FACE, enter: 'cut', id: 'g' })).toContain('class="ff-host"');
  });

  it('gives each face its own filter ids, even two with the same style, and keeps them to safe characters', () => {
    const two = renderToStaticMarkup(createElement('div', null, createElement(LabibAvatar, { style: DEFAULT_FACE }), createElement(LabibAvatar, { style: DEFAULT_FACE })));
    const ids = [...two.matchAll(/<clipPath id="([^"]+)-c"/g)].map((m) => m[1]);
    expect(ids).toHaveLength(2);
    expect(new Set(ids).size).toBe(2);
    for (const id of ids) expect(id).toMatch(/^[A-Za-z0-9_-]+$/);
    const hostile = html({ style: DEFAULT_FACE, id: 'a"><script>x</script>' });
    expect(hostile).not.toContain('<script');
    expect(safeId('a"><b')).toBe('a___b');
  });

  it('renders a face for every style a bot can wear', () => {
    for (const style of [characterStyle('nexo'), shapeStyle('square'), withExpression(shapeStyle('owl', 0), 'sleepy')]) {
      const out = html({ style, id: 'k' });
      expect(out.match(/class="ff-eye"/g)).toHaveLength(2);
    }
  });
});

describe('avatar.css', () => {
  const css = readFileSync(new URL('../src/avatar.css', import.meta.url), 'utf8');

  it('animates only when the person has not asked for reduced motion', () => {
    const outside = css.replace(/@media \(prefers-reduced-motion: no-preference\) \{[\s\S]*\n\}\n/, '');
    expect(css).toContain('@media (prefers-reduced-motion: no-preference)');
    expect(outside).not.toMatch(/animation:/);
    expect(css).toContain(':root:not([data-motion="reduce"])');
  });

  it('has a keyframe for every motion the face uses', () => {
    for (const name of ['ff-breathe', 'ff-blink', 'ff-wink', 'ff-dots', 'ff-ink', 'ff-write', 'ff-ping', 'ff-float', 'ff-pop', 'ff-flip', 'ff-warp', 'ff-dissolve', 'ff-turn', 'ff-appear']) {
      expect(css, name).toContain(`@keyframes ${name}`);
      expect(css, name).toMatch(new RegExp(`animation(-name)?:[^;]*${name}`));
    }
  });

  it('styles the classes the markup writes', () => {
    const svg = styleSvg(characterStyle('malu'), { id: 'z', state: 'writing' });
    for (const cls of ['ff-body', 'ff-eye', 'ff-ink', 'ff-pencil']) {
      expect(svg).toContain(`class="${cls}"`);
      expect(css).toContain(`.${cls}`);
    }
    expect(css).toContain('.ff-host');
  });

  it('turns the cog, and brings a new mark in even while the window is away', () => {
    const svg = styleSvg(portraitStyle('man-1'), { id: 'z', state: 'working' });
    for (const cls of ['ff-cog', 'ff-badge']) {
      expect(svg).toContain(`class="${cls}"`);
      expect(css).toContain(`.${cls} {`);
    }
    // the app pauses the faces' loops while the window is away; a mark coming in once must not stop on its first frame
    expect(css).toMatch(/\.ff-badge \{[^}]*animation-play-state: running !important;/);
  });
});

describe('avatarForBot', () => {
  it('uses the saved style when there is one', () => {
    const saved = portraitStyle('woman-6', 23);
    expect(avatarForBot({ id: 'b1', avatarStyle: saved })).toEqual(saved);
    expect(avatarForBot({ id: 'b1', avatarStyle: styleToWire(saved), color: '#ff0000' })).toEqual(saved);
    expect(avatarForBot({ id: 'b1', avatarStyle: { character: 'fred', expression: 'own' } })).toEqual(wornStyle(characterStyle('fred')));
  });

  it('derives a character from the bot id when it has none', () => {
    for (let n = 0; n < 30; n++) {
      expect(avatarForBot({ id: `bot-${n}` })).toEqual(portraitFor(`bot-${n}`));
      expect(avatarForBot({ id: `bot-${n}`, avatarStyle: null })).toEqual(portraitFor(`bot-${n}`));
      expect(avatarForBot({ id: `bot-${n}`, avatarStyle: undefined, color: null })).toEqual(portraitFor(`bot-${n}`));
    }
  });

  it('falls back to the derived face when the saved style breaks the rules', () => {
    for (const broken of [{ shape: 'blob' }, { character: 'fred', colour: 3 }, {}, 'owl', 7, { shape: 'owl', eye_size: 5 }]) {
      expect(avatarForBot({ id: 'b2', avatarStyle: broken })).toEqual(portraitFor('b2'));
    }
  });

  it('turns AppuBot\'s colour into the nearest background', () => {
    const red = avatarForBot({ id: 'b3', color: '#FF4A5A' });
    expect(isPortrait(red.character)).toBe(true);
    expect(red.character).toBe(portraitFor('b3').character);
    expect(red.colour).toBe(15);
    expect(avatarForBot({ id: 'b3', color: 'chartreuse' })).toEqual(portraitFor('b3'));
    expect(avatarForBot({ id: 'b3', color: '' })).toEqual(portraitFor('b3'));
    expect(avatarForBot({ id: 'b3', color: ' #16C47A ' }).colour).toBe(13);
  });

  it('always gives a face that draws', () => {
    for (let n = 0; n < 50; n++) {
      const style: AvatarStyle = avatarForBot({ id: `id-${n}` });
      expect(styleSvg(style, { id: 'q' })).toMatch(/^<svg /);
      expect(resolveStyle(style).shape).toBeTruthy();
    }
  });
});
