/** The Rust crate's own unit tests, ported (catalog, style, derive, live, line, pick, studio, render). */
import { describe, expect, it } from 'vitest';
import {
  AVATAR_STATES, CHARACTERS, COLOURS, BACKDROPS, CURATED, DEFAULT_FACE, KIT_DEFAULT_FACE, PORTRAITS, EXPRESSIONS, EYE_SIZE_MAX, EYE_SIZE_MIN, FACES, KIT_SHAPES,
  PICKER_SHAPES, SHAPES, TRANSITIONS, bodyKey, characterStyle, checkStyle, colourForSlot, derivedStyle, faceOf, fluffySvg, hash, hex,
  avatarForBot, currentStyle, lenient, live, nearestSlot, parseFaceLine, parseHex, parseLine, parseStyle, resolveStyle, shade, shapeStyle,
  studio, styleToWire, surprise, surpriseRandom, swatchOf, withExpression, withEyeSize, writeFaceLine, writeLine,
  PAGE_SWATCHES, body, bodyPath, desaturate, isPortrait, nearestBackdrop, portraitFor, portraitStyle, styleSvg, wornStyle,
  type Activity, type AvatarState, type AvatarStyle, type Shape,
} from '../src';
import { OWL_BEAK, OWL_BEAK_LINE, OWL_BROW, eyeShape, eyes } from '../src/render';
import { plain, roundAway } from '../src/num';

const svgOf = (style: AvatarStyle, state: AvatarState = 'idle', id = 'x', framed = false) =>
  fluffySvg(resolveStyle(style, 0), { id, state, framed });

describe('catalog (catalog.test.ts: the lists are the backend\'s)', () => {
  it('has the kit\'s lists, in its order', () => {
    expect(CHARACTERS.join()).toBe('nexo,vita,cloe,malu,yoshi,fred');
    expect(SHAPES.join()).toBe('circle,pebble,squircle,capsule,triangle,hexagon,cloud,droplet,square,diamond,pentagon,owl');
    expect(KIT_SHAPES).toEqual(SHAPES.slice(0, 11));
    // the owl is drawn (the crate's list) but no longer offered (the owner, wave 2 item 9)
    expect(PICKER_SHAPES).toEqual(KIT_SHAPES);
    expect(PICKER_SHAPES).not.toContain('owl');
    expect(EXPRESSIONS.join()).toBe('own,neutral,attentive,surprised,excited,happy,laughing,angry,sad,scared,suspicious,confused,curious,proud,shy,unimpressed,sleepy');
    expect(COLOURS).toHaveLength(24); // the kit's twelve, sage, then the backgrounds behind the owner's characters
    expect(FACES).toHaveLength(EXPRESSIONS.length - 1);
    expect(faceOf('own')).toBeNull();
    for (const f of FACES) expect(faceOf(f)).toBe(f);
    expect(AVATAR_STATES.join()).toBe('idle,wink,wideEyes,thinking,writing,notification,asleep,failed,working');
    expect(TRANSITIONS.join()).toBe('flip,pop,warp,dissolve,cut');
  });
});

describe('style', () => {
  const read = (json: string) => parseStyle(JSON.parse(json));

  it('keeps the rules', () => {
    expect(read('{"character":"nexo","shape":null,"colour":null,"expression":"own"}')).toEqual({ ok: true, style: characterStyle('nexo') });
    expect(read('{"character":"nexo"}')).toEqual({ ok: true, style: characterStyle('nexo') });
    expect(read('{"shape":"cloud","colour":5,"expression":"happy","eye_size":1.3}')).toEqual({
      ok: true, style: withEyeSize(withExpression(shapeStyle('cloud', 5), 'happy'), 1.3),
    });
    expect(read('{"shape":"cloud","expression":"own","eyeSize":0.7}')).toMatchObject({ ok: true });
    for (const bad of [
      '{"character":"nexo","shape":"cloud","expression":"own"}',
      '{"expression":"own"}',
      '{"character":"nexo","colour":3,"expression":"own"}',
      '{"shape":"cloud","colour":13,"expression":"own"}',
      '{"shape":"cloud","colour":-1,"expression":"own"}',
      '{"shape":"cloud","expression":"grumpy"}',
      '{"shape":"blob","expression":"own"}',
      '{"character":"bob","expression":"own"}',
      '{"shape":"cloud","expression":"own","eye_size":0.69}',
      '{"shape":"cloud","expression":"own","eye_size":1.61}',
      '{"shape":"cloud","expression":"own","eye_size":null}',
    ]) expect(read(bad).ok, bad).toBe(false);
    expect(read('{"shape":"cloud","expression":"own","eye_size":1.6}').ok).toBe(true);
    expect(parseStyle(null).ok).toBe(false);
    expect(parseStyle([]).ok).toBe(false);
    expect(parseStyle('owl').ok).toBe(false);
  });

  it('says which rule a style breaks', () => {
    expect(checkStyle({ ...characterStyle('fred'), shape: 'cloud' })).toBe('oneBody');
    expect(checkStyle({ ...characterStyle('fred'), colour: 3 })).toBe('characterColour');
    expect(checkStyle(shapeStyle('cloud', 13))).toBe('swatch'); // LABIB: 12 is sage
    expect(checkStyle(shapeStyle('cloud', 1.5))).toBe('swatch');
    expect(checkStyle(withEyeSize(shapeStyle('cloud'), NaN))).toBe('eyeSize');
    expect(checkStyle(shapeStyle('cloud', 11))).toBeNull();
  });

  it('reads back as it was written', () => {
    const style = withEyeSize(withExpression(shapeStyle('diamond', 11), 'sleepy'), 0.85);
    expect(JSON.stringify(styleToWire(style))).toBe('{"character":null,"shape":"diamond","colour":11,"expression":"sleepy","eye_size":0.85}');
    expect(parseStyle(JSON.parse(JSON.stringify(styleToWire(style))))).toEqual({ ok: true, style });
  });

  it('reads a broken style in a record as none, so the file still loads', () => {
    expect(lenient({ shape: 'blob' })).toBeNull();
    expect(lenient(undefined)).toBeNull();
    expect(lenient(null)).toBeNull();
    expect(lenient({ character: 'fred', expression: 'own' })).toEqual(wornStyle(characterStyle('fred')));
  });
});

// LABIB: the owner's twenty characters, 2026-12-26
describe('the owner\'s characters', () => {
  it('are twenty, each on its own background or on one of twelve: his eleven and Labib\'s sage', () => {
    expect(PORTRAITS).toHaveLength(20);
    expect(BACKDROPS.map((n) => COLOURS[n])).toEqual([
      '#5a8f7b', '#527999', '#9e5a63', '#b07d5b', '#7a7296', '#649bb5', '#a3738b', '#b5a46d', '#4a8b8c', '#b3726b', '#e2e5e9', '#6e9072',
    ]);
    for (const p of PORTRAITS) {
      expect(BACKDROPS).toContain(swatchOf(portraitStyle(p))); // the one it comes on is one of them too
      expect(checkStyle(portraitStyle(p))).toBeNull();
      for (const b of BACKDROPS) expect(checkStyle(portraitStyle(p, b))).toBeNull();
      expect(checkStyle(portraitStyle(p, 3))).toBe('backdrop');
    }
  });

  it('save, read back and write on a catalogue line with their background', () => {
    const s = portraitStyle('woman-3', 23);
    expect(lenient(styleToWire(s))).toEqual(s);
    expect(writeLine(s)).toBe('character=woman-3 colour=23');
    expect(parseLine('character=woman-3 colour=23')).toEqual({ ok: true, style: s });
    expect(parseLine('character=woman-3 colour=3').ok).toBe(false);
  });

  it('keep the person and change only the tile when a background is picked', () => {
    const s = studio.pickColour(portraitStyle('man-4'), 14);
    expect(s).toEqual(portraitStyle('man-4', 14));
    const drawn = (x: AvatarStyle) => styleSvg(x, { id: 'p' });
    const person = (svg: string) => /<image [^>]+>/.exec(svg)?.[0];
    expect(person(drawn(s))).toBe(person(drawn(portraitStyle('man-4'))));
    expect(drawn(s)).toContain('fill="#527999"');
    expect(drawn(portraitStyle('man-4'))).toContain('fill="#b5a46d"');
    // picked again, the character stands as it was drawn
    expect(studio.pickCharacter(s, 'man-4')).toEqual(portraitStyle('man-4'));
  });

  it('each have a picture of their own', () => {
    const pictures = PORTRAITS.map((p) => /base64,([^"]+)"/.exec(styleSvg(portraitStyle(p), { id: 'p' }))![1]!);
    expect(new Set(pictures).size).toBe(20);
    for (const p of pictures) expect(Buffer.from(p, 'base64').subarray(8, 12).toString()).toBe('WEBP');
  });

  it('show what the agent does without touching the person, on any background', () => {
    const at = (state: AvatarState) => styleSvg(portraitStyle('man-3', 23), { id: 'p', state });
    expect(at('thinking')).toContain('class="ff-thinking"');
    expect(at('writing')).toContain('class="ff-ink"');
    expect(at('notification')).toContain('class="ff-ping"');
    expect(at('asleep')).toContain('class="ff-zzz"');
    expect(at('working')).toContain('class="ff-cog"');
    expect(at('idle')).not.toMatch(/ff-(thinking|ink|ping|zzz|cog|badge)/);
    // a changed mark comes in: each stands in the group avatar.css brings in
    for (const state of ['thinking', 'writing', 'notification', 'asleep', 'working'] as const) expect(at(state)).toContain('<g class="ff-badge">');
    // every face, the kit's old ones too, has the cog of a tool at work
    for (const p of PORTRAITS) expect(styleSvg(portraitStyle(p), { id: 'p', state: 'working' })).toContain('class="ff-cog"');
    expect(fluffySvg(resolveStyle(characterStyle('fred'), 0), { id: 'k', state: 'working' })).toContain('class="ff-cog"');
  });

  it('are what every agent wears: a bot without a face, and one saved with the kit, always the same one', () => {
    const seen = new Set<string>();
    for (let n = 0; n < 200; n++) {
      const s = portraitFor(`agent-${n}`);
      expect(portraitFor(`agent-${n}`)).toEqual(s);
      seen.add(s.character!);
    }
    expect(seen.size).toBe(20);
    for (const old of [...CURATED, shapeStyle('cloud'), characterStyle('fred')]) {
      const worn = wornStyle(old);
      expect(isPortrait(worn.character)).toBe(true);
      expect(checkStyle(worn)).toBeNull();
      expect(wornStyle(worn)).toBe(worn);
      expect(lenient(old)).toEqual(worn);
    }
    expect(wornStyle(shapeStyle('cloud', 7)).colour).toBe(14); // the blue cloud stands on blue
    // softer than the colours they stand for, so matched by hue: each is its own nearest, a bright pink the dusty pink
    for (const n of BACKDROPS) expect(nearestBackdrop(Number.parseInt(COLOURS[n]!.slice(1), 16))).toBe(n);
    expect([0xe83f9a, 0xe8383f, 0x9a6440, 0x3b7be8, 0x36c26a, 0x4a4a55, 0xffffff].map(nearestBackdrop)).toEqual([19, 15, 16, 14, 13, 23, 23]);
  });
});

describe('derive', () => {
  it('is stable for one handle and differs across handles', () => {
    expect(derivedStyle('support-copilot')).toEqual(derivedStyle('support-copilot'));
    const faces = new Set(Array.from({ length: 40 }, (_, n) => JSON.stringify(derivedStyle(`agent-${n}`))));
    expect(faces.size).toBeGreaterThan(20);
  });

  it('is a character or a shape, never both, and keeps the rules', () => {
    for (let n = 0; n < 60; n++) {
      const s = derivedStyle(`agent-${n}`);
      expect((s.character === null) !== (s.shape === null)).toBe(true);
      expect(checkStyle(s)).toBeNull();
    }
  });

  it('wears the colour the agent menu picked', () => {
    for (let n = 0; n < 30; n++) {
      const s = derivedStyle(`agent-${n}`, 3);
      expect(s.character).toBeNull();
      expect(s.colour).toBe(colourForSlot(3));
    }
    expect(derivedStyle('agent-0', 0)).toEqual(derivedStyle('agent-0'));
  });

  it('maps the ten slots onto distinct swatches and a colour finds its nearest hue', () => {
    expect(new Set(Array.from({ length: 10 }, (_, i) => colourForSlot(i + 1))).size).toBe(10);
    expect(colourForSlot(nearestSlot(0x3fa56b))).toBe(5);
    expect(colourForSlot(nearestSlot(0x3b82d6))).toBe(7);
    expect(colourForSlot(nearestSlot(0xd6493b))).toBe(2);
    for (let slot = 1; slot <= 10; slot++) expect(nearestSlot(parseHex(COLOURS[colourForSlot(slot)] ?? '') ?? 0)).toBe(slot);
  });

  it('hashes as FNV-1a over UTF-16 code units', () => {
    expect(hash('')).toBe(0x811c9dc5);
    expect(hash('a')).toBe(0xe40c292c);
    expect(hash('🦉')).toBe(hash('🦉'));
  });
});

describe('live', () => {
  const state = (a: Activity) => { const l = live(a); return [l.state, l.animate]; };

  it('follows the agent', () => {
    expect(state({})).toEqual(['idle', false]);
    expect(state({ turn: 'thinking' })).toEqual(['thinking', true]);
    expect(state({ turn: 'writing' })).toEqual(['writing', true]);
    expect(state({ turn: 'writing', waiting: true })).toEqual(['notification', true]);
    expect(state({ unread: true, failed: true })).toEqual(['notification', false]);
    expect(state({ unread: true, turn: 'thinking' })).toEqual(['thinking', true]);
    expect(state({ asleep: true, failed: true })).toEqual(['asleep', false]);
    expect(state({ failed: true })).toEqual(['failed', false]);
  });
});

describe('line', () => {
  it('reads and writes a face line', () => {
    const fred = parseLine('character=fred expression=happy');
    expect(fred).toEqual({ ok: true, style: withExpression(characterStyle('fred'), 'happy') });
    const cloud = parseLine('shape=cloud colour=7 expression=curious eyes=1.1');
    expect(cloud).toEqual({ ok: true, style: withEyeSize(withExpression(shapeStyle('cloud', 7), 'curious'), 1.1) });
    for (const r of [fred, cloud, parseLine('shape=square')]) {
      if (!r.ok) throw new Error('unreachable');
      expect(parseLine(writeLine(r.style))).toEqual(r);
    }
    for (const bad of [
      '', 'character=fred shape=cloud', 'character=fred colour=3', 'shape=cloud colour=13', 'shape=blob',
      'shape=cloud mood=happy', 'shape=cloud shape=circle', 'shape=cloud eyes=2', 'shape=cloud expression',
    ]) expect(parseLine(bad).ok, bad).toBe(false);
  });

  it('reads the catalogue\'s own examples', () => {
    expect(parseFaceLine('face: character=yoshi expression=attentive')).toEqual({
      ok: true, style: withExpression(characterStyle('yoshi'), 'attentive'),
    });
    expect(parseFaceLine('face: shape=pebble colour=8 expression=happy')).toEqual({
      ok: true, style: withExpression(shapeStyle('pebble', 8), 'happy'),
    });
    expect(parseFaceLine('  face:shape=owl colour=0')).toEqual({ ok: true, style: shapeStyle('owl', 0) });
    expect(writeFaceLine(shapeStyle('pebble', 8))).toBe('face: shape=pebble colour=8');
    expect(parseFaceLine('face: ').ok).toBe(false);
  });
});

describe('pick', () => {
  it('has curated looks that keep the rules and are all different, with no grey', () => {
    expect(CURATED).toHaveLength(25);
    CURATED.forEach((c, i) => {
      expect(checkStyle(c), String(i)).toBeNull();
      expect(c.colour === null || (c.colour !== 10 && c.colour !== 11), `${i}: no grey`).toBe(true);
      for (const d of CURATED.slice(i + 1)) expect(c).not.toEqual(d);
    });
    for (const s of PAGE_SWATCHES) expect(s).toBeLessThan(COLOURS.length);
  });

  // LABIB: the owner, 2026-12-15
  it('offers Labib\'s sage, the logo\'s green, after the kit\'s hues, without moving any saved swatch', () => {
    expect(COLOURS[12]).toBe('#6e9072');
    expect(COLOURS.slice(0, 12)).toEqual(['#4a4a55', '#9a6440', '#e8383f', '#f2682a', '#f4c22b', '#36c26a', '#17b3a3', '#3b7be8', '#7b3fe4', '#e83f9a', '#8f8f99', '#d4d4dc']);
    expect([...PAGE_SWATCHES]).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 12]);
    const sage = shapeStyle('circle', 12);
    expect(checkStyle(sage)).toBeNull();
    const back = parseLine(writeLine(sage));
    expect(back.ok && back.style).toEqual(sage);
    expect(checkStyle(shapeStyle('circle', 13))).toBe('swatch');
  });

  it('makes the first character the default face, and keeps the kit\'s dark gray circle for the fixtures', () => {
    expect(DEFAULT_FACE).toEqual(portraitStyle('man-1'));
    expect(KIT_DEFAULT_FACE).toEqual({ character: null, shape: 'circle', colour: 0, expression: 'own', eyeSize: 1 });
    expect(COLOURS[0]).toBe('#4a4a55');
    expect(CURATED[0]).toEqual(KIT_DEFAULT_FACE);
    expect(swatchOf(KIT_DEFAULT_FACE)).toBe(0);
    expect(swatchOf(DEFAULT_FACE)).toBe(19); // the background it comes on
    for (const s of [DEFAULT_FACE, KIT_DEFAULT_FACE]) expect(parseLine(writeLine(s))).toEqual({ ok: true, style: s });
  });

  it('always changes the body when it surprises', () => {
    let now: AvatarStyle = { ...CURATED[0]! };
    for (let n = 0; n < 200; n++) {
      const next = surprise(now, n);
      expect(bodyKey(next)).not.toEqual(bodyKey(now));
      expect(checkStyle(next)).toBeNull();
      now = next;
    }
  });

  it('surprises from an injected random source', () => {
    const now = DEFAULT_FACE;
    const constant = () => 0.25;
    expect(surpriseRandom(now, constant)).toEqual(surpriseRandom(now, constant));
    const seen = new Set<string>();
    let seed = 7;
    const lcg = () => ((seed = (seed * 1664525 + 1013904223) % 2 ** 32) / 2 ** 32);
    for (let i = 0; i < 50; i++) {
      const next = surpriseRandom(now, lcg);
      expect(isPortrait(next.character)).toBe(true);
      expect(next.character).not.toBe(now.character);
      seen.add(JSON.stringify(next));
    }
    expect(seen.size).toBeGreaterThan(10);
    expect(checkStyle(surpriseRandom(now))).toBeNull();
  });

  it('puts colours and shapes on the page', () => {
    const fred = characterStyle('fred');
    expect(swatchOf(fred)).toBe(4);
    const tinted = studio.pickColour(fred, 7);
    expect(tinted).toEqual({ character: null, shape: 'hexagon', colour: 7, expression: 'surprised', eyeSize: 1 });
    expect(studio.pickShape(fred, 'cloud').colour).toBe(4);
    expect(studio.pickColour(shapeStyle('cloud', 3), 6)).toEqual(shapeStyle('cloud', 6));
  });
});

describe('studio', () => {
  it('picks a shape, a colour and an expression', () => {
    let s = studio.pickShape(characterStyle('malu'), 'hexagon');
    s = studio.pickColour(s, 5);
    s = studio.pickExpression(s, 'sleepy');
    expect(s).toEqual(withExpression(shapeStyle('hexagon', 5), 'sleepy'));
  });

  it('drops the shape and its colour when a character is picked, and leaves the draft untouched', () => {
    const draft = shapeStyle('cloud', 3);
    expect(studio.pickCharacter(draft, 'vita')).toEqual(characterStyle('vita'));
    expect(draft).toEqual(shapeStyle('cloud', 3));
  });

  it('tints a character\'s body when a colour is picked, keeping its face and eyes', () => {
    const fred = withEyeSize(characterStyle('fred'), 1.3);
    expect(studio.pickColour(fred, 7)).toEqual(withEyeSize(withExpression(shapeStyle('hexagon', 7), 'surprised'), 1.3));
    expect(studio.pickColour(withExpression(characterStyle('malu'), 'happy'), 1)).toEqual(withExpression(shapeStyle('circle', 1), 'happy'));
    for (const c of CHARACTERS) for (let colour = 0; colour < 12; colour++) {
      const s = studio.pickColour(characterStyle(c), colour);
      expect(checkStyle(s)).toBeNull();
      expect(s.colour).toBe(colour);
    }
  });

  it('tints a shape with the colour the face shows', () => {
    expect(studio.pickShape(shapeStyle('cloud', 3), 'diamond').colour).toBe(3);
    expect(studio.tint(characterStyle('fred'))).toBe(4);
    expect(studio.tint(characterStyle('malu'))).toBe(8);
    expect(studio.tint(shapeStyle('owl'))).toBe(8);
  });

  it('moves the eye size in steps within the range', () => {
    const s = characterStyle('vita');
    expect(studio.setEyeSize(s, 1.3).eyeSize).toBe(1.3);
    expect(studio.setEyeSize(s, 1.32).eyeSize).toBe(1.3);
    expect(studio.setEyeSize(s, 3).eyeSize).toBe(EYE_SIZE_MAX);
    expect(studio.setEyeSize(s, 0).eyeSize).toBe(EYE_SIZE_MIN);
    expect(studio.setEyeSize(s, 1.15).eyeSize).toBe(1.15);
  });

  it('changes the body number with the body only', () => {
    const s = shapeStyle('cloud', 3);
    expect(studio.bodyNumber(s)).toBe(studio.bodyNumber(studio.pickExpression(s, 'happy')));
    expect(studio.bodyNumber(s)).not.toBe(studio.bodyNumber(studio.pickColour(s, 4)));
    expect(studio.bodyNumber(s)).not.toBe(studio.bodyNumber(studio.pickShape(s, 'square')));
    expect(studio.bodyNumber(characterStyle('nexo'))).not.toBe(studio.bodyNumber(characterStyle('vita')));
  });

  it('never offers or surprises with the owl', () => {
    expect('pickOwl' in studio).toBe(false);
    let now: AvatarStyle = KIT_DEFAULT_FACE;
    for (let n = 0; n < 2000; n++) {
      now = surprise(now, n);
      expect(now.shape, String(n)).not.toBe('owl');
    }
  });
});

describe('a saved owl (wave 2 item 9)', () => {
  it('reads as one of the owner\'s characters, wherever a record\'s style is read; the kit alone draws the circle', () => {
    const owl = { character: null, shape: 'owl', colour: 5, expression: 'happy', eye_size: 1.2 } as const;
    expect(isPortrait(lenient(owl)?.character)).toBe(true);
    expect(lenient(owl)?.colour).toBe(13); // green stays green
    expect(isPortrait(avatarForBot({ id: 'b1', avatarStyle: { shape: 'owl', colour: 0 } }).character)).toBe(true);
    expect(currentStyle(shapeStyle('owl', 5))).toEqual(shapeStyle('circle', 5));
    expect(currentStyle(characterStyle('fred'))).toEqual(characterStyle('fred'));
    const cloud = shapeStyle('cloud', 3);
    expect(currentStyle(cloud)).toBe(cloud);
  });
});

describe('render', () => {
  it('writes numbers as Rust does (render.rs `javascript_numbers`)', () => {
    expect(plain(-0)).toBe('0');
    expect(plain(5)).toBe('5');
    expect(plain(19.599999999999998)).toBe('19.599999999999998');
    expect(plain(-0.3)).toBe('-0.3');
    expect(plain(1e-7)).toBe('0.0000001');
    expect(plain(1.5e-7)).toBe('0.00000015');
    expect(plain(-2.5e-10)).toBe('-0.00000000025');
    expect(plain(1e21)).toBe('1000000000000000000000');
    expect(plain(1.5e22)).toBe('15000000000000000000000');
    expect(roundAway(-2.5)).toBe(-3);
    expect(roundAway(2.5)).toBe(3);
  });

  it('resolves a character to its own body, colour and face', () => {
    const nexo = resolveStyle(characterStyle('nexo'), 0);
    expect([nexo.shape, nexo.colour, nexo.face]).toEqual(['squircle', 0xf25a24, 'angry']);
    expect(resolveStyle(withExpression(characterStyle('nexo'), 'happy'), 0).face).toBe('happy');
  });

  it('tints a shape with its swatch or the fallback', () => {
    const cloud = resolveStyle(shapeStyle('cloud', 5), 0);
    expect([cloud.shape, cloud.colour, cloud.face]).toEqual(['cloud', 0x36c26a, 'neutral']);
    expect(resolveStyle(shapeStyle('cloud'), 0x123456).colour).toBe(0x123456);
    const odd = resolveStyle({ ...shapeStyle('circle'), shape: null, colour: 99 }, 0x123456);
    expect([odd.shape, odd.colour]).toEqual(['circle', 0x123456]);
  });

  const circle = (state: AvatarState, framed = false) =>
    fluffySvg({ shape: 'circle', colour: 0x7c3aed, face: 'neutral', turn: null, eyeSize: 1 }, { id: 't', state, framed });

  it('draws every character, shape and expression with two eyes', () => {
    const styles: AvatarStyle[] = [
      ...CHARACTERS.map((c) => characterStyle(c)),
      ...SHAPES.map((s) => shapeStyle(s, 3)),
      ...EXPRESSIONS.map((e) => withExpression(characterStyle('malu'), e)),
    ];
    for (const s of styles) {
      const markup = svgOf(s);
      expect(markup.split('class="ff-eye"').length - 1, JSON.stringify(s)).toBe(2);
      expect(markup).toContain('filter="url(#x-f)"');
    }
  });

  it('scopes its filter and gradient to the id it is given', () => {
    expect(circle('idle')).toContain('<radialGradient id="t-g"');
    expect(circle('idle')).toContain('<filter id="t-f"');
  });

  it('draws each state over the face', () => {
    expect(circle('thinking')).toContain('class="ff-thinking"');
    expect(circle('notification')).toContain('class="ff-ping"');
    expect(circle('asleep')).toContain('class="ff-zzz"');
    expect(circle('wink')).toContain('height="6.4"');
    expect(circle('wideEyes')).toContain('height="29.4"');
    expect(circle('failed')).not.toContain('#7c3aed');
    expect(circle('writing')).toContain('class="ff-pencil"');
    expect(circle('writing')).toContain('class="ff-ink"');
    for (const overlay of ['ff-thinking', 'ff-ping', 'ff-zzz', 'ff-pencil']) expect(circle('idle')).not.toContain(overlay);
    expect(circle('failed')).toContain('data-state="failed"');
  });

  it('drops the eyes to the page while writing', () => {
    const y = (m: string) => Number(/class="ff-eye" x="[^"]*" y="([^"]*)"/.exec(m)?.[1]);
    expect(y(circle('writing'))).toBeGreaterThan(y(circle('idle')));
  });

  it('puts a soft disc behind a framed face only', () => {
    expect(circle('idle', true)).toContain('<circle cx="50" cy="50" r="50"');
    expect(circle('idle', false)).not.toContain('r="50"');
  });

  it('scales the eyes by the style\'s size within the slider\'s range', () => {
    const h = (size: number) => Number(/class="ff-eye" x="[^"]*" y="[^"]*" width="[^"]*" height="([^"]*)"/.exec(
      svgOf(withEyeSize(withExpression(characterStyle('malu'), 'neutral'), size)))?.[1]);
    expect(h(1.5)).toBeCloseTo(h(1) * 1.5, 9);
    expect(h(9)).toBeCloseTo(h(1) * 1.6, 9);
    expect(h(0.1)).toBeCloseTo(h(1) * 0.7, 9);
  });

  it('turns a slanted eye on a group clear of the blink\'s origin', () => {
    const nexo = svgOf(characterStyle('nexo'), 'idle', 'n');
    expect(nexo.split(')"><rect class="ff-eye"').length - 1).toBe(2);
    expect(nexo.split('<g transform="rotate(').length - 1).toBe(2);
    const eye = nexo.slice(nexo.indexOf('class="ff-eye"'));
    expect(eye.slice(0, eye.indexOf('/>'))).not.toContain('transform=');
  });

  it('stands Vita\'s hexagon on a corner and leaves the bare shape flat', () => {
    expect(svgOf(characterStyle('vita'))).toContain('transform="rotate(30 50 52)"');
    expect(svgOf(shapeStyle('hexagon', 4))).not.toContain('rotate(30');
  });

  it('draws the owl with a brow and a beak below its eyes, in every expression, size and state', () => {
    const count = (hay: string, needle: string) => hay.split(needle).length - 1;
    for (const e of EXPRESSIONS) for (const size of [EYE_SIZE_MIN, 1, EYE_SIZE_MAX]) for (const state of AVATAR_STATES) {
      const svg = svgOf(withEyeSize(withExpression(shapeStyle('owl', 1), e), size), state, 'o');
      const at = `${e} ${size} ${state}`;
      expect(svg, at).toContain(body('owl').d);
      expect(count(svg, OWL_BROW), at).toBe(1);
      expect(count(svg, OWL_BEAK), at).toBe(2);
      expect(count(svg, OWL_BEAK_LINE), at).toBe(1);
    }
    const b = body('owl');
    expect(b.eyeY < 60 && b.gap > 12).toBe(true);
    const svg = svgOf(shapeStyle('owl', 1), 'idle', 'o');
    expect(svg).toContain('id="o-k"');
    expect(svg).toContain('id="o-b"');
    const dark = hex(shade(resolveStyle(shapeStyle('owl', 1), 0).colour, -0.5));
    expect(svg).toContain(`<path d="${OWL_BROW}" fill="${dark}"`);
    expect(svg).toContain(`stroke="${dark}"`);
    for (const shape of KIT_SHAPES as Shape[]) {
      const path = bodyPath('o', resolveStyle(shapeStyle(shape, 1), 0));
      expect(path.includes(OWL_BEAK) || path.includes(OWL_BROW), shape).toBe(false);
    }
  });

  it('mixes colours toward white and toward black, and greys a failed face', () => {
    expect(shade(0x808080, 1)).toBe(0xffffff);
    expect(shade(0x808080, -1)).toBe(0);
    expect(shade(0x808080, 0)).toBe(0x808080);
    expect(hex(0x00ff)).toBe('#0000ff');
    const g = desaturate(0xff0000);
    expect(g >> 16).toBeGreaterThan((g >> 8) & 255);
    expect(parseHex('#12')).toBeNull();
    expect(parseHex('123456')).toBeNull();
    expect(parseHex('#12345g')).toBeNull();
    expect(parseHex('#ABCDEF')).toBe(0xabcdef);
  });

  it('puts the eyes where the tables say', () => {
    const [l, r] = eyes('neutral', 'idle', 'circle', 1);
    expect(l.kind === 'rect' && r.kind === 'rect').toBe(true);
    expect(eyeShape({ kind: 'pill', w: 10, h: 20, rot: 0, dx: 0, dy: 0 }, 50, 50, 1)).toEqual({
      kind: 'rect', x: 43, y: 36, w: 14, h: 28, rx: 7, rot: 0, cx: 50, cy: 50,
    });
  });
});

describe('the markup stays safe in a page', () => {
  it('never lets a caller\'s text into the markup except the id, which the component holds to [A-Za-z0-9_-]', () => {
    const markup = svgOf(derivedStyle('<script>alert(1)</script>'), 'idle', 'a-b_9');
    expect(markup).not.toContain('<script');
    expect(markup.startsWith('<svg')).toBe(true);
    expect(markup.endsWith('</svg>')).toBe(true);
  });
});
