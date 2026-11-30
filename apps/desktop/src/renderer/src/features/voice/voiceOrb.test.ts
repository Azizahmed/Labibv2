import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const read = (f: string) => readFileSync(join(__dirname, '../..', f), 'utf8').replace(/\r\n/g, '\n');

describe('the voice orb', () => {
  it('is never missing: the CSS orb stands in while the canvas loads, and it keeps a size of its own', () => {
    expect(read('features/voice/VoiceOrb.tsx')).toContain('<Suspense fallback={fallback}>');
    // LABIB: the orb sits small at the top of the call, over its canvas of cards
    expect(read('features/voice/VoiceView.tsx')).toContain("'--orb': 'clamp(76px, 15vh, 124px)'");
  });

  it('has the bottom of the window to itself: there is no support bubble, only the panel the account menu opens', () => {
    const widget = read('features/support/SupportWidget.tsx');
    expect(widget).not.toContain('<button');
    expect(widget).toContain('<AnimatePresence>\n      {open ? (');
  });
});
