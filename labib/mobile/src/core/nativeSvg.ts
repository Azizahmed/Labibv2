/**
 * SVG markup made for the desktop (the bots' faces, @labib/avatar), made safe for react-native-svg on a phone.
 *
 * react-native-svg draws filter primitives natively, and its Android and iOS code reads an `<feBlend>`'s `mode` as an
 * enum of five values (normal, multiply, screen, darken, lighten: `src/fabric/FeBlendNativeComponent.ts`). Any other
 * mode does not fall back: the native props parser aborts the whole app. The faces' matte grain is blended in with
 * `soft-light`, so the phone closed itself as soon as a paired computer's bots showed on its home screen.
 *
 * An `<feBlend>` with a mode the phone can't draw becomes a pass-through of what it blends onto (`in2`, the picture
 * under the grain), under the same `result`: the face keeps its shape, light and rim, without the faint grain.
 */
export const NATIVE_BLEND_MODES: ReadonlySet<string> = new Set(['normal', 'multiply', 'screen', 'darken', 'lighten']);

const attr = (attrs: string, name: string): string | undefined => new RegExp(`(?:^|\\s)${name}="([^"]*)"`).exec(attrs)?.[1];

export function nativeSafeSvg(xml: string): string {
  return xml.replace(/<feBlend\b([^>]*?)\/?>(?:\s*<\/feBlend>)?/g, (whole, attrs: string) => {
    const mode = attr(attrs, 'mode') ?? 'normal';
    if (NATIVE_BLEND_MODES.has(mode)) return whole;
    const under = attr(attrs, 'in2') ?? 'SourceGraphic';
    const result = attr(attrs, 'result');
    return `<feOffset in="${under}" dx="0" dy="0"${result !== undefined ? ` result="${result}"` : ''}/>`;
  });
}

/** the drawing in a `data:image/svg+xml,…` address (percent-encoded), or null for any other address */
export function svgInAddress(uri: string): string | null {
  const m = /^data:image\/svg\+xml(?:;charset=utf-8)?,(.+)$/is.exec(uri);
  if (!m) return null;
  try { return decodeURIComponent(m[1]!); } catch { return null; }
}
