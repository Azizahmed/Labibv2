/**
 * The phone's one look for a row of choices, the desktop's `Segmented` (@labib/ui, wave 4): a shaded rounded bar, the
 * chosen entry a filled block inside it. `kind="tabs"` is a tab list (it switches what shows below it); `choice` (the
 * default) is a radio group (it sets a value). The row runs in the screen's direction (right to left in Arabic: `Screen`
 * sets it), and it scrolls sideways when its entries need more room than the screen has. Colours: core/segmented.ts.
 */
import { Pressable, ScrollView, View } from 'react-native';
import { SEGMENT_SIZE, segmentColors } from '../core/segmented';
import { haptics } from '../platform/haptics';
import { AppText } from './kit';
import { makeStyles, useTheme } from './theme';

export interface SegmentItem<T extends string> { id: T; label: string; disabled?: boolean }

export function Segmented<T extends string>({ items, value, onChange, label, kind = 'choice', size = 'md', fill }: {
  items: readonly SegmentItem<T>[];
  value: T;
  onChange: (id: T) => void;
  /** what a screen reader calls the row */
  label: string;
  kind?: 'tabs' | 'choice';
  size?: 'sm' | 'md';
  /** stretch across the width it is given, the entries sharing it (else it keeps to its words and scrolls when wider) */
  fill?: boolean;
}) {
  const { scheme, c } = useTheme();
  const s = useStyles();
  const z = SEGMENT_SIZE[size];
  const k = segmentColors(scheme, c);
  const tabs = kind === 'tabs';
  const row = (
    <View
      accessibilityRole={tabs ? 'tablist' : 'radiogroup'}
      accessibilityLabel={label}
      style={[s.bar, { backgroundColor: k.bar, borderRadius: z.bar, padding: z.inset }, fill ? s.fill : null]}
    >
      {items.map((it) => {
        const on = it.id === value;
        return (
          <Pressable
            key={it.id}
            accessibilityRole={tabs ? 'tab' : 'radio'}
            accessibilityState={tabs ? { selected: on, disabled: !!it.disabled } : { checked: on, disabled: !!it.disabled }}
            accessibilityLabel={it.label}
            disabled={it.disabled}
            onPress={on ? undefined : () => { haptics.tick(); onChange(it.id); }}
            style={({ pressed }) => [
              s.item,
              { height: z.height, paddingHorizontal: z.pad, borderRadius: z.block },
              fill ? s.itemFill : null,
              on ? [{ backgroundColor: k.block }, k.lift ? s.lift : null] : null,
              it.disabled ? s.off : pressed && !on ? s.pressed : null,
            ]}
          >
            <AppText size={size === 'sm' ? 'small' : 'body'} weight={on ? 'semibold' : 'medium'} numberOfLines={1} style={{ color: on ? k.on : k.off }}>{it.label}</AppText>
          </Pressable>
        );
      })}
    </View>
  );
  if (fill) return row;
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} style={s.scroll} contentContainerStyle={s.scrollIn}>{row}</ScrollView>
  );
}

const useStyles = makeStyles((t) => ({
  scroll: { flexGrow: 0 },
  scrollIn: { flexDirection: 'row' },
  bar: { flexDirection: 'row', alignItems: 'center', gap: 2, alignSelf: 'flex-start' },
  fill: { alignSelf: 'stretch' },
  item: { alignItems: 'center', justifyContent: 'center' },
  // sharing the width, an entry needs no room of its own beside its words: a small phone keeps them whole
  itemFill: { flex: 1, minWidth: 0, paddingHorizontal: 4 },
  lift: { shadowColor: t.c.shadow, shadowOpacity: 0.12, shadowRadius: 2, shadowOffset: { width: 0, height: 1 }, elevation: 1 },
  pressed: { opacity: 0.7 },
  off: { opacity: 0.45 },
}));
