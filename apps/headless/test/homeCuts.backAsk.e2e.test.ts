/** The move back, cut as the backend is asked and right after (moves.ts; docs/HOME-PLAN.md, "Every case"). */
import { afterEach, describe, it } from 'vitest';
import { ALL_CUTS, moveBack, stopTwo } from './moves';

afterEach(stopTwo);

describe.each(['the ask, which never arrives', 'the ask, whose answer is lost', 'right after'])('the move back, cut at %s', (step) => {
  it.each(ALL_CUTS)('by the %s', (cut) => moveBack(step, cut), 60_000);
});
