/**
 * The phone's own pickers for a form's date, time and rating, drawn in the app (no native picker module): a date opens
 * a month calendar under its field, a time two steppers, a rating a row of stars. Values are the form's own strings
 * (`2026-11-29`, `14:05`, `4`), core/forms.ts reads and writes them.
 */
import { useMemo, useState } from 'react';
import { Pressable, View } from 'react-native';
import { dateValue, monthGrid, parseDateValue, parseTimeValue, shiftMonth, stepTime } from '../../core/forms';
import { haptics } from '../../platform/haptics';
import { useWords } from '../hooks';
import { Icon } from '../Icon';
import { AppText, IconButton } from '../kit';
import { makeStyles, radius, space, tap, useTheme } from '../theme';

const locale = (lang: 'ar' | 'en') => (lang === 'ar' ? 'ar-SA-u-nu-latn-ca-gregory' : 'en');

/** The field a picker opens from: what is picked (or what to do), an icon, and the opened state. */
function PickField({ text, placeholder, icon, open, onPress, invalid, disabled, label }: { text: string; placeholder: string; icon: 'calendar' | 'clock'; open: boolean; onPress: () => void; invalid?: boolean; disabled?: boolean; label: string }) {
  const s = useStyles();
  const { c } = useTheme();
  return (
    <Pressable
      accessibilityRole="button" accessibilityLabel={`${label}: ${text || placeholder}`} accessibilityState={{ expanded: open, disabled: !!disabled }}
      onPress={disabled ? undefined : onPress}
      style={({ pressed }) => [s.field, invalid && { borderColor: c.danger }, open && { borderColor: c.accent }, pressed && { opacity: 0.8 }, disabled && { opacity: 0.5 }]}
    >
      <Icon name={icon} size={18} color={c.muted} />
      <AppText style={{ flex: 1 }} tone={text ? 'fg' : 'faint'}>{text || placeholder}</AppText>
      <Icon name={open ? 'chevron-up' : 'chevron-down'} size={16} color={c.muted} />
    </Pressable>
  );
}

export function DatePicker({ value, onChange, label, invalid, disabled }: { value: string; onChange: (v: string) => void; label: string; invalid?: boolean; disabled?: boolean }) {
  const { t, lang } = useWords();
  const { c } = useTheme();
  const s = useStyles();
  const picked = parseDateValue(value);
  const today = new Date();
  const [open, setOpen] = useState(false);
  const [month, setMonth] = useState(() => ({ y: picked?.y ?? today.getFullYear(), m: picked?.m ?? today.getMonth() + 1 }));
  const fmt = useMemo(() => ({
    title: new Intl.DateTimeFormat(locale(lang), { month: 'long', year: 'numeric', timeZone: 'UTC' }),
    day: new Intl.DateTimeFormat(locale(lang), { dateStyle: 'medium', timeZone: 'UTC' }),
    weekday: new Intl.DateTimeFormat(locale(lang), { weekday: 'narrow', timeZone: 'UTC' }),
  }), [lang]);
  // weeks start on Sunday (Saudi calendars and the desktop's picker)
  const weekdays = useMemo(() => Array.from({ length: 7 }, (_, i) => fmt.weekday.format(new Date(Date.UTC(2023, 0, 1 + i)))), [fmt]);
  const weeks = monthGrid(month.y, month.m, 0);
  const shown = picked ? fmt.day.format(new Date(Date.UTC(picked.y, picked.m - 1, picked.d))) : '';
  const isToday = (d: number) => today.getFullYear() === month.y && today.getMonth() + 1 === month.m && today.getDate() === d;
  return (
    <View style={{ gap: space.sm }}>
      <PickField text={shown} placeholder={t('form.date.pick')} icon="calendar" open={open} onPress={() => setOpen((x) => !x)} invalid={invalid} disabled={disabled} label={label} />
      {open ? (
        <View style={s.panel}>
          <View style={{ flexDirection: 'row', alignItems: 'center' }}>
            <IconButton icon={lang === 'ar' ? 'chevron-right' : 'chevron-left'} label="‹" tone="plain" size={36} onPress={() => setMonth(shiftMonth(month.y, month.m, -1))} />
            <AppText weight="semibold" style={{ flex: 1, textAlign: 'center' }}>{fmt.title.format(new Date(Date.UTC(month.y, month.m - 1, 1)))}</AppText>
            <IconButton icon={lang === 'ar' ? 'chevron-left' : 'chevron-right'} label="›" tone="plain" size={36} onPress={() => setMonth(shiftMonth(month.y, month.m, 1))} />
          </View>
          <View style={s.week}>{weekdays.map((w, i) => <AppText key={i} size="note" tone="muted" style={s.weekday}>{w}</AppText>)}</View>
          {weeks.map((wk, i) => (
            <View key={i} style={s.week}>
              {wk.map((d, k) => {
                const on = !!d && picked?.y === month.y && picked.m === month.m && picked.d === d;
                return d ? (
                  <Pressable
                    key={k} accessibilityRole="button" accessibilityState={{ selected: on }}
                    onPress={() => { haptics.tick(); onChange(dateValue({ y: month.y, m: month.m, d })); setOpen(false); }}
                    style={({ pressed }) => [s.day, on && { backgroundColor: c.accent }, !on && isToday(d) && { borderWidth: 1, borderColor: c.accent }, pressed && !on && { backgroundColor: c.surface2 }]}
                  >
                    <AppText size="small" weight={on ? 'semibold' : 'regular'} style={on ? { color: c.onAccent } : undefined}>{d}</AppText>
                  </Pressable>
                ) : <View key={k} style={s.day} />;
              })}
            </View>
          ))}
        </View>
      ) : null}
    </View>
  );
}

export function TimePicker({ value, onChange, label, invalid, disabled }: { value: string; onChange: (v: string) => void; label: string; invalid?: boolean; disabled?: boolean }) {
  const { t } = useWords();
  const s = useStyles();
  const [open, setOpen] = useState(false);
  const tm = parseTimeValue(value);
  const step = (by: number) => { haptics.tick(); onChange(stepTime(value, by)); };
  const Stepper = ({ part, by }: { part: string; by: number }) => (
    <View style={s.stepper}>
      <IconButton icon="plus" label="+" size={40} onPress={() => step(by)} />
      <AppText weight="semibold" style={{ fontSize: 26, lineHeight: 34, minWidth: 44, textAlign: 'center' }}>{part}</AppText>
      <IconButton icon="minus" label="−" size={40} onPress={() => step(-by)} />
    </View>
  );
  return (
    <View style={{ gap: space.sm }}>
      <PickField text={tm ? value : ''} placeholder={t('form.time.pick')} icon="clock" open={open} onPress={() => { if (!tm) onChange(stepTime(undefined, 0)); setOpen((x) => !x); }} invalid={invalid} disabled={disabled} label={label} />
      {open ? (
        // hours and minutes read left to right in either language
        <View style={[s.panel, { flexDirection: 'row', justifyContent: 'center', alignItems: 'center', gap: space.lg, direction: 'ltr' }]}>
          <Stepper part={String(tm?.h ?? 9).padStart(2, '0')} by={60} />
          <AppText weight="bold" style={{ fontSize: 26, lineHeight: 34 }}>:</AppText>
          <Stepper part={String(tm?.min ?? 0).padStart(2, '0')} by={5} />
        </View>
      ) : null}
    </View>
  );
}

export function RatingPicker({ value, max, onChange, label, disabled }: { value: string; max: number; onChange: (v: string) => void; label: string; disabled?: boolean }) {
  const { c } = useTheme();
  const { t } = useWords();
  const n = Number(value) || 0;
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 2 }} accessibilityRole="radiogroup" accessibilityLabel={label}>
      {Array.from({ length: max }, (_, i) => i + 1).map((i) => (
        <Pressable
          key={i} accessibilityRole="radio" accessibilityState={{ checked: n === i, disabled: !!disabled }} accessibilityLabel={t('form.rating', { n: i, max })}
          disabled={disabled} onPress={() => { haptics.tick(); onChange(n === i ? '' : String(i)); }}
          style={{ width: 40, height: tap, alignItems: 'center', justifyContent: 'center' }}
        >
          <Icon name="star" size={26} color={i <= n ? c.accent : c.faint} strokeWidth={1.6} filled={i <= n} />
        </Pressable>
      ))}
      {n ? <AppText size="note" tone="muted" style={{ marginStart: space.xs }}>{t('form.rating', { n, max })}</AppText> : null}
    </View>
  );
}

const useStyles = makeStyles((t) => ({
  field: { flexDirection: 'row', alignItems: 'center', gap: space.sm, minHeight: tap, paddingHorizontal: space.md, borderRadius: radius.controlLg, backgroundColor: t.c.surface2, borderWidth: 1, borderColor: 'transparent' },
  panel: { padding: space.sm, borderRadius: radius.controlLg, backgroundColor: t.c.surface2, gap: 2 },
  week: { flexDirection: 'row' },
  weekday: { flex: 1, textAlign: 'center', paddingVertical: 4 },
  day: { flex: 1, height: 40, alignItems: 'center', justifyContent: 'center', borderRadius: 20, margin: 1 },
  stepper: { alignItems: 'center', gap: space.xs },
}));
