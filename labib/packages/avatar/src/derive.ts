/**
 * The face an agent wears before anybody opens the studio, hashed from a handle that never changes (Labib uses the
 * agent's id).
 *
 * Ported from crates/labib-avatar/src/derive.rs, itself the Fluffy Avatars kit's `derive.ts` (AgenticOS, Apache
 * 2.0). The hash is FNV-1a over UTF-16 code units, so one handle derives the same face here and in Rust.
 */
import { CHARACTERS, COLOURS, KIT_SHAPES } from './catalog';
import { channels, parseHex } from './colour';
import { characterStyle, type AvatarStyle } from './style';

/** Slot 1..=10 to a swatch, in the agent menu's order of hues. */
const SLOT_COLOURS = [2, 3, 4, 5, 6, 7, 8, 9, 1, 0] as const;

/** FNV-1a over UTF-16 code units (`charCodeAt`), unsigned 32-bit. */
export function hash(text: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

/**
 * A colour slot (1..=10) as one of the twelve swatches, skipping the two greys: a slot is a hue somebody chose.
 * Wraps; slot 0 (and below) is the first.
 */
export function colourForSlot(slot: number): number {
  const i = (slot - 1) % SLOT_COLOURS.length;
  return i < 0 ? SLOT_COLOURS[0] : (SLOT_COLOURS[i] ?? SLOT_COLOURS[0]);
}

/** The colour slot (1..=10) whose swatch is nearest to `rgb` (`0xrrggbb`); the first of equals. */
export function nearestSlot(rgb: number): number {
  const want = channels(rgb);
  let best = 1;
  let bestDistance = Infinity;
  for (let slot = 1; slot <= 10; slot++) {
    const have = channels(parseHex(COLOURS[colourForSlot(slot)] ?? '') ?? 0);
    const d = (want[0] - have[0]) ** 2 + (want[1] - have[1]) ** 2 + (want[2] - have[2]) ** 2;
    if (d < bestDistance) {
      bestDistance = d;
      best = slot;
    }
  }
  return best;
}

/**
 * The derived face for `slug`; `slot` is a colour somebody chose for the agent (1..=10), which makes it a shape in
 * that colour (0 or none: no choice).
 */
export function derivedStyle(slug: string, slot: number | null = null): AvatarStyle {
  const h = hash(slug);
  const chosen = slot === null || slot === 0 ? null : slot;
  // A third of agents get a named character, the rest a shape in a colour.
  if (h % 3 === 0 && chosen === null) {
    return characterStyle(CHARACTERS[(h >>> 2) % CHARACTERS.length] ?? 'nexo');
  }
  // The kit's eleven only: a shape added later must not change the face an agent already wears.
  return {
    character: null,
    shape: KIT_SHAPES[(h >>> 3) % KIT_SHAPES.length] ?? 'circle',
    colour: chosen !== null ? colourForSlot(chosen) : 2 + ((h >>> 7) % 8),
    expression: 'own',
    eyeSize: 1,
  };
}
