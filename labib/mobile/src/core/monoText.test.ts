import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { arabicRuns } from './monoText';

describe('Arabic inside code (owner, wave 2 #14)', () => {
  it('cuts code into Arabic runs and the rest', () => {
    expect(arabicRuns('print("مرحبا بالعالم")')).toEqual([
      { text: 'print("', arabic: false }, { text: 'مرحبا', arabic: true }, { text: ' ', arabic: false },
      { text: 'بالعالم', arabic: true }, { text: '")', arabic: false },
    ]);
    // a joiner stays inside its word; plain English is one run
    expect(arabicRuns('لا‌بد')).toEqual([{ text: 'لا‌بد', arabic: true }]);
    expect(arabicRuns('npm run build')).toEqual([{ text: 'npm run build', arabic: false }]);
    expect(arabicRuns('')).toEqual([]);
  });

  it("is how the chat's code blocks and inline code are drawn: Arabic in Naskh, the rest monospace", () => {
    const src = readFileSync(join(__dirname, '../ui/Markdown.tsx'), 'utf8');
    expect(src.match(/<MonoText /g)?.length).toBe(2);
    expect(src).toContain("FONT_NAMES.naskh.regular");
  });
});
