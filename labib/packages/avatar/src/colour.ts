/** Colour arithmetic of crates/labib-avatar/src/render.rs: `0xrrggbb` numbers, mixed toward white or black. */

/** `#rrggbb` to a number; `null` when it is not that. */
export function parseHex(hex: string): number | null {
  return /^#[0-9a-fA-F]{6}$/.test(hex) ? parseInt(hex.slice(1), 16) : null;
}

export const channels = (rgb: number): [number, number, number] => [(rgb >> 16) & 255, (rgb >> 8) & 255, rgb & 255];

/** Rust's `v.round() as u32` then `.min(255)`: halves up (the values are never negative), a negative saturates to 0. */
const byte = (v: number): number => Math.min(255, Math.max(0, Math.round(v)));

const join = (c: [number, number, number]): number => (byte(c[0]) << 16) | (byte(c[1]) << 8) | byte(c[2]);

/** `#rrggbb`, lower case. */
export const hex = (rgb: number): string => `#${(rgb & 0xffffff).toString(16).padStart(6, '0')}`;

/** Mix a colour toward white (amount > 0) or black (amount < 0). */
export function shade(rgb: number, amount: number): number {
  const target = amount > 0 ? 255 : 0;
  const t = Math.abs(amount);
  const [r, g, b] = channels(rgb);
  return join([r + (target - r) * t, g + (target - g) * t, b + (target - b) * t]);
}

/** Halfway to grey (a little more), for an agent whose last turn failed. */
export function desaturate(rgb: number): number {
  const [r, g, b] = channels(rgb);
  const grey = Math.round(0.3 * r + 0.59 * g + 0.11 * b);
  return join([r + (grey - r) * 0.6, g + (grey - g) * 0.6, b + (grey - b) * 0.6]);
}
