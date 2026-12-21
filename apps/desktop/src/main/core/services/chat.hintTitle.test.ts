import { describe, expect, it } from 'vitest';
import { MID_JOB_HINT, VOICE_TURN_HINT, isHintTitle, pagesHint } from './chat';

describe('isHintTitle', () => {
  it('blocks bracketed prompt hints echoed by ACP adapters as chat titles', () => {
    expect(isHintTitle(VOICE_TURN_HINT)).toBe(true);
    expect(isHintTitle(pagesHint())).toBe(true);
    expect(isHintTitle(pagesHint('Sales'))).toBe(true);
    expect(isHintTitle(MID_JOB_HINT)).toBe(true);
    expect(isHintTitle('[Answer as you would speak: plain sentences]')).toBe(true);
    expect(isHintTitle('  [AppuBot: internal note]')).toBe(true);
  });

  it('allows normal chat titles including Arabic and user brackets', () => {
    expect(isHintTitle('Weekly spending chart')).toBe(false);
    expect(isHintTitle('تقرير المبيعات الشهري')).toBe(false);
    expect(isHintTitle('[Q4] Budget')).toBe(false);
    expect(isHintTitle('Labib roadmap')).toBe(false);
  });
});
