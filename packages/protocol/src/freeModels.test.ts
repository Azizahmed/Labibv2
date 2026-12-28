import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it } from 'vitest';
import { withChoice } from '../../../scripts/free-models.mjs';
import { FREE_MODELS_PREFERRED, freeModelChoice, freeModelName, freeModelsPreferred, freeModelsToTry, isFreeModel, isLabibsPick, isRetiredModel, labelFreeModels, nextFreeModel, noteRetiredModel, readFreeModelChoices, retiredModelError, setFreeModelChoices, withoutRetired } from './freeModels';
import { tidyModels } from './claudeModels';

describe('the free agent’s models', () => {
  it('knows which cost nothing', () => {
    expect(isFreeModel('opencode', 'opencode/big-pickle', 'opencode/Big Pickle')).toBe(true);
    expect(isFreeModel('opencode', 'opencode/mimo-v2.6-flash-free', 'opencode/MiMo-V2.6-Flash Free')).toBe(true);
    expect(isFreeModel('opencode', 'opencode/muse-spark-1.3-contributor', 'opencode/Muse Spark 1.3 Free')).toBe(true);
    expect(isFreeModel('opencode', 'opencode/claude-sonnet-5', 'opencode/Claude Sonnet 5')).toBe(false);
    expect(isFreeModel('opencode', 'github-copilot/gpt-free', 'Free')).toBe(false);
    expect(isFreeModel('claude-code', 'opencode/big-pickle')).toBe(false);
  });

  it('names them without the provider and the Free word', () => {
    expect(freeModelName('opencode/big-pickle', 'opencode/Big Pickle')).toBe('Big Pickle');
    expect(freeModelName('opencode/mimo-v2.6-flash-free', 'opencode/MiMo-V2.6-Flash Free')).toBe('MiMo-V2.6-Flash');
    expect(freeModelName('opencode/glm-5.3-flash-free')).toBe('Glm 5.3 Flash');
    expect(freeModelName('github-copilot/gpt-6.1-terra', 'GPT-6.1 Terra')).toBe('GPT-6.1 Terra');
  });

  it('labels an OpenCode list: free models named so and first, the rest as they are', () => {
    const list = [
      { id: 'github-copilot/gpt-6.1-terra', name: 'GPT-6.1 Terra' },
      { id: 'opencode/longcat-2.5-free', name: 'opencode/LongCat 2.5 Free' },
      { id: 'opencode/claude-sonnet-5', name: 'opencode/Claude Sonnet 5' },
      { id: 'opencode/deepseek-v4.1-flash-free', name: 'opencode/DeepSeek V4.1 Flash Free' },
      { id: 'opencode/big-pickle', name: 'opencode/Big Pickle' },
    ];
    const out = labelFreeModels(list);
    expect(out.map((m) => m.name)).toEqual(['DeepSeek V4.1 Flash (Free)', 'Big Pickle (Free)', 'LongCat 2.5 (Free)', 'GPT-6.1 Terra', 'Claude Sonnet 5']);
    // the same list again changes nothing, and a labelled name still reads as free
    expect(labelFreeModels(out)).toEqual(out);
    expect(isFreeModel('opencode', 'opencode/big-pickle', 'Big Pickle (Free)')).toBe(true);
    expect(tidyModels(list)).toEqual(out);
    // another agent's list is returned untouched
    const claude = [{ id: 'default', name: 'Default' }, { id: 'claude-haiku-5-5', name: 'Haiku 5.5' }];
    expect(labelFreeModels(claude)).toBe(claude);
  });

  it('starts a free chat on the first preferred model the session lists', () => {
    const models = [{ id: 'opencode/longcat-2.5-preview-free' }, { id: 'opencode/big-pickle' }, { id: 'opencode/deepseek-v4.1-flash-free' }];
    const first = (current: string | undefined, list = models) => freeModelsToTry('opencode', current, list)[0];
    expect(first('opencode/longcat-2.5-preview-free')).toBe('opencode/deepseek-v4.1-flash-free');
    expect(first(undefined)).toBe('opencode/deepseek-v4.1-flash-free');
    // then the other preferred ones listed, then any other free one
    expect(freeModelsToTry('opencode', undefined, models)).toEqual(['opencode/deepseek-v4.1-flash-free', 'opencode/big-pickle', 'opencode/longcat-2.5-preview-free']);
    // already on the best one, another agent, or on the only free one listed: left alone
    expect(freeModelsToTry('opencode', 'opencode/deepseek-v4.1-flash-free', models)).toEqual([]);
    expect(freeModelsToTry('claude-code', 'opencode/x-free', models)).toEqual([]);
    expect(freeModelsToTry('opencode', 'opencode/x-free', [{ id: 'opencode/x-free' }])).toEqual([]);
    expect(first('opencode/x-free', [{ id: 'opencode/deepseek-v4.1-flash-free' }])).toBe('opencode/deepseek-v4.1-flash-free');
    // on a free one that isn't the best: only the better ones are tried
    expect(freeModelsToTry('opencode', 'opencode/big-pickle', models)).toEqual(['opencode/deepseek-v4.1-flash-free']);
  });

  it('starts on a free model whatever OpenCode itself picked', () => {
    // OpenCode landed on one of the person's own providers (a Copilot model Copilot refuses failed a new install's first message)
    const withOwn = [{ id: 'github-copilot/gemini-4-hydrogen' }, { id: 'opencode/big-pickle' }, { id: 'opencode/deepseek-v4.1-flash-free' }, { id: 'opencode/gpt-6.1-terra', name: 'opencode/GPT-6.1 Terra' }];
    expect(freeModelsToTry('opencode', 'github-copilot/gemini-4-hydrogen', withOwn)).toEqual(['opencode/deepseek-v4.1-flash-free', 'opencode/big-pickle']);
    // one of OpenCode's paid models is no place to start either
    expect(freeModelsToTry('opencode', 'opencode/gpt-6.1-terra', withOwn)[0]).toBe('opencode/deepseek-v4.1-flash-free');
    // a first start lists only the person's own providers, OpenCode's own models come later: the preferred ones, unlisted
    const onlyOwn = [{ id: 'github-copilot/gemini-4-hydrogen' }, { id: 'anyapi/openai/gpt-5' }, { id: 'xai/grok-4.7' }];
    expect(freeModelsToTry('opencode', 'github-copilot/gemini-4-hydrogen', onlyOwn)).toEqual([...FREE_MODELS_PREFERRED]);
    expect(freeModelsToTry('opencode', undefined, [])).toEqual([...FREE_MODELS_PREFERRED]);
    // a paid model is never among them
    for (const id of freeModelsToTry('opencode', undefined, withOwn)) expect(isFreeModel('opencode', id)).toBe(true);
  });

  it('reads a retired model out of the server’s words', () => {
    expect(retiredModelError('Internal error: Model glm-5.3-flash-free has been deprecated. Use deepseek-v4.1-flash-free instead.'))
      .toEqual({ kind: 'retired', instead: 'opencode/deepseek-v4.1-flash-free' });
    expect(retiredModelError('model not found: opencode/minimax-m3.1-flash-free')).toEqual({ kind: 'retired' });
    expect(retiredModelError('The requested model is not supported.')).toEqual({ kind: 'retired' });
    // a model that only can't answer now is never learnt as retired
    expect(retiredModelError('Upstream request failed: Model is unavailable')).toEqual({ kind: 'unavailable' });
    expect(retiredModelError('Rate limit reached, try again later')).toBeNull();
    expect(retiredModelError('Cannot read properties of undefined')).toBeNull();
    expect(retiredModelError(undefined)).toBeNull();
  });

  it('keeps retired models out of every list and every start', () => {
    // shipped as retired: GLM 5.3 Flash, which OpenCode's own catalog still named on 2026-11-18
    expect(isRetiredModel('opencode/glm-5.3-flash-free')).toBe(true);
    const listed = [{ id: 'opencode/big-pickle', name: 'opencode/Big Pickle' }, { id: 'opencode/glm-5.3-flash-free', name: 'opencode/GLM 5.3 Flash Free' }, { id: 'opencode/beam-free', name: 'opencode/Beam Free' }];
    expect(labelFreeModels(listed).map((m) => m.id)).toEqual(['opencode/big-pickle', 'opencode/beam-free']);
    expect(freeModelsToTry('opencode', 'opencode/glm-5.3-flash-free', listed)).toEqual(['opencode/big-pickle', 'opencode/beam-free']);
    // one learnt from a turn drops out the same way; only OpenCode's own ids are taken, once
    expect(noteRetiredModel('opencode/beam-free')).toBe(true);
    expect(noteRetiredModel('opencode/beam-free')).toBe(false);
    expect(noteRetiredModel('github-copilot/gpt-6.1-terra')).toBe(false);
    expect(withoutRetired(listed).map((m) => m.id)).toEqual(['opencode/big-pickle']);
  });

  it('moves a chat off a retired model to the one named in its place, else the best free one', () => {
    const models = [{ id: 'opencode/big-pickle' }, { id: 'opencode/deepseek-v4.1-flash-free' }, { id: 'opencode/longcat-2.5-free' }];
    expect(nextFreeModel('opencode', 'opencode/glm-5.3-flash-free', models, 'opencode/deepseek-v4.1-flash-free')).toBe('opencode/deepseek-v4.1-flash-free');
    expect(nextFreeModel('opencode', 'opencode/glm-5.3-flash-free', models)).toBe('opencode/deepseek-v4.1-flash-free');
    expect(nextFreeModel('opencode', 'opencode/big-pickle', models)).toBe('opencode/deepseek-v4.1-flash-free');
    // a paid model named in its place is never taken
    expect(nextFreeModel('opencode', 'opencode/big-pickle', models, 'opencode/claude-sonnet-5')).toBe('opencode/deepseek-v4.1-flash-free');
    expect(nextFreeModel('claude-code', 'x', models)).toBeNull();
  });
});

describe('LABIB: the owner’s choice of free model', () => {
  afterEach(() => setFreeModelChoices([]));
  // as OpenCode lists them on 2026-12-28: the paid Muse Ember 1.1 has nearly the free one's name
  const now = [
    { id: 'opencode/muse-ember-1.1', name: 'opencode/Muse Ember 1.1' }, { id: 'opencode/big-pickle', name: 'opencode/Big Pickle' }, { id: 'opencode/hy4-flash-free', name: 'opencode/Hy4.1 flash Free' },
    { id: 'opencode/deepseek-v4.1-flash-free', name: 'opencode/DeepSeek V4.1 Flash 1214 Free' }, { id: 'opencode/muse-ember-1.1-free', name: 'opencode/Muse Ember 1.1 Free' },
  ];

  it('the built-in list starts on Muse Ember 1.1 Free, and holds free models only', () => {
    expect(FREE_MODELS_PREFERRED[0]).toBe('opencode/muse-ember-1.1-free');
    for (const id of FREE_MODELS_PREFERRED) expect(freeModelChoice(id), id).toBe(id);
    expect(freeModelsToTry('opencode', undefined, now)[0]).toBe('opencode/muse-ember-1.1-free');
  });

  it('the paid muse-ember-1.1 is never picked, wherever it is named', () => {
    const paid = 'opencode/muse-ember-1.1';
    expect(freeModelChoice(paid)).toBeNull();
    expect(readFreeModelChoices({ first: paid, second: null })).toBeNull();
    setFreeModelChoices([paid]);
    expect(freeModelsPreferred()).toEqual([...FREE_MODELS_PREFERRED]);
    for (const models of [now, [], [now[0]!]]) expect(freeModelsToTry('opencode', undefined, models)).not.toContain(paid);
    expect(nextFreeModel('opencode', 'opencode/muse-ember-1.1-free', now, paid)).not.toBe(paid);
    expect(isFreeModel('opencode', paid, 'opencode/Muse Ember 1.1')).toBe(false);
  });

  it('takes only ids that say they are free, of OpenCode’s own', () => {
    for (const bad of [undefined, null, 3, '', 'big-pickle', 'opencode/', 'opencode/-free', 'opencode/free', 'opencode/claude-opus-5-6', 'github-copilot/x-free', 'opencode/x-free ', 'opencode/a/b-free', 'opencode/X-FREE', `opencode/${'x'.repeat(90)}-free`]) expect(freeModelChoice(bad), String(bad)).toBeNull();
    expect(readFreeModelChoices({ first: 'opencode/a-free', second: 'opencode/b-free' })).toEqual(['opencode/a-free', 'opencode/b-free']);
    expect(readFreeModelChoices({ first: 'opencode/a-free', second: null })).toEqual(['opencode/a-free']);
    expect(readFreeModelChoices({ first: null, second: null })).toEqual([]);
    // one bad name spoils the answer: the last good one stays
    for (const bad of [null, 'x', [], {}, { first: 'opencode/a-free', second: 'opencode/b' }, { first: 'opencode/b', second: 'opencode/a-free' }, { first: null, second: 'opencode/a-free' }]) expect(readFreeModelChoices(bad), JSON.stringify(bad)).toBeNull();
  });

  it('goes first; then the second, the built-in ones and any other free one this computer has', () => {
    setFreeModelChoices(['opencode/hy4-flash-free', 'opencode/big-pickle']);
    expect(freeModelsToTry('opencode', undefined, now)).toEqual(['opencode/hy4-flash-free', 'opencode/big-pickle', 'opencode/muse-ember-1.1-free', 'opencode/deepseek-v4.1-flash-free']);
    expect(freeModelsToTry('opencode', undefined, now.filter((m) => !/hy4/.test(m.id)))[0]).toBe('opencode/big-pickle');
    expect(freeModelsToTry('opencode', undefined, [{ id: 'opencode/other-free' }])).toEqual(['opencode/other-free']);
    expect(labelFreeModels(now)[0]!.id).toBe('opencode/hy4-flash-free');
  });

  it('tells a chat Labib picked for from one a person did', () => {
    const t = { providerId: 'opencode', modelId: 'opencode/big-pickle', freePick: 'opencode/big-pickle' };
    expect(isLabibsPick(t)).toBe(true);
    expect(isLabibsPick({ ...t, freePick: undefined })).toBe(false);
    expect(isLabibsPick({ ...t, modelId: 'opencode/hy4-flash-free' })).toBe(false);
    // its agent's own model is the same one, picked by its person
    expect(isLabibsPick(t, 'opencode/big-pickle')).toBe(false);
    expect(isLabibsPick({ ...t, providerId: 'claude-code' })).toBe(false);
  });

  it('scripts/free-models.mjs writes the choice into the built-in list, and nothing that isn’t free', () => {
    const file = readFileSync(new URL('./freeModelsBuiltIn.ts', import.meta.url), 'utf8');
    const ids = (s: string | null) => [...(s ?? '').matchAll(/^ {2}'(.+)',$/gm)].map((m) => m[1]);
    expect(ids(file)).toEqual([...FREE_MODELS_PREFERRED]);
    const written = withChoice(file, { first: 'opencode/hy4-flash-free', second: 'opencode/iceman-free' });
    expect(ids(written)).toEqual(['opencode/hy4-flash-free', 'opencode/iceman-free', 'opencode/big-pickle']);
    expect(withChoice(written!, { first: FREE_MODELS_PREFERRED[0], second: FREE_MODELS_PREFERRED[1] })).toBe(file);
    expect(ids(withChoice(file, { first: 'opencode/big-pickle', second: null }))).toEqual(['opencode/big-pickle']);
    for (const bad of [null, {}, { first: null, second: null }, { first: 'opencode/muse-ember-1.1', second: null }, { first: 'opencode/a-free', second: "opencode/b-free'];" }]) expect(withChoice(file, bad)).toBeNull();
  });
});
