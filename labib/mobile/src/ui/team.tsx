/** Pieces the team screens share: how long ago, a bot's approval level as a pill and as a choice, and its warning. */
import { Pressable, View } from 'react-native';
import { shortDate } from '../core/i18n';
import { agoParts, LEVELS, ownLevelWarning, type Engine, type Level } from '../core/team';
import { haptics } from '../platform/haptics';
import type { Words } from './hooks';
import { useApp, useWords } from './hooks';
import { Icon } from './Icon';
import { AppText, Pill } from './kit';
import { makeStyles, radius, space, useTheme } from './theme';

/** How long ago, short, in the app's words. */
export function agoText(ts: number, w: Pick<Words, 't' | 'lang'>): string {
  const a = agoParts(ts);
  if (a.unit === 'date') return shortDate(ts, w.lang);
  if (a.unit === 'now') return w.t('ago.now');
  return w.t(a.unit === 'min' ? 'ago.min' : a.unit === 'h' ? 'ago.h' : 'ago.d', { n: a.n });
}

export function LevelPill({ level }: { level: Level }) {
  const { t } = useWords();
  return <Pill tone={level === 'own' ? 'accent' : 'muted'} label={t(level === 'own' ? 'level.own.short' : 'level.asks.short')} />;
}

/** The two levels as a choice, each with what it means; the one on is ticked. */
export function LevelChoice({ value, onChange, disabled, busy }: { value: Level; onChange: (l: Level) => void; disabled?: boolean; busy?: Level | null }) {
  const { t } = useWords();
  const { c } = useTheme();
  const s = useStyles();
  return (
    <View style={s.group} accessibilityRole="radiogroup">
      {LEVELS.map((l, i) => {
        const on = l === value;
        return (
          <Pressable
            key={l}
            accessibilityRole="radio"
            accessibilityState={{ checked: on, disabled: !!disabled, busy: busy === l }}
            accessibilityLabel={`${t(l === 'own' ? 'level.own' : 'level.asks')}. ${t(l === 'own' ? 'level.own.body' : 'level.asks.body')}`}
            onPress={disabled || on ? undefined : () => { haptics.tick(); onChange(l); }}
            style={({ pressed }) => [s.option, i > 0 && s.line, on && { backgroundColor: c.accentSoft }, pressed && !on && { backgroundColor: c.surface2 }, disabled && !on && { opacity: 0.5 }]}
          >
            <View style={[s.icon, { backgroundColor: on ? c.accent : c.surface2 }]}>
              <Icon name={l === 'own' ? 'sparkle' : 'shield'} size={17} color={on ? c.onAccent : c.fg2} />
            </View>
            <View style={{ flex: 1, gap: 2 }}>
              <AppText weight="semibold" tone={on ? 'accentStrong' : 'fg'}>{t(l === 'own' ? 'level.own' : 'level.asks')}</AppText>
              <AppText size="small" tone="muted">{t(l === 'own' ? 'level.own.body' : 'level.asks.body')}</AppText>
            </View>
            {on ? <Icon name="check" size={18} color={c.accentStrong} strokeWidth={2.4} /> : null}
          </Pressable>
        );
      })}
    </View>
  );
}

// a first-strong isolate: an engine's Latin name keeps its own order inside the Arabic sentence
const isolate = (s: string): string => `\u2068${s}\u2069`;

/**
 * Under the level choice: "Runs on its own" with an engine whose terminal commands skip the countdown (Codex, Cursor,
 * Grok, Copilot, an agent the person added; @labib/outward engines.ts) says what can happen and what keeps the
 * countdown (softer on a computer that holds its agents' network sends). It blocks nothing: the level is the person's.
 */
export function LevelWarning({ level, providerId, providers }: { level: Level; providerId: string | undefined; providers?: readonly Engine[] }) {
  const { t } = useWords();
  const s = useStyles();
  // a computer that holds its agents' network sends: what is held, and what still runs at once
  const held = useApp((m) => m.data.netHold);
  const warn = ownLevelWarning(level, providerId, providers);
  if (!warn) return null;
  const engine = isolate(warn.engine ?? t('level.own.warn.engine'));
  return (
    <View style={s.warn} accessibilityRole="text">
      <AppText size="small" weight="semibold">{t(held ? 'level.own.held.title' : 'level.own.warn.title', { engine })}</AppText>
      <AppText size="small" tone="muted">{t(held ? 'level.own.held' : 'level.own.warn', { engine })}</AppText>
    </View>
  );
}

const useStyles = makeStyles((t) => ({
  group: { backgroundColor: t.c.raised, borderRadius: radius.card, overflow: 'hidden', borderWidth: 0.5, borderColor: t.c.hairline },
  option: { flexDirection: 'row', alignItems: 'center', gap: space.md, paddingHorizontal: space.lg, paddingVertical: space.md },
  line: { borderTopWidth: 0.5, borderTopColor: t.c.border },
  icon: { width: 32, height: 32, borderRadius: radius.control, alignItems: 'center', justifyContent: 'center' },
  // calm, not an error: the warning's tint on the start side (Start, so it follows Arabic's right-to-left)
  warn: { gap: 2, paddingVertical: space.sm, paddingHorizontal: space.md, borderRadius: radius.control, borderStartWidth: 3, borderStartColor: t.c.warning, backgroundColor: t.c.warningSoft },
}));
