/** The move up, cut at each step of the copy and the compare (moves.ts; docs/HOME-PLAN.md, "Every case"). */
import { afterEach, describe, it } from 'vitest';
import { ALL_CUTS, moveUp, stopTwo } from './moves';

afterEach(stopTwo);

describe.each(['the first merge', 'the copy, in the middle of a file', 'just latched', 'the compare'])('the move up, cut at %s', (step) => {
  it.each(ALL_CUTS)('by the %s', (cut) => moveUp(step, cut), 60_000);
});
