import { describe, expect, it } from 'vitest';
import { cheapModel } from '../src/runner';

describe('the model a reflection runs on', () => {
  it('is the cheapest the agent offers: Haiku first, then a mini, flash or lite one', () => {
    expect(cheapModel([{ id: 'default', name: 'Default (Opus)' }, { id: 'sonnet' }, { id: 'haiku', name: 'Haiku 4.5' }])).toBe('haiku');
    expect(cheapModel([{ id: 'gpt-5.2' }, { id: 'gpt-5.2-mini' }])).toBe('gpt-5.2-mini');
    expect(cheapModel([{ id: 'gemini-3-pro' }, { id: 'gemini-3-flash' }])).toBe('gemini-3-flash');
  });

  it('is the bot\'s own when nothing cheaper is offered, else the agent\'s default', () => {
    expect(cheapModel([{ id: 'gemini-3-pro' }, { id: 'opus' }], 'opus')).toBe('opus');
    expect(cheapModel([{ id: 'gemini-3-pro' }], 'gone')).toBeUndefined();
  });
});
