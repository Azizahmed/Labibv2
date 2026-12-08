/** Pieces the team screens share: how long ago, a bot's permission choice as a pill and as four cards, and its warning. */
import { Pressable, View } from 'react-native';
import { shortDate } from '../core/i18n';
import { agoParts, LEVELS, ownLevelWarning, type Engine, type Level } from '../core/team';
import { haptics } from '../platform/haptics';
import type { Words } from './hooks';
import { useApp, useWords } from './hooks';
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
  return <Pill tone={level === 'bypassPermissions' ? 'accent' : 'muted'} label={t(`level.${level}`)} />;
}

/**
 * The four permission choices as cards, as on the computer: a radio mark, the name in bold and one line on what it
 * does, the chosen one highlighted.
 */
export function LevelChoice({ value, onChange, disabled, busy }: { value: Level; onChange: (l: Level) => void; disabled?: boolean; busy?: Level | null }) {
  const { t } = useWords();
  const { c } = useTheme();
  const s = useStyles();
  return (
    <View style={s.group} accessibilityRole="radiogroup">
      {LEVELS.map((l) => {
        const on = l === value;
        return (
          <Pressable
            key={l}
            accessibilityRole="radio"
            accessibilityState={{ checked: on, disabled: !!disabled, busy: busy === l }}
            accessibilityLabel={`${t(`level.${l}`)}. ${t(`level.${l}.body`)}`}
            onPress={disabled || on ? undefined : () => { haptics.tick(); onChange(l); }}
            style={({ pressed }) => [
              s.option,
              on ? { backgroundColor: c.accentSoft, borderColor: c.accent } : pressed ? { backgroundColor: c.surface2 } : null,
              disabled && !on && { opacity: 0.5 },
            ]}
          >
            <View style={[s.mark, { borderColor: on ? c.accent : c.muted }]}>
              {on ? <View style={[s.dot, { backgroundColor: c.accent }]} /> : null}
            </View>
            <View style={{ flex: 1, gap: 2 }}>
              <AppText weight="semibold" tone={on ? 'accentStrong' : 'fg'}>{t(`level.${l}`)}</AppText>
              <AppText size="small" tone="muted">{t(`level.${l}.body`)}</AppText>
            </View>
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
  group: { gap: space.sm },
  option: {
    flexDirection: 'row', alignItems: 'flex-start', gap: space.md, paddingHorizontal: space.lg, paddingVertical: space.md,
    backgroundColor: t.c.raised, borderRadius: radius.card, borderWidth: 1, borderColor: t.c.hairline,
  },
  // the radio mark: a ring, filled with a dot when chosen
  mark: { width: 20, height: 20, marginTop: 1, borderRadius: 10, borderWidth: 1.5, alignItems: 'center', justifyContent: 'center' },
  dot: { width: 10, height: 10, borderRadius: 5 },
  // calm, not an error: the warning's tint on the start side (Start, so it follows Arabic's right-to-left)
  warn: { gap: 2, paddingVertical: space.sm, paddingHorizontal: space.md, borderRadius: radius.control, borderStartWidth: 3, borderStartColor: t.c.warning, backgroundColor: t.c.warningSoft },
}));
