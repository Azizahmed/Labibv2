/** The small pieces the start screens share (app/start.tsx): a refusal, an account's line, the steps of setting up. */
import { ActivityIndicator, Linking, Pressable, View } from 'react-native';
import { supportMail } from '../../core/about';
import { SETUP_STEPS } from '../../core/cloudStart';
import type { MessageKey } from '../../core/i18n';
import { BLOCK } from '../../core/mark';
import { haptics } from '../../platform/haptics';
import { useWords } from '../hooks';
import { Icon, type IconName } from '../Icon';
import { AppText, Button } from '../kit';
import { makeStyles, radius, space, useTheme } from '../theme';

/** a left-to-right piece (an email) inside a sentence of either language */
export const ltr = (s: string): string => `\u2066${s}\u2069`;

export function Problem({ k }: { k: MessageKey | null }) {
  const { t } = useWords();
  const { c } = useTheme();
  const s = useStyles();
  if (!k) return null;
  return (
    <View style={s.problem} accessibilityRole="alert" accessibilityLiveRegion="assertive">
      <Icon name="alert" size={18} color={c.danger} />
      <AppText style={{ flex: 1, color: c.danger }}>{t(k)}</AppText>
    </View>
  );
}

/** something to know before going on, not a failure */
export function Note({ children }: { children: string }) {
  const s = useStyles();
  return <View style={s.note}><AppText>{children}</AppText></View>;
}

/** one of the ways on: a big row to press (`main`: the one most people want) */
export function Way({ icon, title, hint, main, onPress }: { icon: IconName; title: string; hint?: string; main?: boolean; onPress: () => void }) {
  const { c, rtl, scheme } = useTheme();
  const s = useStyles();
  const ink = main ? c.onAccent : c.fg;
  return (
    <Pressable
      accessibilityRole="button" accessibilityLabel={title} accessibilityHint={hint}
      onPress={() => { haptics.press(); onPress(); }}
      style={({ pressed }) => [s.way, main ? { backgroundColor: c.accent, borderColor: c.accent, boxShadow: `4px 4px 0px ${BLOCK[scheme]}` } : null, pressed && { opacity: 0.8 }]}
    >
      <Icon name={icon} size={24} color={main ? c.onAccent : c.accentStrong} />
      <View style={{ flex: 1, gap: 2 }}>
        <AppText weight="bold" size="lead" style={{ color: ink }}>{title}</AppText>
        {hint ? <AppText size="small" style={{ color: main ? c.onAccent : c.fg2 }}>{hint}</AppText> : null}
      </View>
      <Icon name={rtl ? 'chevron-left' : 'chevron-right'} size={20} color={main ? c.onAccent : c.faint} />
    </Pressable>
  );
}

export const Support = () => {
  const { t } = useWords();
  return <Button variant="secondary" label={t('start.support')} onPress={() => { void Linking.openURL(supportMail).catch(() => undefined); }} />;
};

/** From the payment to the phone: what is done, what goes on now, what comes. */
export function Steps({ done }: { done: number }) {
  const { t } = useWords();
  const { c } = useTheme();
  const s = useStyles();
  return (
    <View style={s.steps} accessibilityLiveRegion="polite">
      {SETUP_STEPS.map((k, i) => (
        <View key={k} style={s.step} accessible accessibilityState={{ checked: i < done, busy: i === done }} accessibilityLabel={t(`start.step.${k}`)}>
          <View style={[s.mark, { backgroundColor: i < done ? c.accent : c.surface3 }]}>
            {i < done ? <Icon name="check" size={14} color={c.onAccent} strokeWidth={2.6} /> : i === done ? <ActivityIndicator size="small" color={c.accentStrong} /> : null}
          </View>
          <AppText weight={i === done ? 'semibold' : 'regular'} tone={i > done ? 'muted' : 'fg'}>{t(`start.step.${k}`)}</AppText>
        </View>
      ))}
    </View>
  );
}

const useStyles = makeStyles((t) => ({
  problem: { flexDirection: 'row', alignItems: 'flex-start', gap: space.sm, padding: space.md, borderRadius: radius.control, backgroundColor: t.c.dangerSoft },
  way: { flexDirection: 'row', alignItems: 'center', gap: space.md, minHeight: 72, paddingHorizontal: space.lg, paddingVertical: space.md, borderRadius: radius.control, borderWidth: 1, borderColor: t.c.border, backgroundColor: t.c.surface2 },
  note: { padding: space.md, borderRadius: radius.control, backgroundColor: t.c.surface2 },
  steps: { gap: space.md, padding: space.lg, borderRadius: radius.control, backgroundColor: t.c.surface2 },
  step: { flexDirection: 'row', alignItems: 'center', gap: space.md, minHeight: 28 },
  mark: { width: 26, height: 26, borderRadius: 13, alignItems: 'center', justifyContent: 'center' },
}));
