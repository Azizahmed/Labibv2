/**
 * How the window's deck of notices answers a click and focus. The Toaster asks these so the rules can be tested
 * without a page: the window's tests run without a DOM.
 */

/**
 * Opening a notice (a click on its body, or Enter): its chat comes up, and the card goes, except while an outward
 * action counts down on it. Then the card and its Undo stay: closing it would leave the action to run unseen.
 */
export function closesOnOpen(n: { countdown?: unknown }): boolean {
  return !n.countdown;
}

/**
 * What happened to focus in the deck. `in`: something in it took focus (`keyboard`: by Tab or Alt+T, not a click);
 * `out`: something in it lost focus (`inside`: to another part of it); `changed`: the notices changed (`inside`: the
 * focused element is still in the deck); `escape` and `empty`: Esc, or no notices left.
 */
export type DeckFocusEvent =
  | { type: 'in'; keyboard: boolean }
  | { type: 'out'; inside: boolean }
  | { type: 'changed'; inside: boolean }
  | { type: 'escape' }
  | { type: 'empty' };

/**
 * Whether focus in the deck holds it open and its timers, as hovering does. Only keyboard focus holds it: a click
 * leaves focus on a card after the mouse has gone. It lets go when the focused element goes with a change to the
 * notices (Undo turning busy), since Chromium sends no focusout for an element that is removed.
 */
export function deckFocus(held: boolean, e: DeckFocusEvent): boolean {
  switch (e.type) {
    case 'in': return e.keyboard || held;
    case 'out': return e.inside ? held : false;
    case 'changed': return held && e.inside;
    case 'escape':
    case 'empty': return false;
  }
}
