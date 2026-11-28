import { describe, expect, it } from 'vitest';
import { firstStrongDir } from './textDirection';

describe('firstStrongDir', () => {
  it('reads the first strong character, whatever comes later', () => {
    expect(firstStrongDir('ما أقدر أفتح المتصفح وأدخل منصة X؛ التحكم')).toBe('rtl');
    expect(firstStrongDir('Open the مكتب app')).toBe('ltr');
    expect(firstStrongDir('שלום world')).toBe('rtl');
  });

  it('skips digits, punctuation, symbols and emoji before the first letter', () => {
    expect(firstStrongDir('1. 😀 (٣٠٪) مرحبا')).toBe('rtl');
    expect(firstStrongDir('— “Done” ✓')).toBe('ltr');
  });

  it('has no direction for text with no letters', () => {
    expect(firstStrongDir('')).toBeNull();
    expect(firstStrongDir('123 — ٣٠٪ 🙂')).toBeNull();
  });
});
