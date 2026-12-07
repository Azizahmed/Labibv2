/**
 * A Labib face as a React element: the SVG of `styleSvg` in a box `size` pixels across, moving as avatar.css says
 * (a breath and a blink on hover, all the time while the agent works; nothing at all under reduced motion).
 *
 * The markup is built from the catalogue's tables only (see render.ts); the one string a caller gives it, the
 * id, is held to `[A-Za-z0-9_-]`. So setting it as inner HTML is safe, and it renders the same on the server
 * (`renderToStaticMarkup`) as in the window.
 */
import { useId, type CSSProperties } from 'react';
import './avatar.css';
import type { AvatarState, Transition } from './catalog';
import { derivedStyle } from './derive';
import { DEFAULT_FACE } from './faces';
import { live, type Activity } from './live';
import { safeId, styleSvg } from './render';
import type { AvatarStyle } from './style';

export interface LabibAvatarProps {
  /** The face to draw. Without it the face is derived from `slug`, or is the default face (the dark gray circle) when there is no slug either. */
  style?: AvatarStyle | null;
  /** A handle that never changes (a bot's id): the face it derives, when `style` is absent. */
  slug?: string;
  /** Pixels across (square). Default 40. */
  size?: number;
  /** What the agent is doing, as the app knows it: picks the state and whether the face moves all the time. */
  activity?: Activity;
  /** Draw this state instead of the one `activity` gives (the studio's preview). */
  state?: AvatarState;
  /** Move all the time, without a hover. Default: what `activity` says (while it works or waits). */
  animate?: boolean;
  /** A soft disc behind the body. */
  framed?: boolean;
  /** Greet the person with a wink or two (an idle face, once, when it opens). */
  greet?: boolean;
  /** The studio's body transition, replayed whenever the markup changes (`cut` has none). */
  enter?: Transition;
  /** Unique within the page when several faces share a style (filter ids are document-global). Default: generated. */
  id?: string;
  className?: string;
  /** The face's accessible name and tooltip. Without one the face is decoration (`aria-hidden`). */
  title?: string;
}

export function LabibAvatar({
  style, slug, size = 40, activity, state, animate, framed = false, greet = false, enter, id, className, title,
}: LabibAvatarProps) {
  const generated = useId();
  const face = style ?? (slug !== undefined ? derivedStyle(slug) : DEFAULT_FACE);
  const moving = live(activity ?? {});
  const drawn: AvatarState = state ?? moving.state;
  const svg = styleSvg(face, { id: safeId(id ?? `lb-${generated}`), state: drawn, framed });
  const box: CSSProperties = { width: size, height: size };
  const classes = ['ff-host', enter && enter !== 'cut' ? `ff-enter-${enter}` : '', className ?? ''].filter(Boolean).join(' ');
  return (
    <span
      className={classes}
      style={box}
      data-animate={(animate ?? moving.animate) ? 'always' : undefined}
      data-greet={greet ? '' : undefined}
      data-state={drawn}
      role={title ? 'img' : undefined}
      aria-label={title}
      aria-hidden={title ? undefined : true}
      title={title}
      dangerouslySetInnerHTML={{ __html: svg }}
    />
  );
}
