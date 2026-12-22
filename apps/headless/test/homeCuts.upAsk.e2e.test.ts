/** The move up, cut as the backend is asked and right after (moves.ts; docs/HOME-PLAN.md, "Every case"). */
import { afterEach, describe, it } from 'vitest';
import { ALL_CUTS, moveUp, stopTwo } from './moves';

afterEach(stopTwo);

describe.each(['the ask, which never arrives', 'the ask, whose answer is lost', 'right after'])('the move up, cut at %s', (step) => {
  it.each(ALL_CUTS)('by the %s', (cut) => moveUp(step, cut), 60_000);
});
