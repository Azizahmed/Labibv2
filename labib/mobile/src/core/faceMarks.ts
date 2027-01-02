/**
 * A face's state mark (@labib/avatar portrait.ts: the dots, the line being written, the cog, the blue dot) taken apart
 * so the phone can move it: the desktop moves it with CSS, which react-native-svg doesn't run, so each moving piece is
 * drawn as a layer of its own over the face. Put back at rest the layers are the same still drawing. Pure: ui/LiveMark.tsx
 * moves them.
 */

export type Move = 'dot' | 'ink' | 'cog' | 'ping';

export interface FaceLayers {
  /** the face without its mark */
  face: string;
  /** what of the mark holds still (its bubble or badge), or null */
  still: string | null;
  /** the pieces that move, in the order drawn */
  moving: { move: Move; xml: string }[];
}

const MARK = '<g class="ff-badge">';
const MOVING = /<(g|path|circle) class="ff-(thinking|ink|cog|ping)"[^>]*?(?:\/>|>[\s\S]*?<\/\1>)/;
const layer = (inside: string) => `<svg viewBox="0 0 100 100" width="100%" height="100%">${inside}</svg>`;

export function faceLayers(xml: string): FaceLayers {
  const at = xml.indexOf(MARK);
  if (at < 0) return { face: xml, still: null, moving: [] };
  const mark = xml.slice(at + MARK.length, xml.lastIndexOf('</g></svg>'));
  const found = MOVING.exec(mark);
  const still = found ? mark.replace(found[0], '') : mark;
  const move = found?.[2] === 'thinking' ? 'dot' : (found?.[2] as Move | undefined);
  // the three dots pulse one after another, so each is a layer
  const pieces = !found ? [] : move === 'dot' ? found[0].match(/<circle [^>]*\/>/g) ?? [] : [found[0]];
  return { face: `${xml.slice(0, at)}</svg>`, still: still ? layer(still) : null, moving: pieces.map((p) => ({ move: move!, xml: layer(p) })) };
}
