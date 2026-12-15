/**
 * A face written on one line, as Labib's catalogue files carry it (crates/labib-avatar/src/line.rs):
 *
 *     face: character=fred expression=happy
 *     face: shape=cloud colour=7 expression=curious eyes=1.1
 *
 * `character=` or `shape=` (one of them), `colour=` a swatch 0 to 12 (a shape only), `expression=` (default
 * `own`), `eyes=` the eye size (default 1). The same rules as a saved style.
 */
import { isCharacter, isExpression, isShape, type Character, type Expression, type Shape } from './catalog';
import { plain } from './num';
import { STYLE_ERROR_MESSAGES, checkStyle, type AvatarStyle } from './style';

export type LineResult = { ok: true; style: AvatarStyle } | { ok: false; error: string };

/** Rust's `str::split_whitespace` splits on Unicode White_Space. */
const WHITESPACE = /[\t\n\v\f\r \u0085\u00a0\u1680\u2000-\u200a\u2028\u2029\u202f\u205f\u3000]+/;

/** Rust's `{:?}` of a str: quoted, with its escapes (what the error messages show). */
function debugStr(text: string): string {
  let out = '"';
  for (const ch of text) {
    const c = ch.codePointAt(0) ?? 0;
    if (ch === '"') out += '\\"';
    else if (ch === '\\') out += '\\\\';
    else if (ch === '\n') out += '\\n';
    else if (ch === '\r') out += '\\r';
    else if (ch === '\t') out += '\\t';
    else if (c === 0) out += '\\0';
    else if (c < 0x20 || c === 0x7f) out += `\\u{${c.toString(16)}}`;
    else out += ch;
  }
  return `${out}"`;
}

/** Rust's `"…".parse::<u8>()`: digits with an optional `+`, no more than 255. */
function parseU8(text: string): number | null {
  if (!/^\+?[0-9]+$/.test(text)) return null;
  const n = Number(text);
  return n <= 255 ? n : null;
}

/** Rust's `"…".parse::<f64>()`: decimal with an optional exponent, or inf/infinity/nan, any case, optional sign. */
function parseF64(text: string): number | null {
  if (/^[+-]?(inf|infinity)$/i.test(text)) return text.startsWith('-') ? -Infinity : Infinity;
  if (/^[+-]?nan$/i.test(text)) return NaN;
  if (!/^[+-]?([0-9]+\.?[0-9]*|\.[0-9]+)([eE][+-]?[0-9]+)?$/.test(text)) return null;
  return Number(text);
}

/** Reads a face line's value (after `face:`). */
export function parseLine(text: string): LineResult {
  let character: Character | null = null;
  let shape: Shape | null = null;
  let colour: number | null = null;
  let expression: Expression = 'own';
  let eyes = 1;
  const seen: string[] = [];
  const fail = (error: string): LineResult => ({ ok: false, error });
  for (const word of text.split(WHITESPACE).filter((w) => w !== '')) {
    const eq = word.indexOf('=');
    if (eq < 0) return fail(`${debugStr(word)} is not key=value`);
    const key = word.slice(0, eq);
    const value = word.slice(eq + 1);
    if (seen.includes(key)) return fail(`${key} is given twice`);
    seen.push(key);
    switch (key) {
      case 'character':
        if (!isCharacter(value)) return fail(`no character ${debugStr(value)}`);
        character = value;
        break;
      case 'shape':
        if (!isShape(value)) return fail(`no shape ${debugStr(value)}`);
        shape = value;
        break;
      case 'colour': {
        const n = parseU8(value);
        if (n === null) return fail(`the colour is a swatch 0 to 12, not ${debugStr(value)}`);
        colour = n;
        break;
      }
      case 'expression':
        if (!isExpression(value)) return fail(`no expression ${debugStr(value)}`);
        expression = value;
        break;
      case 'eyes': {
        const n = parseF64(value);
        if (n === null) return fail(`the eye size is a number, not ${debugStr(value)}`);
        eyes = n;
        break;
      }
      default:
        return fail(`${debugStr(key)} is not part of a face`);
    }
  }
  const style: AvatarStyle = { character, shape, colour, expression, eyeSize: eyes };
  const error = checkStyle(style);
  return error ? fail(STYLE_ERROR_MESSAGES[error]) : { ok: true, style };
}

/** A style as a face line's value (what {@link parseLine} reads back). */
export function writeLine(style: AvatarStyle): string {
  let out = style.character !== null ? `character=${style.character}` : style.shape !== null ? `shape=${style.shape}` : '';
  if (style.colour !== null) out += ` colour=${style.colour}`;
  if (style.expression !== 'own') out += ` expression=${style.expression}`;
  if (style.eyeSize !== 1) out += ` eyes=${plain(style.eyeSize)}`;
  return out;
}

/** The whole catalogue line, `face: …`. */
export const writeFaceLine = (style: AvatarStyle): string => `face: ${writeLine(style)}`;

/** Reads a whole `face: …` line (the key's own text is optional: a bare value reads as well). */
export function parseFaceLine(line: string): LineResult {
  const m = /^\s*face\s*:(.*)$/s.exec(line);
  return parseLine(m ? (m[1] ?? '') : line);
}
