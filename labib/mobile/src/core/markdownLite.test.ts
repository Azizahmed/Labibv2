import { describe, expect, test } from 'vitest';
import { blocks, inline } from './markdownLite';
import { blockDir } from './theme';

describe('inline', () => {
  test('bold, code, italic and links', () => {
    expect(inline('a **b** `c` *d* [e](https://x.sa/y)')).toEqual([
      { kind: 'text', text: 'a ' }, { kind: 'bold', text: 'b' }, { kind: 'text', text: ' ' }, { kind: 'code', text: 'c' }, { kind: 'text', text: ' ' },
      { kind: 'italic', text: 'd' }, { kind: 'text', text: ' ' }, { kind: 'link', text: 'e', url: 'https://x.sa/y' },
    ]);
  });
  test('only web links are links (nothing a tap could use to run something else)', () => {
    expect(inline('[x](javascript:alert(1))')).toEqual([{ kind: 'text', text: 'x' }]);
    expect(inline('[x](intent://evil)')).toEqual([{ kind: 'text', text: 'x' }]);
    expect(inline('[x](file:///etc/passwd)')).toEqual([{ kind: 'text', text: 'x' }]);
  });
  test('Arabic and plain text pass through', () => {
    expect(inline('مرحبا **بك**')).toEqual([{ kind: 'text', text: 'مرحبا ' }, { kind: 'bold', text: 'بك' }]);
    expect(inline('')).toEqual([{ kind: 'text', text: '' }]);
  });
});

describe('blocks', () => {
  test('paragraphs, headings, lists, quotes, rules', () => {
    const b = blocks('# Title\n\nOne line\ncontinues.\n\n- a\n- b\n\n1. x\n2) y\n\n> quote\n\n---\n');
    expect(b.map((x) => x.kind)).toEqual(['heading', 'paragraph', 'bullet', 'bullet', 'number', 'number', 'quote', 'rule']);
    expect(b[1]).toEqual({ kind: 'paragraph', inline: [{ kind: 'text', text: 'One line continues.' }] });
    expect(b[5]).toMatchObject({ kind: 'number', n: 2 });
  });
  test('code fences keep their text exactly, and an open one (still streaming) is code so far', () => {
    expect(blocks('```ts\nconst a = 1;\n  b();\n```')).toEqual([{ kind: 'code', lang: 'ts', text: 'const a = 1;\n  b();' }]);
    expect(blocks('Intro\n```\nhalf')).toEqual([{ kind: 'paragraph', inline: [{ kind: 'text', text: 'Intro' }] }, { kind: 'code', lang: '', text: 'half' }]);
  });
  test('HTML is only text', () => {
    expect(blocks('<script>alert(1)</script>')).toEqual([{ kind: 'paragraph', inline: [{ kind: 'text', text: '<script>alert(1)</script>' }] }]);
  });

  test('a checklist item keeps its line, and a sent one its task, without the mark among its words', () => {
    const b = blocks('# Shop\n- [ ] Buy milk <!-- task:task_1 -->\n- [ ] Bread');
    expect(b[1]).toEqual({ kind: 'check', done: false, inline: [{ kind: 'text', text: 'Buy milk' }], line: 1, task: 'task_1' });
    expect(b[2]).toEqual({ kind: 'check', done: false, inline: [{ kind: 'text', text: 'Bread' }], line: 2 });
  });

  test('a checklist: ticked and open items, apart from plain bullets', () => {
    expect(blocks('- [x] Q1 numbers\n- [ ] أرقام التسويق\n- plain').map((x) => (x.kind === 'check' ? `check:${x.done}` : x.kind))).toEqual(['check:true', 'check:false', 'bullet']);
  });

  test('a callout\'s head reads as its title', () => {
    expect(blocks('> [!tip] Decision\n> Keep it.')).toEqual([{ kind: 'quote', inline: [{ kind: 'bold', text: 'Decision' }] }, { kind: 'quote', inline: [{ kind: 'text', text: 'Keep it.' }] }]);
  });
});

describe('blockDir', () => {
  test('follows item text language for Arabic/English lists and falls back to app direction', () => {
    expect(blockDir('13 ديسمبر: أخبار الفريق', false)).toBe('rtl');
    expect(blockDir('⚠️ غير مؤكد. المصدر', false)).toBe('rtl');
    expect(blockDir('English bullet in Arabic UI', true)).toBe('ltr');
    expect(blockDir('1234', true)).toBe('rtl');
    expect(blockDir('1234', false)).toBe('ltr');
  });
});
