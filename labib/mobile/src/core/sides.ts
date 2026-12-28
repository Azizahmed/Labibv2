/**
 * Left and right on a screen that may run right to left. In the Arabic app React Native reads a style's `left` as the
 * start and `right` as the end, and lays both out by the direction of the box they are in, so `right` lands on the
 * left. Two ways to say a real side: a piece of text asks `textSide`, a box that holds a drawing is `PICTURE_BOX`.
 */

/** The `textAlign` that puts a paragraph at its own side (Arabic on the right, English on the left) in an app that runs `rtl`. */
export const textSide = (dir: 'rtl' | 'ltr', rtl: boolean): 'left' | 'right' => ((dir === 'rtl') === rtl ? 'left' : 'right');

/** A box whose `left` and `right` are the picture's own in either language: nothing turns a drawing around. */
export const PICTURE_BOX = { direction: 'ltr' } as const;
