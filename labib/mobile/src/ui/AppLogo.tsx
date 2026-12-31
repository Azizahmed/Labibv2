/**
 * An app's logo in the marketplace. Composio's logos are SVG, which an `Image` can't draw: the markup is read, made
 * safe for react-native-svg (`nativeSafeSvg`: it aborts on a filter it can't draw) and drawn; a picture is shown as
 * one; anything that fails is the link icon.
 */
import { useEffect, useState } from 'react';
import { Image, View } from 'react-native';
import { SvgXml } from 'react-native-svg';
import { nativeSafeSvg, svgInAddress } from '../core/nativeSvg';
import { Icon } from './Icon';
import { useTheme } from './theme';

const held = new Map<string, string | null>();

export function AppLogo({ uri, size = 40 }: { uri: string | undefined; size?: number }) {
  const { c } = useTheme();
  const [svg, setSvg] = useState<string | null | undefined>(uri ? held.get(uri) : null);
  const [picture, setPicture] = useState(false);
  useEffect(() => {
    if (!uri || held.has(uri)) return;
    // Jadawel's comes with the list, drawn in the address itself (Android fetches only http addresses)
    const drawn = svgInAddress(uri);
    if (drawn) { const safe = nativeSafeSvg(drawn); held.set(uri, safe); setSvg(safe); return; }
    let gone = false;
    void fetch(uri).then(async (r) => {
      const type = r.headers.get('content-type') ?? '';
      if (!r.ok) throw new Error(String(r.status));
      if (!type.includes('svg')) { if (!gone) setPicture(true); return; }
      const text = await r.text();
      const safe = text.includes('<svg') ? nativeSafeSvg(text) : null;
      held.set(uri, safe);
      if (!gone) setSvg(safe);
    }).catch(() => { held.set(uri, null); if (!gone) setSvg(null); });
    return () => { gone = true; };
  }, [uri]);
  const box = { width: size, height: size, borderRadius: size / 2, backgroundColor: '#ffffff', alignItems: 'center', justifyContent: 'center', overflow: 'hidden' } as const;
  if (uri && picture) return <Image source={{ uri }} style={box} />;
  if (svg) return <View style={box}><SvgXml xml={svg} width={size * 0.7} height={size * 0.7} /></View>;
  return <View style={[box, { backgroundColor: c.accentSoft }]}><Icon name="link" size={size / 2} color={c.accentStrong} /></View>;
}
