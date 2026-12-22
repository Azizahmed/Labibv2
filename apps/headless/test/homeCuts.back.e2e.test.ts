/** The move back, cut while the cloud computer finishes, opens and is copied from (moves.ts; docs/HOME-PLAN.md, "Every case"). */
import { afterEach, describe, it } from 'vitest';
import { ALL_CUTS, WHILE_FINISHING, moveBack, stopTwo } from './moves';

afterEach(stopTwo);

describe.each([WHILE_FINISHING, 'the cloud computer opened for the copy', 'the copy, in the middle of a file', 'the compare'])('the move back, cut at %s', (step) => {
  it.each(ALL_CUTS)('by the %s', (cut) => moveBack(step, cut), 60_000);
});
