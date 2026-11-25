/**
 * The app's small building blocks. Layout is logical throughout (start/end, never left/right), and every screen sits
 * in a `Screen`, which sets the layout direction itself: a native screen is its own layout root, so Arabic's right to
 * left has to be said on each (and it takes effect at once when the language changes, with no restart).
 */
import { useRouter } from 'expo-router';
import type { ReactNode } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View, type StyleProp, type TextProps, type TextStyle, type ViewStyle } from 'react-native';
import { SafeAreaView, type Edge } from 'react-native-safe-area-context';
import { useWords } from './hooks';
import { Icon, type IconName } from './Icon';
import { color, font, radius, space } from './theme';

export function Screen({ children, style, edges = ['top'] }: { children: ReactNode; style?: StyleProp<ViewStyle>; edges?: Edge[] }) {
  const { rtl } = useWords();
  return <SafeAreaView edges={edges} style={[{ flex: 1, backgroundColor: color.bg, direction: rtl ? 'rtl' : 'ltr' }, style]}>{children}</SafeAreaView>;
}

type Weight = keyof typeof font;
const SIZES = { title: 26, heading: 19, body: 16, small: 14, tiny: 12 } as const;

export interface AppTextProps extends TextProps {
  size?: keyof typeof SIZES;
  weight?: Weight;
  tone?: 'text' | 'dim' | 'faint' | 'accent' | 'danger' | 'ok' | 'onAccent';
  /** user or bot text of any language: each paragraph aligns by its own first letters */
  auto?: boolean;
}

export function AppText({ size = 'body', weight = 'regular', tone = 'text', auto, style, ...rest }: AppTextProps) {
  const base: TextStyle = {
    fontFamily: font[weight], fontSize: SIZES[size], lineHeight: Math.round(SIZES[size] * 1.45),
    color: tone === 'accent' ? color.accentHi : tone === 'onAccent' ? color.onAccent : color[tone],
    ...(auto ? { textAlign: 'auto', writingDirection: 'auto' } : {}),
  };
  return <Text {...rest} style={[base, style]} />;
}

export function Button({ label, onPress, variant = 'primary', icon, busy, disabled, style }: {
  label: string; onPress: () => void; variant?: 'primary' | 'secondary' | 'danger' | 'ghost'; icon?: IconName; busy?: boolean; disabled?: boolean; style?: StyleProp<ViewStyle>;
}) {
  const bg = variant === 'primary' ? color.accent : variant === 'danger' ? color.danger : variant === 'secondary' ? color.raised : 'transparent';
  const ink = variant === 'primary' ? color.onAccent : variant === 'danger' ? '#fff' : color.text;
  const off = disabled || busy;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled: !!off, busy: !!busy }}
      onPress={off ? undefined : onPress}
      style={({ pressed }) => [styles.button, { backgroundColor: bg, opacity: off ? 0.5 : pressed ? 0.8 : 1, borderColor: variant === 'ghost' ? color.line : 'transparent' }, style]}
    >
      {busy ? <ActivityIndicator color={ink} /> : icon ? <Icon name={icon} size={18} color={ink} /> : null}
      <AppText weight="semibold" size="body" style={{ color: ink }}>{label}</AppText>
    </Pressable>
  );
}

export function Header({ title, back, trailing, subtitle }: { title: string; subtitle?: string; back?: boolean; trailing?: ReactNode }) {
  const router = useRouter();
  const { rtl, t } = useWords();
  return (
    <View style={styles.header}>
      {back ? (
        <Pressable accessibilityRole="button" accessibilityLabel={t('common.back')} hitSlop={12} onPress={() => (router.canGoBack() ? router.back() : router.replace('/'))} style={styles.iconButton}>
          <Icon name={rtl ? 'chevron-right' : 'chevron-left'} color={color.text} />
        </Pressable>
      ) : null}
      <View style={{ flex: 1 }}>
        <AppText weight="bold" size={back ? 'heading' : 'title'} numberOfLines={1}>{title}</AppText>
        {subtitle ? <AppText size="small" tone="dim" numberOfLines={1}>{subtitle}</AppText> : null}
      </View>
      {trailing}
    </View>
  );
}

export function Card({ children, style }: { children: ReactNode; style?: StyleProp<ViewStyle> }) {
  return <View style={[styles.card, style]}>{children}</View>;
}

export function Pill({ label, tone = 'dim' }: { label: string; tone?: 'dim' | 'accent' | 'ok' | 'danger' }) {
  const ink = tone === 'accent' ? color.accentHi : tone === 'ok' ? color.ok : tone === 'danger' ? color.danger : color.dim;
  return (
    <View style={[styles.pill, { borderColor: ink }]}>
      <AppText size="tiny" weight="medium" style={{ color: ink }}>{label}</AppText>
    </View>
  );
}

export function Empty({ icon, title, body, children }: { icon: IconName; title: string; body?: string; children?: ReactNode }) {
  return (
    <View style={styles.empty}>
      <View style={styles.emptyIcon}><Icon name={icon} size={28} color={color.accentHi} /></View>
      <AppText weight="semibold" size="heading" style={{ textAlign: 'center' }}>{title}</AppText>
      {body ? <AppText tone="dim" style={{ textAlign: 'center' }}>{body}</AppText> : null}
      {children}
    </View>
  );
}

export function Dot({ tone }: { tone: 'accent' | 'ok' | 'danger' | 'faint' }) {
  const bg = tone === 'accent' ? color.accentHi : tone === 'ok' ? color.ok : tone === 'danger' ? color.danger : color.faint;
  return <View style={{ width: 9, height: 9, borderRadius: 5, backgroundColor: bg }} />;
}

export const styles = StyleSheet.create({
  button: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: space.sm, minHeight: 48, paddingHorizontal: space.xl, borderRadius: radius.md, borderWidth: 1 },
  header: { flexDirection: 'row', alignItems: 'center', gap: space.md, paddingHorizontal: space.lg, paddingTop: space.md, paddingBottom: space.md },
  iconButton: { width: 40, height: 40, alignItems: 'center', justifyContent: 'center', borderRadius: radius.pill, backgroundColor: color.raised },
  card: { backgroundColor: color.raised, borderRadius: radius.lg, padding: space.lg, gap: space.sm },
  pill: { borderWidth: 1, borderRadius: radius.pill, paddingHorizontal: space.sm, paddingVertical: 2 },
  empty: { alignItems: 'center', gap: space.md, paddingHorizontal: space.xxl, paddingVertical: space.xxl },
  emptyIcon: { width: 64, height: 64, borderRadius: 32, backgroundColor: color.raised, alignItems: 'center', justifyContent: 'center' },
});
