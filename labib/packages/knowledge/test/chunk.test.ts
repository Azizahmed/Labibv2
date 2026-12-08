import { describe, expect, it } from 'vitest';
import { chunkText, headerAbove, splitLines } from '../src/chunk';

describe('pieces and the outline', () => {
  const md = ['# Policy', 'Intro line.', '', '## Leave', 'Thirty days a year.', '', '### Sick leave', 'With a note.', '', '## Travel', 'Economy class.'].join('\n');
  it('splits by headings, keeping each piece\'s heading path and lines', () => {
    const { chunks, outline, counts } = chunkText(md, 'markdown');
    expect(chunks.map((c) => [c.heading, c.startLine, c.endLine])).toEqual([
      ['Policy', 1, 2], ['Policy › Leave', 4, 5], ['Policy › Leave › Sick leave', 7, 8], ['Policy › Travel', 10, 11],
    ]);
    expect(outline.map((o) => [o.title, o.level, o.startLine, o.endLine])).toEqual([
      ['Policy', 1, 1, 11], ['Leave', 2, 4, 9], ['Sick leave', 3, 7, 9], ['Travel', 2, 10, 11],
    ]);
    expect(counts).toMatchObject({ headings: 4, lines: 11 });
  });
  it('knows slides and sheets, written as labib-doc read writes them, and plain "Slide N:" lines', () => {
    const deck = ['## Slide 1: الأهداف', 'نص', '', '## Slide 2', 'نص آخر', '', 'Slide 3: Plain', 'more'].join('\n');
    const r = chunkText(deck, 'markdown');
    expect(r.counts).toMatchObject({ slides: 3, headings: 0 });
    expect(r.outline.map((o) => [o.kind, o.title, o.startLine, o.endLine])).toEqual([['slide', 'Slide 1: الأهداف', 1, 3], ['slide', 'Slide 2', 4, 6], ['slide', 'Slide 3: Plain', 7, 8]]);
  });
  it('cuts a long sheet between rows and repeats the header row in every piece', () => {
    const rows = Array.from({ length: 300 }, (_, i) => `| item ${i} | ${1000 + i} | ملاحظة رقم ${i} |`);
    const text = ['## Sheet 1: Budget', '', '| Item | Amount | Notes |', '| --- | --- | --- |', ...rows].join('\n');
    const { chunks } = chunkText(text, 'markdown');
    expect(chunks.length).toBeGreaterThan(3);
    for (const c of chunks.slice(1)) {
      expect(c.heading).toBe('Sheet 1: Budget');
      expect(c.text.startsWith('| Item | Amount | Notes |\n| --- | --- | --- |')).toBe(true);
    }
    const last = chunks.at(-1)!;
    expect(last.endLine).toBe(304);
    // every row is in exactly one piece's lines
    const covered = chunks.flatMap((c) => Array.from({ length: c.endLine - c.startLine + 1 }, (_, k) => c.startLine + k)).filter((l) => l >= 5);
    expect(new Set(covered).size).toBe(300);
    expect(covered.length).toBe(300);
  });
  it('a CSV\'s header is its first line, repeated in every piece', () => {
    const csv = ['name,amount', ...Array.from({ length: 400 }, (_, i) => `row${i},${i}`)].join('\n');
    const { chunks, outline } = chunkText(csv, 'csv', 100);
    expect(outline).toEqual([]);
    expect(chunks.length).toBeGreaterThan(2);
    expect(chunks.every((c) => c.text.startsWith('name,amount\n'))).toBe(true);
    expect(chunks[0]!.startLine).toBe(2);
  });
  it('code has no headings, and a # inside a fenced block is not one', () => {
    expect(chunkText('# not a heading\nx = 1', 'code').outline).toEqual([]);
    expect(chunkText('# Real\n```\n# comment\n```', 'markdown').outline.map((o) => o.title)).toEqual(['Real']);
  });
  it('splits a long section between paragraphs at about 450 tokens', () => {
    const para = 'word '.repeat(300).trim();
    const { chunks } = chunkText(['# H', para, '', para, '', para].join('\n'), 'markdown');
    expect(chunks.length).toBe(3);
    expect(chunks.map((c) => c.startLine)).toEqual([1, 4, 6]);
  });
});

describe('the header above rows read from the middle of a table', () => {
  const lines = splitLines('text\n| A | B |\n| --- | --- |\n| 1 | 2 |\n| 3 | 4 |\n');
  it('is the table\'s first row and its rule', () => {
    expect(headerAbove(lines, 5, 'markdown')).toEqual({ text: '| A | B |\n| --- | --- |', line: 2 });
  });
  it('is none from the header itself, or outside a table', () => {
    expect(headerAbove(lines, 2, 'markdown')).toBeNull();
    expect(headerAbove(lines, 1, 'markdown')).toBeNull();
    expect(headerAbove(lines, 4, 'markdown')).toEqual({ text: '| A | B |\n| --- | --- |', line: 2 });
  });
  it('is a CSV\'s first line', () => {
    expect(headerAbove(['a,b', '1,2', '3,4'], 3, 'csv')).toEqual({ text: 'a,b', line: 1 });
  });
});
