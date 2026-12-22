import { describe, expect, it } from 'vitest';
import { parseKey, sendsByKey, type KeyPress } from '../src/keys';

const k = (s: string, mac = false) => parseKey(s, mac) as KeyPress;
describe('a key by its name', () => {
  it('reads names, shortcuts and signs', () => {
    expect(k('Enter')).toMatchObject({ key: 'Enter', keyCode: 13, modifiers: 0, text: '\r' });
    expect(k('ctrl+a')).toEqual({ key: 'a', code: 'KeyA', keyCode: 65, modifiers: 2 });
    expect(k('Ctrl+Shift+K')).toMatchObject({ key: 'K', modifiers: 10 });
    expect(k('Shift+Tab')).toMatchObject({ key: 'Tab', modifiers: 8 });
    expect(k('+')).toMatchObject({ key: '+', text: '+' }); expect(k('Ctrl++')).toMatchObject({ key: '+', modifiers: 2 });
    expect(k('ن')).toMatchObject({ key: 'ن', text: 'ن' }); expect(k('Space')).toMatchObject({ key: ' ', text: ' ' });
  });
  it('Ctrl is Command on a Mac', () => { expect(k('Ctrl+A', true).modifiers).toBe(4); });
  it('never pastes, and says so of a name it does not know', () => {
    for (const s of ['Ctrl+V', 'cmd+v', 'Ctrl+Shift+V', 'Shift+Insert']) expect(parseKey(s)).toMatchObject({ error: expect.stringContaining('Pasting') });
    for (const s of ['Hyper+A', 'Entr', '']) expect(parseKey(s)).toHaveProperty('error');
  });
  it('knows the shortcut that sends', () => { expect(sendsByKey(k('Ctrl+Enter'))).toBe(true); expect(sendsByKey(k('Enter'))).toBe(false); expect(sendsByKey(k('Shift+Enter'))).toBe(false); });
});
