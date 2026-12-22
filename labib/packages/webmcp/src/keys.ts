/**
 * A key or a shortcut as an agent names it (`Enter`, `Ctrl+A`, `Shift+Tab`), read into what a keyboard sends. Used by the
 * host, to answer a name nobody knows, and again by the browser that presses it (labib/extension), which decides.
 */
export interface KeyPress {
  key: string;
  code: string;
  keyCode: number;
  /** as the browser counts them: Alt 1, Ctrl 2, Meta 4, Shift 8 */
  modifiers: number;
  /** what it types, when it types something */
  text?: string;
}

const NAMED: Record<string, [key: string, code: string, keyCode: number, text?: string]> = {
  enter: ['Enter', 'Enter', 13, '\r'], return: ['Enter', 'Enter', 13, '\r'], tab: ['Tab', 'Tab', 9], escape: ['Escape', 'Escape', 27], esc: ['Escape', 'Escape', 27],
  space: [' ', 'Space', 32, ' '], backspace: ['Backspace', 'Backspace', 8], delete: ['Delete', 'Delete', 46], del: ['Delete', 'Delete', 46],
  up: ['ArrowUp', 'ArrowUp', 38], arrowup: ['ArrowUp', 'ArrowUp', 38], down: ['ArrowDown', 'ArrowDown', 40], arrowdown: ['ArrowDown', 'ArrowDown', 40],
  left: ['ArrowLeft', 'ArrowLeft', 37], arrowleft: ['ArrowLeft', 'ArrowLeft', 37], right: ['ArrowRight', 'ArrowRight', 39], arrowright: ['ArrowRight', 'ArrowRight', 39],
  home: ['Home', 'Home', 36], end: ['End', 'End', 35], pageup: ['PageUp', 'PageUp', 33], pagedown: ['PageDown', 'PageDown', 34],
};
for (let i = 1; i <= 12; i++) NAMED[`f${i}`] = [`F${i}`, `F${i}`, 111 + i];
const MODS: Record<string, number> = { alt: 1, option: 1, ctrl: 2, control: 2, meta: 4, cmd: 4, command: 4, win: 4, shift: 8 };
const SIGNS: Record<string, [code: string, keyCode: number]> = {
  '-': ['Minus', 189], '=': ['Equal', 187], '[': ['BracketLeft', 219], ']': ['BracketRight', 221], '\\': ['Backslash', 220], ';': ['Semicolon', 186],
  "'": ['Quote', 222], ',': ['Comma', 188], '.': ['Period', 190], '/': ['Slash', 191], '`': ['Backquote', 192],
};

// what the person copied last may be a password: it is theirs to paste
const PASTE = 'Pasting is not possible: what the user copied is theirs. Type the text itself with web_type.';

/** `mac`: Ctrl means the Command key there, as an agent writes shortcuts for Windows */
export function parseKey(name: string, mac = false): KeyPress | { error: string } {
  const raw = name.trim();
  const parts = raw === '+' ? ['+'] : raw.endsWith('++') ? [...raw.slice(0, -2).split('+'), '+'] : raw.split('+');
  const last = (parts.pop() ?? '').trim();
  let modifiers = 0;
  for (const p of parts) {
    const m = MODS[p.trim().toLowerCase()];
    if (!m) return { error: `“${raw}” is not a key Labib knows. Write it like Enter, Escape, ArrowDown, Ctrl+A or Shift+Tab.` };
    modifiers |= m === 2 && mac ? 4 : m;
  }
  if (last.toLowerCase() === 'insert') return { error: PASTE };
  const command = (modifiers & 7) !== 0;
  const named = NAMED[last.toLowerCase()];
  let out: KeyPress;
  if (named) out = { key: named[0], code: named[1], keyCode: named[2], modifiers, ...(named[3] && !command ? { text: named[3] } : {}) };
  else if ([...last].length === 1) {
    const upper = last.toUpperCase();
    const [code, keyCode] = /^[A-Z]$/.test(upper) ? [`Key${upper}`, upper.charCodeAt(0)] : /^\d$/.test(last) ? [`Digit${last}`, last.charCodeAt(0)] : SIGNS[last] ?? ['', 0];
    const key = modifiers & 8 ? upper : command ? last.toLowerCase() : last;
    out = { key, code, keyCode, modifiers, ...(command ? {} : { text: key }) };
  } else return { error: `“${raw}” is not a key Labib knows. Write it like Enter, Escape, ArrowDown, Ctrl+A or Shift+Tab.` };
  if (command && out.code === 'KeyV') return { error: PASTE };
  return out;
}

/** a press that sends what was written, in the apps that take one (Ctrl+Enter in a mail or a comment) */
export const sendsByKey = (k: KeyPress): boolean => k.key === 'Enter' && (k.modifiers & 7) !== 0;
