/**
 * The look of the first screens (the welcome, pairing), the website's sign-in's own (labib/server look.ts): Labib's face
 * over the edge of one card, or this phone and the computer looking at each other; a code asked for in six boxes.
 */
import type { MarkEyes, MarkKind } from '@labib/brand';
import { useState, type ReactNode } from 'react';
import { Pressable, ScrollView, StyleSheet, TextInput, View } from 'react-native';
import { SvgXml } from 'react-native-svg';
import { BLOCK, markXml } from '../core/mark';
import { codeDigits } from '../core/pairing';
import { setLanguage } from '../platform/app';
import { useWords } from './hooks';
import { AppText, Button, IconButton, KeyboardFrame, Screen } from './kit';
import { makeStyles, radius, space, tap, useTheme } from './theme';

function Mark({ kind, eyes, width }: { kind: MarkKind; eyes: MarkEyes; width: number }) {
  const { scheme, rtl } = useTheme();
  const m = markXml(kind, eyes, scheme, rtl);
  return <View style={{ width, height: Math.round(width / m.ratio) }}><SvgXml xml={m.xml} width={width} height={Math.round(width / m.ratio)} /></View>;
}

/** what is on the card's edge: Labib, or the phone finding a computer */
export type FrontTop = { eyes: MarkEyes } | { find: 'computer' | 'cloud' };

export function Front({ top = { eyes: 'open' }, onBack, footer, children }: { top?: FrontTop; onBack?: () => void; /** stays at the bottom while the card scrolls (a plan's button) */ footer?: ReactNode; children: ReactNode }) {
  const { t, rtl, lang } = useWords();
  const s = useStyles();
  const other = lang === 'ar' ? 'en' : 'ar';
  return (
    <Screen edges={['top', 'bottom']}>
      <KeyboardFrame>
        <View style={s.bar}>
          {onBack
            ? <IconButton icon={rtl ? 'chevron-right' : 'chevron-left'} label={t('common.back')} tone="plain" onPress={onBack} />
            : <AppText weight="bold" size="heading" style={{ paddingHorizontal: space.sm }}>{t('welcome.logo')}</AppText>}
          <Pressable accessibilityRole="button" onPress={() => { void setLanguage(other); }} style={s.lang}>
            <AppText fontText={other === 'ar' ? 'العربية' : 'English'}>{other === 'ar' ? 'العربية' : 'English'}</AppText>
          </Pressable>
        </View>
        <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={s.page} keyboardShouldPersistTaps="handled">
          <View style={s.column}>
            {'find' in top ? (
              <View style={s.scene}>
                <Mark kind="phone" eyes="end" width={62} />
                <View style={s.wire}>{[0, 1, 2, 3, 4].map((i) => <View key={i} style={s.dot} />)}</View>
                <Mark kind={top.find} eyes="start" width={126} />
              </View>
            ) : <View style={s.face}><View style={{ marginBottom: -30 }}><Mark kind="labib" eyes={top.eyes} width={124} /></View></View>}
            <View style={s.card}>{children}</View>
          </View>
        </ScrollView>
        {footer ? <View style={s.footer}><View style={s.column}>{footer}</View></View> : null}
      </KeyboardFrame>
    </Screen>
  );
}

export function FrontHead({ title, line }: { title: string; line?: string }) {
  return (
    <View style={{ gap: space.xs }}>
      <AppText weight="bold" size="title" accessibilityRole="header">{title}</AppText>
      {line ? <AppText tone="fg2">{line}</AppText> : null}
    </View>
  );
}

/** the sign-in's main button: the app's own, on its hard shadow */
export function FrontButton(props: Omit<Parameters<typeof Button>[0], 'variant' | 'size'>) {
  const { scheme } = useTheme();
  return <Button {...props} style={[{ borderRadius: radius.control, boxShadow: `4px 4px 0px ${BLOCK[scheme]}` }, props.style]} />;
}

/** "or", between two ways to do the same */
export function Or({ label }: { label: string }) {
  const { c } = useTheme();
  const line = <View style={{ flex: 1, height: StyleSheet.hairlineWidth, backgroundColor: c.border }} />;
  return <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.md }}>{line}<AppText size="small" tone="muted">{label}</AppText>{line}</View>;
}

/**
 * Six boxes drawn under one ordinary input over them, so paste, the keyboard's own suggestion of a code and a screen
 * reader work as in any field. The digits run left to right in either language.
 */
export function CodeField({ label, value, bad, autoFocus, onChange }: { label: string; value: string; bad?: boolean; /** open the keyboard as soon as the boxes show */ autoFocus?: boolean; onChange: (digits: string) => void }) {
  const { c } = useTheme();
  const s = useStyles();
  const [on, setOn] = useState(false);
  const at = Math.min(value.length, 5);
  return (
    <View style={{ gap: space.sm }}>
      <AppText weight="semibold" size="small">{label}</AppText>
      <View style={s.slots}>
        {[0, 1, 2, 3, 4, 5].map((i) => (
          <View key={i} style={[s.slot, { borderColor: bad ? c.danger : on && i === at ? c.accentStrong : c.faint }, on && i === at && { borderWidth: 2 }]} importantForAccessibility="no-hide-descendants" accessibilityElementsHidden>
            <AppText weight="bold" size="title" fontText="0">{value[i] ?? ''}</AppText>
          </View>
        ))}
        <TextInput
          value={value} onChangeText={(v) => onChange(codeDigits(v))} onFocus={() => setOn(true)} onBlur={() => setOn(false)}
          keyboardType="number-pad" autoFocus={autoFocus} autoComplete="one-time-code" maxLength={12} caretHidden selectionColor="transparent" underlineColorAndroid="transparent"
          accessibilityLabel={label} style={s.typed}
        />
      </View>
    </View>
  );
}

const useStyles = makeStyles((t) => ({
  bar: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', minHeight: 56, paddingHorizontal: space.sm },
  lang: { minHeight: tap, justifyContent: 'center', paddingHorizontal: space.sm },
  page: { flexGrow: 1, paddingHorizontal: space.lg, paddingBottom: space.xl },
  column: { width: '100%', maxWidth: 440, alignSelf: 'center' },
  footer: { paddingHorizontal: space.lg, paddingTop: space.md, paddingBottom: space.sm, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: t.c.border, backgroundColor: t.c.bg },
  face: { height: 98, overflow: 'hidden', alignItems: 'center', justifyContent: 'flex-end', marginBottom: -1 },
  scene: { height: 118, flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'center', gap: space.md, marginBottom: -1 },
  wire: { flexDirection: 'row', gap: 7, marginBottom: 40 },
  dot: { width: 7, height: 7, borderRadius: 4, backgroundColor: t.c.faint },
  card: { gap: space.lg, paddingHorizontal: 20, paddingVertical: space.xl, borderWidth: 1, borderColor: t.c.border, borderRadius: 14, backgroundColor: t.c.raised },
  slots: { direction: 'ltr', flexDirection: 'row', gap: 7 },
  slot: { flex: 1, height: 58, borderWidth: 1, borderRadius: radius.control, alignItems: 'center', justifyContent: 'center', backgroundColor: t.c.bg },
  typed: { position: 'absolute', top: 0, bottom: 0, start: 0, end: 0, padding: 0, color: 'transparent', backgroundColor: 'transparent', fontSize: 24, textAlign: 'left', writingDirection: 'ltr' },
}));
