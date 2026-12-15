/**
 * The port against the Rust crate itself: test/fixtures/*.json are what labib-avatar prints (a throwaway cargo
 * program outside this repo, with a path dependency on crates/labib-avatar; see test/fixtures/README.txt), and the
 * TypeScript must say exactly the same: the same derived face for the same slug, the same SVG character for
 * character, the same parsed lines.
 */
import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import {
  CURATED, DEFAULT_FACE, PAGE_SWATCHES, bodyKey, colourForSlot, derivedStyle, fluffySvg, hash, live, nearestSlot,
  currentStyle, parseLine, parseStyle, lenient, resolveStyle, sameBody, studio, surprise, swatchOf, writeLine,
  type AvatarState, type AvatarStyle, type Activity,
} from '../src';
import derivedFixture from './fixtures/derived.json';
import linesFixture from './fixtures/lines.json';
import liveFixture from './fixtures/live.json';
import pickFixture from './fixtures/pick.json';
import styleFixture from './fixtures/style.json';
import svgFixture from './fixtures/svg.json';

/** A style as the Rust side saves it (`eye_size`). */
interface Wire { character: string | null; shape: string | null; colour: number | null; expression: string; eye_size: number }
const fromWire = (w: Wire): AvatarStyle => ({
  character: w.character as AvatarStyle['character'],
  shape: w.shape as AvatarStyle['shape'],
  colour: w.colour,
  expression: w.expression as AvatarStyle['expression'],
  eyeSize: w.eye_size,
});

describe('fidelity: derive', () => {
  it('hashes the same strings to the same numbers (UTF-16 code units, unsigned)', () => {
    expect(derivedFixture.hashes.length).toBeGreaterThanOrEqual(50);
    for (const { text, hash: want } of derivedFixture.hashes) expect(hash(text), JSON.stringify(text)).toBe(want);
  });

  it('derives the same style for the same slug (and colour slot)', () => {
    expect(derivedFixture.derived.length).toBeGreaterThanOrEqual(100);
    for (const { slug, slot, style } of derivedFixture.derived) {
      expect(derivedStyle(slug, slot), `${JSON.stringify(slug)} slot ${slot}`).toEqual(fromWire(style as Wire));
    }
  });

  it('maps slots to swatches and colours to their nearest slot as Rust does', () => {
    for (const { slot, swatch } of derivedFixture.slots) expect(colourForSlot(slot)).toBe(swatch);
    for (const { rgb, slot } of derivedFixture.nearest) expect(nearestSlot(rgb), rgb.toString(16)).toBe(slot);
  });
});

describe('fidelity: render', () => {
  const entries = [...svgFixture.full, ...svgFixture.hashed];

  it('has a real grid of cases', () => {
    expect(svgFixture.full.length).toBeGreaterThanOrEqual(20);
    expect(entries.length).toBeGreaterThanOrEqual(800);
  });

  it('resolves every style to the same body, colour, face and turn', () => {
    for (const e of entries) {
      const r = resolveStyle(fromWire(e.style as Wire), e.fallback);
      expect({ shape: r.shape, colour: r.colour, face: r.face, turn: r.turn, eye_size: r.eyeSize }, JSON.stringify(e.style)).toEqual(e.resolved);
    }
  });

  it('draws the same markup, character for character, in whole', () => {
    for (const e of svgFixture.full) {
      const svg = fluffySvg(resolveStyle(fromWire(e.style as Wire), e.fallback), { id: e.id, state: e.state as AvatarState, framed: e.framed });
      expect(svg, `${JSON.stringify(e.style)} ${e.state} ${e.framed}`).toBe(e.svg);
    }
  });

  it('draws the same markup across the whole grid (length and sha-256)', () => {
    const wrong: string[] = [];
    for (const e of svgFixture.hashed) {
      const svg = fluffySvg(resolveStyle(fromWire(e.style as Wire), e.fallback), { id: e.id, state: e.state as AvatarState, framed: e.framed });
      const sha = createHash('sha256').update(svg, 'utf8').digest('hex');
      if (svg.length !== e.length || sha !== e.sha256) wrong.push(`${JSON.stringify(e.style)} ${e.state} ${e.framed} ${e.id}`);
    }
    expect(wrong).toEqual([]);
  });
});

// LABIB: Labib adds a thirteenth swatch, sage (the owner, 2026-12-15): `colour=12` reads as that swatch where the crate
// refuses it, and the swatch errors name 0 to 12. Every other line reads and writes exactly as the crate's.
const SAGE_LINE = 'shape=cloud colour=12';
const labibError = (err: string): string => err.replace('0 to 11', '0 to 12');

describe('fidelity: lines and saved styles', () => {
  it('reads every face line as Rust does, errors included, and writes it back the same', () => {
    expect(linesFixture.parsed.length).toBeGreaterThanOrEqual(50);
    expect(linesFixture.parsed.some((c) => c.text === SAGE_LINE)).toBe(true);
    for (const c of linesFixture.parsed) {
      const got = parseLine(c.text);
      if (c.text === SAGE_LINE) {
        expect(got).toEqual({ ok: true, style: { character: null, shape: 'cloud', colour: 12, expression: 'own', eyeSize: 1 } });
      } else if ('ok' in c) {
        expect(got, JSON.stringify(c.text)).toEqual({ ok: true, style: fromWire(c.ok as Wire) });
        if (got.ok) expect(writeLine(got.style), JSON.stringify(c.text)).toBe(c.written);
      } else {
        expect(got, JSON.stringify(c.text)).toEqual({ ok: false, error: labibError(c.err) });
      }
    }
  });

  it('writes the same line for every style', () => {
    for (const { style, line } of linesFixture.written) expect(writeLine(fromWire(style as Wire)), JSON.stringify(style)).toBe(line);
  });

  it('accepts and refuses the same saved styles', () => {
    for (const c of styleFixture.raw) {
      const got = parseStyle(JSON.parse(c.json));
      // LABIB: swatch 12 is sage here, refused by the crate
      if (JSON.parse(c.json).colour === 12) {
        expect(got.ok && got.style.colour, c.json).toBe(12);
        expect(lenient(JSON.parse(c.json))?.colour, c.json).toBe(12);
        continue;
      }
      if ('ok' in c) expect(got, c.json).toEqual({ ok: true, style: fromWire(c.ok as Wire) });
      else expect(got.ok, c.json).toBe(false);
      expect(lenient(JSON.parse(c.json)) !== null, c.json).toBe('ok' in c);
    }
  });
});

describe('fidelity: live', () => {
  it('shows the same state for all 48 combinations of what the app knows', () => {
    expect(liveFixture.live).toHaveLength(48);
    for (const { activity, state, animate } of liveFixture.live) {
      expect(live(activity as Activity), JSON.stringify(activity)).toEqual({ state, animate });
    }
  });
});

// Labib no longer offers the owl (the owner, wave 2 item 9): where the crate picks or draws it, Labib wears the circle
// in the same colour (`currentStyle`). Everything else is the crate's, exactly.
describe('fidelity: pick and studio', () => {
  it('has the same curated looks, default face and swatches (the owl worn as the circle)', () => {
    expect(CURATED.map((c) => ({ ...c }))).toEqual(pickFixture.curated.map((c) => currentStyle(fromWire(c as Wire))));
    expect({ ...DEFAULT_FACE }).toEqual(currentStyle(fromWire(pickFixture.default_face as Wire)));
    expect([...PAGE_SWATCHES]).toEqual([...pickFixture.page_swatches, 12]); // LABIB: the crate's, then sage
  });

  it('surprises the same way for the same nonce, never with the owl', () => {
    expect(pickFixture.surprises).toHaveLength(25);
    let compared = 0;
    for (const { now, next } of pickFixture.surprises) {
      pickFixture.nonces.forEach((nonce, i) => {
        const got = surprise(fromWire(now as Wire), nonce);
        expect(got.shape, `${JSON.stringify(now)} nonce ${nonce}`).not.toBe('owl');
        const want = currentStyle(fromWire(next[i] as Wire));
        // the crate's owl, worn as the circle, can be the body it started from: Labib then draws again
        if (sameBody(want, fromWire(now as Wire))) return;
        expect(got, `${JSON.stringify(now)} nonce ${nonce}`).toEqual(want);
        compared++;
      });
    }
    expect(compared).toBeGreaterThan(600);
  });

  it('applies the studio pickers the same way', () => {
    expect(pickFixture.studio.length).toBeGreaterThanOrEqual(40);
    for (const row of pickFixture.studio) {
      const s = fromWire(row.style as Wire);
      const at = JSON.stringify(row.style);
      expect(studio.tint(s), at).toBe(row.tint);
      expect(swatchOf(s), at).toBe(row.swatch_of);
      expect(studio.bodyNumber(s), at).toBe(row.body_number);
      expect(bodyKey(s), at).toEqual(row.body_key);
      const characters = ['nexo', 'vita', 'cloe', 'malu', 'yoshi', 'fred'] as const;
      characters.forEach((c, i) => expect(studio.pickCharacter(s, c), `${at} ${c}`).toEqual(fromWire(row.pick_character[i] as Wire)));
      const shapes = ['circle', 'pebble', 'squircle', 'capsule', 'triangle', 'hexagon', 'cloud', 'droplet', 'square', 'diamond', 'pentagon', 'owl'] as const;
      shapes.forEach((c, i) => expect(studio.pickShape(s, c), `${at} ${c}`).toEqual(fromWire(row.pick_shape[i] as Wire)));
      const expressions = ['own', 'neutral', 'attentive', 'surprised', 'excited', 'happy', 'laughing', 'angry', 'sad', 'scared', 'suspicious', 'confused', 'curious', 'proud', 'shy', 'unimpressed', 'sleepy'] as const;
      expressions.forEach((c, i) => expect(studio.pickExpression(s, c), `${at} ${c}`).toEqual(fromWire(row.pick_expression[i] as Wire)));
      for (let c = 0; c < 12; c++) {
        expect(studio.pickColour(s, c), `${at} colour ${c}`).toEqual(fromWire(row.pick_colour[c] as Wire));
        expect(studio.bodyNumber(studio.pickColour(s, c)), `${at} colour ${c}`).toBe(row.body_number_after_colour[c]);
      }
    }
  });

  it('moves the eye size in the same steps', () => {
    const vita: AvatarStyle = { character: 'vita', shape: null, colour: null, expression: 'own', eyeSize: 1 };
    for (const { size, result } of pickFixture.eye_sizes) expect(studio.setEyeSize(vita, size).eyeSize, String(size)).toBe(result);
  });
});
