// LABIB: what the New agent page keeps after a pick in the app's model picker
import { describe, expect, it } from 'vitest';
import type { ModelChoice } from '@labib/ui/hire';
import { modelAfter } from './HirePickers';

const none: ModelChoice = { providerId: undefined, modelId: undefined, effort: undefined, fast: undefined };

describe('modelAfter', () => {
  it('keeps a model with the engine it was picked on', () => {
    expect(modelAfter(none, 'claude-code', { modelId: 'claude-opus' })).toEqual({ ...none, providerId: 'claude-code', modelId: 'claude-opus' });
  });
  it('moves to another engine on the model picked there, else its own default', () => {
    const on = { ...none, providerId: 'claude-code', modelId: 'claude-opus', effort: 'high' };
    expect(modelAfter(on, 'claude-code', { providerId: 'codex', modelId: 'gpt-x' })).toEqual({ ...on, providerId: 'codex', modelId: 'gpt-x' });
    expect(modelAfter(on, 'claude-code', { providerId: 'codex' }).modelId).toBe('');
  });
  it('changes the effort alone, leaving Settings\u2019 model to apply', () => {
    expect(modelAfter(none, 'claude-code', { effort: 'low' })).toEqual({ ...none, effort: 'low' });
  });
  it('drops fast mode on an engine that has none', () => {
    const fast = modelAfter(none, 'claude-code', { fast: true });
    expect(fast.fast).toBe(true);
    expect(modelAfter(fast, 'claude-code', { providerId: 'codex', modelId: 'gpt-x' }).fast).toBeUndefined();
  });
});
