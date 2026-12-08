/**
 * Labib's logo, the new brand kit's (the mark and LABIB): the phone's welcome and pairing screens. It replaces the old owl
 * wordmark (the owner, wave 4). The letters follow light and dark (core/brandLogo.ts).
 */
import { View } from 'react-native';
import { SvgXml } from 'react-native-svg';
import { LOGO_RATIO, brandLogoSvg } from '../core/brandLogo';
import { useTheme } from './theme';

export function BrandLogo({ width, label }: { width: number; label?: string }) {
  const { scheme } = useTheme();
  const height = Math.round(width / LOGO_RATIO);
  return (
    <View accessible={!!label} accessibilityRole={label ? 'image' : undefined} accessibilityLabel={label} style={{ width, height, alignSelf: 'center' }}>
      <SvgXml xml={brandLogoSvg(scheme)} width={width} height={height} />
    </View>
  );
}
