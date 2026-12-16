/**
 * The app's small building blocks, in the desktop's manner (Rare UI's at a phone's size: filled squircle controls with
 * no border, cards whose edge is a hairline, semibold labels). Layout is logical throughout (start/end, never
 * left/right), and every screen sits in a `Screen`, which sets the layout direction itself: a native screen is its own
 * layout root, so Arabic's right to left has to be said on each (and it takes effect at once when the language changes).
 */
import { useRouter } from 'expo-router';
import { Children, isValidElement, type ReactNode } from 'react';
import {
  ActivityIndicator, I18nManager, KeyboardAvoidingView, Modal, Pressable, StyleSheet, Switch as RNSwitch, Text, TextInput, View,
  type StyleProp, type TextInputProps, type TextProps, type TextStyle, type ViewStyle,
} from 'react-native';
import { SafeAreaView, useSafeAreaInsets, type Edge } from 'react-native-safe-area-context';
import { FONT_NAMES, familyFor, latinRuns, lineFor, textAlignStyle, textDir, TYPE, type TypeRole, type Weight } from '../core/theme';
import { haptics } from '../platform/haptics';
import { useWords } from './hooks';
import { Icon, type IconName } from './Icon';
import { makeStyles, radius, space, tap, useTheme } from './theme';

export function Screen({ children, style, edges = ['top'], tone = 'bg' }: { children: ReactNode; style?: StyleProp<ViewStyle>; edges?: Edge[]; tone?: 'bg' | 'side' }) {
  const { rtl } = useWords();
  const { c } = useTheme();
  return <SafeAreaView edges={edges} style={[{ flex: 1, backgroundColor: tone === 'side' ? c.side : c.bg, direction: rtl ? 'rtl' : 'ltr' }, style]}>{children}</SafeAreaView>;
}

/**
 * What sits above the keyboard while it is open: the chat's composer, a form's last field. Android draws the app
 * edge to edge (behind the system bars and the keyboard), so the window no longer shrinks for the keyboard
 * (`adjustResize` does nothing there): on Android as on iOS the frame takes the keyboard's height as padding.
 */
export function KeyboardFrame({ children, style }: { children: ReactNode; style?: StyleProp<ViewStyle> }) {
  return <KeyboardAvoidingView style={[{ flex: 1 }, style]} behavior="padding">{children}</KeyboardAvoidingView>;
}

export type Tone = 'fg' | 'fg2' | 'muted' | 'faint' | 'accent' | 'accentStrong' | 'danger' | 'success' | 'warning' | 'onAccent' | 'link' | 'primaryFg';

/** The plain text of children, when they are words (to choose a font by their letters). */
function wordsOf(children: ReactNode): string | undefined {
  let out = '';
  let words = true;
  Children.forEach(children, (ch) => {
    if (typeof ch === 'string' || typeof ch === 'number') out += String(ch);
    else if (isValidElement(ch)) {
      const inner = wordsOf((ch.props as { children?: ReactNode }).children);
      if (inner === undefined) words = false; else out += inner;
    }
  });
  return words ? out : undefined;
}

/**
 * The text alignment that puts a paragraph at its own side: React Native swaps left and right when the app runs right to
 * left (I18nManager), so the physical side is asked for through that.
 */
function alignFor(dir: 'rtl' | 'ltr'): 'left' | 'right' {
  const physical = dir === 'rtl' ? 'right' : 'left';
  return I18nManager.isRTL && I18nManager.doLeftAndRightSwapInRTL ? (physical === 'left' ? 'right' : 'left') : physical;
}

/**
 * A text's style for its own side (what `own` does): an English line starts on the left in the Arabic app and an Arabic
 * one on the right in the English app. Words with no letters (a number) keep the app's side.
 */
export function ownSide(words: string | undefined): TextStyle | undefined {
  const dir = textDir(words);
  return dir ? atSide(dir) : undefined;
}

/** A text's style that sets it in one direction from that direction's side (a command reads left to right, from the left). */
export const atSide = (dir: 'rtl' | 'ltr'): TextStyle => ({ textAlign: alignFor(dir), writingDirection: dir });

/**
 * A row's direction for someone's words in it (a form's toggle and its label, a choice's chips): the row runs the
 * other way when the words read against the app, so an English label's switch sits at its end on the right.
 */
export function ownRow(words: string | undefined, appRtl: boolean): 'row' | 'row-reverse' {
  const dir = textDir(words);
  return dir && (dir === 'rtl') !== appRtl ? 'row-reverse' : 'row';
}

export interface AppTextProps extends TextProps {
  size?: TypeRole;
  weight?: Weight;
  tone?: Tone;
  /** someone's words (a bot's, the person's) in any language: its font by its own letters, each paragraph aligned by its first */
  auto?: boolean;
  /** the words to choose the font by, when the children are not plain words */
  fontText?: string;
  /** a message's words: each paragraph sits at its own side (English starts on the left in the Arabic app) */
  own?: boolean;
  /** nested inline span inside another `AppText`: keeps font selection, omits alignment/direction so parent alignment holds */
  inline?: boolean;
  children?: ReactNode;
}

export function AppText({ size = 'body', weight = 'regular', tone = 'fg', auto, fontText, own: ownSide_, inline, style, children, ...rest }: AppTextProps) {
  const t = useTheme();
  const words = auto || fontText !== undefined ? fontText ?? wordsOf(children) ?? '' : undefined;
  const family = words !== undefined ? familyFor(t.lang, words) : t.family;
  // someone's words align by their own first letter: English in the Arabic app starts on the left, and the other way round
  const own = auto && ownSide_ && !inline ? ownSide(words) : undefined;
  const base: TextStyle = {
    fontFamily: FONT_NAMES[family][weight], fontSize: TYPE[size].size, lineHeight: lineFor(size, family),
    color: t.c[tone === 'onAccent' ? 'onAccent' : tone],
    ...textAlignStyle({ auto, own: own as { textAlign: 'left' | 'right'; writingDirection: 'rtl' | 'ltr' } | undefined, inline }),
  };
  // Naskh's own Latin letters are serif: an English word inside Arabic words keeps the Latin face
  const body = family === 'naskh' && typeof children === 'string' && /[A-Za-z]/.test(children)
    ? latinRuns(children).map((r, i) => (r.latin ? <Text key={i} style={{ fontFamily: FONT_NAMES[t.look === 'labib' ? 'plex' : 'geist'][weight] }}>{r.text}</Text> : r.text))
    : children;
  return <Text {...rest} style={[base, style]}>{body}</Text>;
}

export type ButtonVariant = 'primary' | 'strong' | 'secondary' | 'ghost' | 'danger' | 'soft';

export function Button({ label, onPress, variant = 'primary', size = 'md', icon, busy, disabled, style, haptic = true, accessibilityLabel, own }: {
  label: string; onPress: () => void; variant?: ButtonVariant; size?: 'md' | 'sm'; icon?: IconName; busy?: boolean; disabled?: boolean; style?: StyleProp<ViewStyle>;
  /** a light tap under the finger (on by default) */
  haptic?: boolean; accessibilityLabel?: string;
  /** the label is someone's words (a bot's option): its font by its letters, and it starts at its own side */
  own?: boolean;
}) {
  const { c } = useTheme();
  const { rtl } = useWords();
  const s = useKit();
  const bg = { primary: c.accent, strong: c.primary, secondary: c.surface2, ghost: 'transparent', danger: c.dangerSoft, soft: c.accentSoft }[variant];
  const ink = { primary: c.onAccent, strong: c.primaryFg, secondary: c.fg, ghost: c.fg, danger: c.danger, soft: c.accentStrong }[variant];
  const off = disabled || busy;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? label}
      accessibilityState={{ disabled: !!off, busy: !!busy }}
      onPress={off ? undefined : () => { if (haptic) haptics.press(); onPress(); }}
      hitSlop={size === 'sm' ? 6 : 0}
      style={({ pressed }) => [size === 'sm' ? s.buttonSm : s.button, { backgroundColor: bg, opacity: off ? 0.45 : pressed ? 0.75 : 1 }, style, own ? { flexDirection: ownRow(label, rtl) } : null]}
    >
      {busy ? <ActivityIndicator color={ink} size="small" /> : icon ? <Icon name={icon} size={size === 'sm' ? 15 : 18} color={ink} /> : null}
      <AppText weight="semibold" size={size === 'sm' ? 'small' : 'body'} auto={own} own={own} style={{ color: ink, flexShrink: 1 }} numberOfLines={1}>{label}</AppText>
    </Pressable>
  );
}

/** A round button with an icon (a header's, the composer's). */
export function IconButton({ icon, label, onPress, tone = 'quiet', size = 40, disabled }: { icon: IconName; label: string; onPress: () => void; tone?: 'quiet' | 'accent' | 'plain'; size?: number; disabled?: boolean }) {
  const { c } = useTheme();
  const bg = tone === 'accent' ? c.accent : tone === 'quiet' ? c.surface2 : 'transparent';
  const ink = tone === 'accent' ? c.onAccent : c.fg;
  return (
    <Pressable
      accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ disabled: !!disabled }}
      onPress={disabled ? undefined : onPress} hitSlop={Math.max(0, (tap - size) / 2)}
      style={({ pressed }) => ({ width: size, height: size, borderRadius: size / 2, alignItems: 'center', justifyContent: 'center', backgroundColor: bg, opacity: disabled ? 0.4 : pressed ? 0.7 : 1 })}
    >
      <Icon name={icon} size={Math.round(size * 0.48)} color={ink} />
    </Pressable>
  );
}

/** Floating circular action button (AppuBot chrome: raised surface with hairline edge, optional badge). */
export function CircleButton({ icon, label, onPress, tone = 'surface', size = 44, badge, badgeDot, disabled }: {
  icon: IconName; label: string; onPress: () => void; tone?: 'surface' | 'accent'; size?: number;
  badge?: number; badgeDot?: boolean; disabled?: boolean;
}) {
  const { c } = useTheme();
  const bg = tone === 'accent' ? c.accent : c.raised;
  const ink = tone === 'accent' ? c.onAccent : c.fg;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: !!disabled }}
      onPress={disabled ? undefined : () => { haptics.tick(); onPress(); }}
      hitSlop={Math.max(0, (tap - size) / 2)}
      style={({ pressed }) => ({
        width: size, height: size, borderRadius: size / 2, alignItems: 'center', justifyContent: 'center',
        backgroundColor: bg, borderWidth: tone === 'surface' ? StyleSheet.hairlineWidth : 0, borderColor: c.hairline,
        opacity: disabled ? 0.4 : pressed ? 0.72 : 1,
      })}
    >
      <Icon name={icon} size={Math.round(size * 0.46)} color={ink} />
      {badge && badge > 0 ? (
        <View style={{ position: 'absolute', top: -2, end: -2, minWidth: 18, height: 18, borderRadius: 9, paddingHorizontal: 4, backgroundColor: c.accent, alignItems: 'center', justifyContent: 'center', borderWidth: 1.5, borderColor: c.bg }}>
          <AppText size="note" weight="bold" style={{ color: c.onAccent, fontSize: 10, lineHeight: 12 }}>{badge > 99 ? '99+' : String(badge)}</AppText>
        </View>
      ) : badgeDot ? (
        <View style={{ position: 'absolute', top: 1, end: 1, width: 10, height: 10, borderRadius: 5, backgroundColor: c.attention, borderWidth: 1.5, borderColor: c.bg }} />
      ) : null}
    </Pressable>
  );
}

/** Full-pill search field (Home bottom dock, Settings search, Marketplace search). */
export function SearchPill({ value, onChangeText, placeholder, onFocus, autoFocus, style }: {
  value: string; onChangeText: (text: string) => void; placeholder: string; onFocus?: () => void; autoFocus?: boolean; style?: StyleProp<ViewStyle>;
}) {
  const t = useTheme();
  const { t: say } = useWords();
  const s = useKit();
  const family = familyFor(t.lang, value || placeholder);
  const dir = textDir(value) ?? textDir(placeholder) ?? (t.rtl ? 'rtl' : 'ltr');
  return (
    <View style={[s.searchPill, style]}>
      <Icon name="search" size={18} color={t.c.muted} />
      <TextInput
        value={value}
        onChangeText={onChangeText}
        onFocus={onFocus}
        autoFocus={autoFocus}
        placeholder={placeholder}
        placeholderTextColor={t.c.faint}
        selectionColor={t.c.accent}
        returnKeyType="search"
        autoCorrect={false}
        accessibilityLabel={placeholder}
        style={[s.searchInput, { fontFamily: FONT_NAMES[family].regular, textAlign: dir === 'rtl' ? 'right' : 'left', writingDirection: 'auto' } as TextStyle]}
      />
      {value ? (
        <Pressable accessibilityRole="button" accessibilityLabel={say('common.close')} onPress={() => onChangeText('')} hitSlop={8}>
          <Icon name="x" size={16} color={t.c.muted} />
        </Pressable>
      ) : null}
    </View>
  );
}

export interface PopoverItem {
  id: string;
  label: string;
  icon: IconName;
  onPress: () => void;
  danger?: boolean;
}

/** Floating popover menu anchored at top-end (chat `...` menu). */
export function PopoverMenu({ open, onClose, items }: { open: boolean; onClose: () => void; items: readonly PopoverItem[] }) {
  const { rtl, t } = useWords();
  const { c } = useTheme();
  const s = useKit();
  const insets = useSafeAreaInsets();
  return (
    <Modal visible={open} transparent animationType="fade" onRequestClose={onClose} statusBarTranslucent>
      <View style={{ flex: 1, direction: rtl ? 'rtl' : 'ltr' }}>
        <Pressable style={s.popoverDim} onPress={onClose} accessibilityRole="button" accessibilityLabel={t('common.close')} />
        <View style={[s.popoverCard, { top: insets.top + 64 }]}>
          {items.map((item) => (
            <Pressable
              key={item.id}
              accessibilityRole="button"
              accessibilityLabel={item.label}
              onPress={() => { haptics.tick(); onClose(); item.onPress(); }}
              style={({ pressed }) => [s.popoverRow, pressed && { backgroundColor: c.surface2 }]}
            >
              <Icon name={item.icon} size={19} color={item.danger ? c.danger : c.fg2} />
              <AppText weight="medium" tone={item.danger ? 'danger' : 'fg'} numberOfLines={1} style={{ flex: 1 }}>{item.label}</AppText>
            </Pressable>
          ))}
        </View>
      </View>
    </Modal>
  );
}

/**
 * A screen's head: a big title (a tab), or a back button and a title (a screen opened from one). `center`: a chat's
 * head, the bot's face and name in a pill in the middle, as the desktop's chat has it.
 */
export function Header({ title, back, trailing, subtitle, center, leading }: { title: string; subtitle?: string; back?: boolean; trailing?: ReactNode; center?: ReactNode; leading?: ReactNode }) {
  const router = useRouter();
  const { rtl, t } = useWords();
  const s = useKit();
  const goBack = () => (router.canGoBack() ? router.back() : router.replace('/'));
  const backBtn = back ? <CircleButton icon={rtl ? 'chevron-right' : 'chevron-left'} label={t('common.back')} onPress={goBack} size={42} /> : leading;
  if (center) {
    return (
      <View style={s.headerCenter}>
        <View style={s.headerSide}>{backBtn}</View>
        <View style={{ flex: 1, alignItems: 'center' }}>{center}</View>
        <View style={[s.headerSide, { alignItems: 'flex-end' }]}>{trailing}</View>
      </View>
    );
  }
  return (
    <View style={back ? s.headerSmall : s.header}>
      {backBtn}
      <View style={{ flex: 1 }}>
        <AppText weight="bold" size={back ? 'heading' : 'title'} numberOfLines={1}>{title}</AppText>
        {subtitle ? <AppText size="small" tone="muted" numberOfLines={1}>{subtitle}</AppText> : null}
      </View>
      {trailing}
    </View>
  );
}

/** A raised card: the desktop's `glass-raised` (its edge a hairline, a soft shadow on light). */
export function Card({ children, style }: { children: ReactNode; style?: StyleProp<ViewStyle> }) {
  const s = useKit();
  return <View style={[s.card, style]}>{children}</View>;
}

export type PillTone = 'accent' | 'success' | 'danger' | 'warning' | 'muted';

/** A small rounded label (the cards' `lb-gu-badge`). */
export function Pill({ label, tone = 'accent' }: { label: string; tone?: PillTone }) {
  const { c } = useTheme();
  const [bg, ink] = { accent: [c.accentSoft, c.accentStrong], success: [c.successSoft, c.success], danger: [c.dangerSoft, c.danger], warning: [c.warningSoft, c.warning], muted: [c.surface2, c.muted] }[tone];
  return (
    <View style={{ backgroundColor: bg, borderRadius: radius.pill, paddingHorizontal: space.sm, minHeight: 20, justifyContent: 'center' }}>
      <AppText size="note" weight="semibold" style={{ color: ink }} numberOfLines={1}>{label}</AppText>
    </View>
  );
}

/** What a list says when it has nothing: an icon, what this place is for, and what to do (`children`: the action). */
export function Empty({ icon, title, body, children }: { icon: IconName; title: string; body?: string; children?: ReactNode }) {
  const s = useKit();
  const { c } = useTheme();
  return (
    <View style={s.empty}>
      <View style={s.emptyIcon}><Icon name={icon} size={28} color={c.accentStrong} /></View>
      <AppText weight="semibold" size="heading" style={{ textAlign: 'center' }}>{title}</AppText>
      {body ? <AppText tone="muted" style={{ textAlign: 'center' }}>{body}</AppText> : null}
      {children}
    </View>
  );
}

export type DotTone = 'accent' | 'success' | 'danger' | 'attention' | 'unread' | 'faint';

export function Dot({ tone, size = 9 }: { tone: DotTone; size?: number }) {
  const { c } = useTheme();
  const bg = { accent: c.accent, success: c.success, danger: c.danger, attention: c.attention, unread: c.unread, faint: c.faint }[tone];
  return <View style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: bg }} />;
}

/**
 * A field to type in (the desktop's `lb-field`): a filled, borderless box that rings in the accent while typing. What is
 * typed (else the placeholder) sits at its own side: an English placeholder starts on the left in the Arabic app. A
 * TextInput's `textAlign` is not swapped for right to left, so the side is said as it is.
 */
export function Field({ style, multiline, invalid, near, ...rest }: TextInputProps & {
  invalid?: boolean;
  /** the words the field belongs to (its label): their side when neither what is typed nor the placeholder has letters (a number) */
  near?: string;
}) {
  const t = useTheme();
  const s = useKit();
  const text = typeof rest.value === 'string' ? rest.value : '';
  const family = familyFor(t.lang, text || (rest.placeholder ?? ''));
  const dir = textDir(text) ?? textDir(rest.placeholder) ?? textDir(near) ?? (t.rtl ? 'rtl' : 'ltr');
  return (
    <TextInput
      placeholderTextColor={t.c.faint}
      selectionColor={t.c.accent}
      multiline={multiline}
      {...rest}
      style={[s.field, { fontFamily: FONT_NAMES[family].regular, textAlign: dir === 'rtl' ? 'right' : 'left', writingDirection: 'auto' } as TextStyle, multiline && { minHeight: 88, textAlignVertical: 'top', paddingTop: 12 }, invalid && { borderColor: t.c.danger }, style]}
    />
  );
}

/** A choice to tap (a form's option, a declarative card's chip): filled, the picked one in the accent. */
export function Chip({ label, on, onPress, disabled, check }: { label: string; on: boolean; onPress: () => void; disabled?: boolean; check?: boolean }) {
  const { c } = useTheme();
  const s = useKit();
  return (
    <Pressable
      accessibilityRole={check ? 'checkbox' : 'radio'} accessibilityState={{ checked: on, disabled: !!disabled }}
      onPress={disabled ? undefined : () => { haptics.tick(); onPress(); }}
      style={({ pressed }) => [s.chip, { backgroundColor: on ? c.accent : c.surface2, opacity: disabled ? 0.5 : pressed ? 0.75 : 1 }]}
    >
      {check && on ? <Icon name="check" size={13} color={c.onAccent} strokeWidth={2.6} /> : null}
      <AppText size="small" weight="semibold" auto style={{ color: on ? c.onAccent : c.fg }}>{label}</AppText>
    </Pressable>
  );
}

export function Switch({ value, onValueChange, disabled, label }: { value: boolean; onValueChange: (v: boolean) => void; disabled?: boolean; label?: string }) {
  const { c } = useTheme();
  return (
    <RNSwitch
      value={value} disabled={disabled} accessibilityLabel={label}
      onValueChange={(v) => { haptics.tick(); onValueChange(v); }}
      trackColor={{ true: c.accent, false: c.surface3 }} thumbColor="#ffffff" ios_backgroundColor={c.surface3}
    />
  );
}

/** A group of rows under a small heading (Settings), the desktop's settings sections. */
export function Section({ title, children, footer }: { title?: string; children: ReactNode; footer?: string }) {
  const s = useKit();
  return (
    <View style={{ gap: space.sm }}>
      {title ? <AppText size="small" weight="semibold" tone="muted" style={{ paddingHorizontal: space.xs }}>{title}</AppText> : null}
      <View style={s.group}>{children}</View>
      {footer ? <AppText size="note" tone="muted" style={{ paddingHorizontal: space.xs }}>{footer}</AppText> : null}
    </View>
  );
}

/** One row of a section: a label (and a line under it), what it shows on the end, and a tap. */
export function Row({ label, value, onPress, trailing, last, icon, bareIcon, danger }: { label: string; value?: string; onPress?: () => void; trailing?: ReactNode; last?: boolean; icon?: IconName; bareIcon?: boolean; danger?: boolean }) {
  const s = useKit();
  const { c } = useTheme();
  const body = (pressed: boolean) => (
    <View style={[s.row, !last && s.rowLine, pressed && { backgroundColor: c.surface2 }]}>
      {icon ? (bareIcon ? <View style={s.rowBareIcon}><Icon name={icon} size={20} color={danger ? c.danger : c.fg2} /></View> : <View style={s.rowIcon}><Icon name={icon} size={18} color={danger ? c.danger : c.fg2} /></View>) : null}
      <View style={{ flex: 1, gap: 1 }}>
        <AppText auto tone={danger ? 'danger' : 'fg'} weight="medium">{label}</AppText>
        {value ? <AppText size="small" tone="muted" auto>{value}</AppText> : null}
      </View>
      {trailing}
    </View>
  );
  return onPress
    ? <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={() => { haptics.tick(); onPress(); }}>{({ pressed }) => body(pressed)}</Pressable>
    : body(false);
}

export const useKit = makeStyles((t) => ({
  button: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: space.sm, minHeight: tap, paddingHorizontal: space.xl, borderRadius: radius.controlLg },
  buttonSm: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, minHeight: 36, paddingHorizontal: 14, borderRadius: radius.control },
  header: { flexDirection: 'row', alignItems: 'center', gap: space.md, paddingHorizontal: space.lg, paddingTop: space.md, paddingBottom: space.md },
  headerSmall: { flexDirection: 'row', alignItems: 'center', gap: space.md, paddingHorizontal: space.lg, paddingTop: space.sm, paddingBottom: space.sm, minHeight: 56 },
  headerCenter: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: space.lg, paddingVertical: space.sm, minHeight: 60 },
  headerSide: { width: 48, alignItems: 'flex-start' },
  card: {
    backgroundColor: t.c.raised, borderRadius: radius.card, padding: space.lg, gap: space.sm,
    borderWidth: StyleSheet.hairlineWidth, borderColor: t.c.hairline,
    ...(t.scheme === 'light' ? { shadowColor: t.c.shadow, shadowOpacity: 0.06, shadowRadius: 10, shadowOffset: { width: 0, height: 3 }, elevation: 1 } : {}),
  },
  empty: { alignItems: 'center', gap: space.md, paddingHorizontal: space.xxl, paddingVertical: space.xxl, marginTop: space.xl },
  emptyIcon: { width: 64, height: 64, borderRadius: 32, backgroundColor: t.c.accentSoft, alignItems: 'center', justifyContent: 'center' },
  field: {
    minHeight: tap, paddingHorizontal: space.md, paddingVertical: 10, borderRadius: radius.controlLg, fontSize: 16, color: t.c.fg,
    backgroundColor: t.c.surface2, borderWidth: 1, borderColor: 'transparent',
  },
  searchPill: {
    flexDirection: 'row', alignItems: 'center', gap: space.sm, minHeight: 48, paddingHorizontal: space.lg,
    borderRadius: radius.pill, backgroundColor: t.c.raised, borderWidth: StyleSheet.hairlineWidth, borderColor: t.c.hairline,
  },
  searchInput: { flex: 1, fontSize: 16, color: t.c.fg, paddingVertical: 8 },
  popoverDim: { position: 'absolute', top: 0, bottom: 0, start: 0, end: 0, backgroundColor: 'rgba(0,0,0,0.28)' },
  popoverCard: {
    position: 'absolute', end: space.lg, minWidth: 230, borderRadius: 20, paddingVertical: space.xs,
    backgroundColor: t.c.raised, borderWidth: StyleSheet.hairlineWidth, borderColor: t.c.hairline,
    shadowColor: t.c.shadow, shadowOpacity: 0.18, shadowRadius: 18, shadowOffset: { width: 0, height: 8 }, elevation: 8,
  },
  popoverRow: { flexDirection: 'row', alignItems: 'center', gap: space.md, paddingHorizontal: space.lg, minHeight: 50 },
  chip: { flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 36, paddingHorizontal: 14, borderRadius: radius.pill },
  group: { backgroundColor: t.c.raised, borderRadius: 20, overflow: 'hidden', borderWidth: StyleSheet.hairlineWidth, borderColor: t.c.hairline },
  row: { flexDirection: 'row', alignItems: 'center', gap: space.md, paddingHorizontal: space.lg, paddingVertical: space.md, minHeight: 56 },
  rowLine: { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: t.c.borderSubtle },
  rowIcon: { width: 32, height: 32, borderRadius: radius.control, backgroundColor: t.c.surface2, alignItems: 'center', justifyContent: 'center' },
  rowBareIcon: { width: 28, alignItems: 'center', justifyContent: 'center' },
}));
