/**
 * Numbers as Rust writes them (`{}` of an f64): the shortest form that reads back the same, never in exponent form.
 * JavaScript switches to exponent form below 1e-6 and from 1e21; Rust never does, so the two are bridged here.
 */
export function plain(n: number): string {
  if (n === 0) return '0'; // also negative zero
  const s = String(n);
  if (!/e/i.test(s) || !Number.isFinite(n)) return s;
  const [mantissa = '', exp = '0'] = s.toLowerCase().split('e');
  const negative = mantissa.startsWith('-');
  const [intPart = '', frac = ''] = mantissa.replace('-', '').split('.');
  const digits = intPart + frac;
  const point = intPart.length + Number(exp);
  let out: string;
  if (point <= 0) out = `0.${'0'.repeat(-point)}${digits}`;
  else if (point >= digits.length) out = digits + '0'.repeat(point - digits.length);
  else out = `${digits.slice(0, point)}.${digits.slice(point)}`;
  return negative ? `-${out}` : out;
}

/** Rust's `f64::round`: halves go away from zero (Math.round sends -2.5 to -2). */
export const roundAway = (n: number): number => (n < 0 ? -Math.round(-n) : Math.round(n));

export const clamp = (n: number, lo: number, hi: number): number => (n < lo ? lo : n > hi ? hi : n);
