/**
 * The declarative card (`ui`): an A2UI v1.0 layout drawn with the app's own parts, as the desktop's
 * (labib/packages/ui/src/genui/A2ui.tsx). The common components draw natively: Text, Row, Column, List (with its
 * template), Card, Divider, Image, Icon, Tabs, Modal (in place), Button, TextField, CheckBox, ChoicePicker,
 * DateTimeInput and Slider (as a stepper); the rest (Video, AudioPlayer) as a link. Reading values, paths and button
 * actions is @labib/genui's (`evalValue`, `buttonAction`, `templateOf`). Inputs are two-way: what the person types
 * shows at once and goes to the card on the computer a moment later (`input` events), and a button's event goes after
 * those writes, with its context resolved then.
 */
import { createContext, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Image, Pressable, View, type ViewStyle } from 'react-native';
import { asText, buttonAction, evalValue, getAt, resolvePath, setAt, templateOf, type A2uiComponent, type A2uiSurface } from '@labib/genui';
import { cardEvents } from '../../core/cards';
import { parseDateValue } from '../../core/forms';
import { localeTag } from '../../core/i18n';
import { haptics } from '../../platform/haptics';
import { Icon, type IconName } from '../Icon';
import { AppText, Button, Chip, Field, IconButton } from '../kit';
import { Markdown } from '../Markdown';
import { makeStyles, radius, space, useTheme } from '../theme';
import { DatePicker, TimePicker } from '../forms/pickers';
import { useCardEnv } from './context';

interface Surface {
  byId: Map<string, A2uiComponent>;
  model: unknown;
  /** writes a value now (shown at once) and to the card soon after */
  write(path: string, value: unknown, now?: boolean): void;
  /** sends every write still waiting (before a button's event) */
  flush(): Promise<void>;
  locale: string;
}
const SurfaceContext = createContext<Surface | null>(null);
const useSurface = () => useContext(SurfaceContext)!;

const JUSTIFY: Record<string, ViewStyle['justifyContent']> = { start: 'flex-start', center: 'center', end: 'flex-end', spaceBetween: 'space-between', spaceAround: 'space-around', spaceEvenly: 'space-evenly' };
const ALIGN: Record<string, ViewStyle['alignItems']> = { start: 'flex-start', center: 'center', end: 'flex-end', stretch: 'stretch' };
const ICONS: Record<string, IconName> = {
  add: 'plus', check: 'check', close: 'x', warning: 'alert', error: 'alert', star: 'star', info: 'info', help: 'help', phone: 'phone', call: 'phone',
  settings: 'settings', calendarToday: 'calendar', event: 'calendar', schedule: 'clock', lock: 'lock', send: 'send', image: 'image', link: 'link',
};
const WRITE_DELAY_MS = 500;

export function A2uiCard({ p }: { p: A2uiSurface }) {
  const env = useCardEnv();
  const locale = localeTag(env.lang);
  // what the person changed here and the computer's copy doesn't hold yet, by pointer
  const [local, setLocal] = useState<Record<string, unknown>>({});
  const pending = useRef(new Map<string, { value: unknown; timer: ReturnType<typeof setTimeout> | null }>());
  const sending = useRef<Promise<unknown>>(Promise.resolve());
  const model = useMemo(() => Object.entries(local).reduce<unknown>((m, [path, v]) => setAt(m, path, v), p.dataModel), [p.dataModel, local]);
  // the computer's copy caught up: drop what it now holds
  useEffect(() => {
    setLocal((cur) => {
      const keep = Object.fromEntries(Object.entries(cur).filter(([path, v]) => pending.current.has(path) || JSON.stringify(getAt(p.dataModel, path)) !== JSON.stringify(v)));
      return Object.keys(keep).length === Object.keys(cur).length ? cur : keep;
    });
  }, [p.dataModel]);
  useEffect(() => () => { for (const w of pending.current.values()) if (w.timer) clearTimeout(w.timer); }, []);

  const surface = useMemo<Surface>(() => {
    const send = (path: string) => {
      const w = pending.current.get(path);
      if (!w) return;
      if (w.timer) clearTimeout(w.timer);
      pending.current.delete(path);
      sending.current = sending.current.then(() => env.send(cardEvents.input(path, w.value)).catch(() => undefined));
    };
    return {
      byId: new Map(p.components.map((c) => [c.id, c])),
      model,
      locale,
      write(path, value, now) {
        setLocal((cur) => ({ ...cur, [path]: value }));
        const was = pending.current.get(path);
        if (was?.timer) clearTimeout(was.timer);
        pending.current.set(path, { value, timer: now ? null : setTimeout(() => send(path), WRITE_DELAY_MS) });
        if (now) send(path);
      },
      async flush() {
        for (const path of [...pending.current.keys()]) send(path);
        await sending.current;
      },
    };
  }, [p.components, model, locale, env]);

  return (
    <SurfaceContext.Provider value={surface}>
      <Node id="root" scope="" depth={0} />
    </SurfaceContext.Provider>
  );
}

function Node({ id, scope, depth, style }: { id: string; scope: string; depth: number; style?: ViewStyle }): ReactNode {
  const s = useSurface();
  const st = useStyles();
  const c = s.byId.get(id);
  // a child named but not (yet) in the list: a placeholder, as A2UI's progressive drawing has it
  if (!c) return <View style={[st.missing, style]} />;
  if (depth > 40) return null;
  const weight: ViewStyle | undefined = typeof c.weight === 'number' && c.weight > 0 ? { flex: c.weight, minWidth: 0 } : undefined;
  return <Component c={c} scope={scope} depth={depth} style={{ ...style, ...weight }} />;
}

function Children({ c, scope, depth }: { c: A2uiComponent; scope: string; depth: number }) {
  const s = useSurface();
  const tpl = templateOf(c);
  if (tpl) {
    const base = resolvePath(tpl.path, scope);
    const items = getAt(s.model, base);
    if (!Array.isArray(items)) return null;
    return <>{items.slice(0, 200).map((_, i) => <Node key={i} id={tpl.componentId} scope={`${base}/${i}`} depth={depth + 1} />)}</>;
  }
  const ids = Array.isArray(c.children) ? (c.children as unknown[]).filter((x): x is string => typeof x === 'string') : [];
  return <>{ids.map((k) => <Node key={k} id={k} scope={scope} depth={depth + 1} />)}</>;
}

/** where a bound value lives, to write the person's input back to */
function boundPath(v: unknown, scope: string): string | undefined {
  return v && typeof v === 'object' && typeof (v as Record<string, unknown>)['@path'] === 'string' ? resolvePath((v as Record<string, string>)['@path']!, scope) : undefined;
}

function Label({ text }: { text: string }) {
  return text ? <AppText size="note" weight="semibold" tone="muted" auto>{text}</AppText> : null;
}

function Component({ c, scope, depth, style }: { c: A2uiComponent; scope: string; depth: number; style?: ViewStyle }): ReactNode {
  const s = useSurface();
  const env = useCardEnv();
  const st = useStyles();
  const { c: color } = useTheme();
  const val = (k: string) => evalValue(c[k], s.model, scope, s.locale);
  const str = (k: string) => asText(val(k));
  const [tab, setTab] = useState(0);
  const [open, setOpen] = useState(false);
  switch (c.component) {
    case 'Text': {
      const text = str('text');
      const variant = str('variant');
      if (variant === 'caption') return <View style={style}><AppText size="note" tone="muted" auto>{text}</AppText></View>;
      if (/^h[1-3]$/.test(variant)) return <View style={style}><AppText weight="semibold" size="heading" auto>{text.replace(/^#+\s*/, '')}</AppText></View>;
      if (/^h[4-6]$/.test(variant)) return <View style={style}><AppText weight="semibold" auto>{text.replace(/^#+\s*/, '')}</AppText></View>;
      return <View style={style}><Markdown text={text} size="lead" /></View>;
    }
    case 'Image': {
      const url = str('url');
      if (!/^(data:image\/|https:)/.test(url)) return null;
      const variant = str('variant') || 'mediumFeature';
      const size: ViewStyle = variant === 'icon' ? { width: 24, height: 24, borderRadius: 6 } : variant === 'avatar' ? { width: 40, height: 40, borderRadius: 20 }
        : variant === 'smallFeature' ? { width: 96, height: 72, borderRadius: 10 } : { width: '100%', height: variant === 'mediumFeature' ? 180 : 240, borderRadius: 10 };
      return <View style={[size, { overflow: 'hidden' }, style]}><Image source={{ uri: url }} accessibilityLabel={str('description')} style={[st.img, { width: '100%', height: '100%' }]} resizeMode={str('fit') === 'contain' ? 'contain' : 'cover'} /></View>;
    }
    case 'Icon':
      return <View style={style}><Icon name={ICONS[str('name')] ?? 'info'} size={20} color={color.fg2} /></View>;
    case 'Video': case 'AudioPlayer': {
      const url = str('url');
      return /^https?:\/\//.test(url) ? (
        <Pressable accessibilityRole="link" onPress={() => env.openUrl(url)} style={style}>
          <AppText size="small" tone="link">{c.component === 'Video' ? '▶' : '♪'} {str('description') || url}</AppText>
        </Pressable>
      ) : null;
    }
    case 'Row': case 'Column': {
      const row = c.component === 'Row';
      return (
        <View style={[row ? st.row : st.col, { justifyContent: JUSTIFY[str('justify')] ?? 'flex-start', alignItems: ALIGN[str('align')] ?? (row ? 'flex-start' : 'stretch') }, style]}>
          <Children c={c} scope={scope} depth={depth} />
        </View>
      );
    }
    case 'List': {
      const horizontal = str('direction') === 'horizontal';
      return <View style={[horizontal ? st.row : st.list, { alignItems: ALIGN[str('align')] ?? 'stretch' }, style]}><Children c={c} scope={scope} depth={depth} /></View>;
    }
    case 'Card':
      return <View style={[st.card, style]}>{typeof c.child === 'string' ? <Node id={c.child} scope={scope} depth={depth + 1} /> : null}</View>;
    case 'Divider':
      return str('axis') === 'vertical' ? <View style={[{ width: 1, alignSelf: 'stretch', backgroundColor: color.borderSubtle }, style]} /> : <View style={[{ height: 1, alignSelf: 'stretch', backgroundColor: color.borderSubtle, marginVertical: 2 }, style]} />;
    case 'Tabs': {
      const tabs = Array.isArray(c.tabs) ? (c.tabs as Record<string, unknown>[]) : [];
      const cur = tabs[Math.min(tab, tabs.length - 1)];
      return (
        <View style={style}>
          <View style={st.tabs} accessibilityRole="tablist">
            {tabs.map((tb, i) => (
              <Pressable key={i} accessibilityRole="tab" accessibilityState={{ selected: i === tab }} onPress={() => setTab(i)} style={[st.tab, i === tab && { borderBottomColor: color.accent }]}>
                <AppText size="small" weight={i === tab ? 'semibold' : 'regular'} tone={i === tab ? 'fg' : 'muted'}>{asText(evalValue(tb.title, s.model, scope, s.locale))}</AppText>
              </Pressable>
            ))}
          </View>
          {cur && typeof cur.child === 'string' ? <Node id={cur.child} scope={scope} depth={depth + 1} /> : null}
        </View>
      );
    }
    case 'Modal':
      // shown in place under what opens it: a chat card has no room of its own for a dialog
      return (
        <View style={style}>
          <Pressable accessibilityRole="button" accessibilityState={{ expanded: open }} onPress={() => setOpen((x) => !x)}>
            {typeof c.trigger === 'string' ? <Node id={c.trigger} scope={scope} depth={depth + 1} /> : null}
          </Pressable>
          {open && typeof c.content === 'string' ? <View style={st.modal}><Node id={c.content} scope={scope} depth={depth + 1} /></View> : null}
        </View>
      );
    case 'Button': {
      const variant = str('variant');
      const child = typeof c.child === 'string' ? s.byId.get(c.child) : undefined;
      const label = child?.component === 'Text' ? asText(evalValue(child.text, s.model, scope, s.locale)).replace(/[#*_`]/g, '').trim() : '';
      const press = async () => {
        const a = buttonAction(c.action, s.model, scope, s.locale);
        if (a.kind === 'openUrl') { env.openUrl(a.url); return; }
        if (a.kind !== 'event') return;
        await s.flush();
        await env.send(cardEvents.uiAction({ name: a.name, context: a.context, source: c.id, ...(label ? { label } : {}), ...(a.userMessage ? { userMessage: a.userMessage } : {}) })).catch(() => undefined);
      };
      return (
        <Button
          label={label || '…'}
          variant={variant === 'primary' ? 'primary' : variant === 'borderless' ? 'ghost' : 'secondary'}
          size={variant === 'primary' ? 'md' : 'sm'}
          disabled={env.busy}
          onPress={() => { void press(); }}
          style={[variant === 'primary' ? { alignSelf: 'stretch' } : { alignSelf: 'flex-start' }, style]}
        />
      );
    }
    case 'TextField': {
      const path = boundPath(c.value, scope);
      const variant = str('variant') || 'shortText';
      const value = str('value');
      const set = (v: string) => { if (path) s.write(path, variant === 'number' && v.trim() !== '' && Number.isFinite(Number(v)) ? Number(v) : v); };
      return (
        <View style={[st.field, style]}>
          <Label text={str('label')} />
          <Field
            value={value} placeholder={str('placeholder')} editable={!!path} onChangeText={set} onBlur={() => { void s.flush(); }}
            multiline={variant === 'longText'} secureTextEntry={variant === 'obscured'} keyboardType={variant === 'number' ? 'decimal-pad' : 'default'}
            accessibilityLabel={str('label') || str('placeholder')}
          />
        </View>
      );
    }
    case 'CheckBox': {
      const path = boundPath(c.value, scope);
      const on = !!val('value');
      return (
        <Pressable
          accessibilityRole="checkbox" accessibilityState={{ checked: on, disabled: !path }} disabled={!path}
          onPress={() => { haptics.tick(); if (path) s.write(path, !on, true); }}
          style={[st.check, style]}
        >
          <View style={[st.box, on && { backgroundColor: color.accent, borderColor: color.accent }]}>{on ? <Icon name="check" size={14} color={color.onAccent} strokeWidth={3} /> : null}</View>
          <AppText auto style={{ flex: 1 }}>{str('label')}</AppText>
        </Pressable>
      );
    }
    case 'ChoicePicker': {
      const path = boundPath(c.value, scope);
      const multi = str('variant') === 'multipleSelection';
      const raw = val('value');
      const picked = Array.isArray(raw) ? raw.map(asText) : raw === undefined || raw === null || raw === '' ? [] : [asText(raw)];
      const opts = (Array.isArray(c.options) ? (c.options as Record<string, unknown>[]) : []).map((o) => ({ label: asText(evalValue(o.label, s.model, scope, s.locale)), value: asText(evalValue(o.value, s.model, scope, s.locale)) }));
      const pick = (v: string) => {
        if (!path) return;
        s.write(path, multi ? (picked.includes(v) ? picked.filter((x) => x !== v) : [...picked, v]) : [v], true);
      };
      return (
        <View style={[st.field, style]} accessibilityLabel={str('label') || undefined}>
          <Label text={str('label')} />
          <View style={st.chips}>
            {opts.map((o) => <Chip key={o.value} label={o.label} on={picked.includes(o.value)} check={multi} disabled={!path} onPress={() => pick(o.value)} />)}
          </View>
        </View>
      );
    }
    case 'Slider': {
      const path = boundPath(c.value, scope);
      const min = Number(val('min') ?? 0) || 0;
      const max = Number(val('max') ?? 100) || 100;
      const steps = Number(val('steps'));
      const by = steps >= 1 ? (max - min) / steps : Math.max(1, Math.round((max - min) / 20));
      const v = Number(val('value') ?? min);
      const now = Number.isFinite(v) ? v : min;
      const move = (d: number) => { haptics.tick(); if (path) s.write(path, Math.min(max, Math.max(min, Math.round((now + d) * 100) / 100))); };
      return (
        <View style={[st.field, style]}>
          <Label text={str('label')} />
          <View style={[st.row, { alignItems: 'center', direction: 'ltr' }]}>
            <IconButton icon="minus" label="−" size={36} onPress={() => move(-by)} disabled={!path || now <= min} />
            <View style={st.track}><View style={[st.trackFill, { width: `${((now - min) / (max - min || 1)) * 100}%` }]} /></View>
            <IconButton icon="plus" label="+" size={36} onPress={() => move(by)} disabled={!path || now >= max} />
            <AppText weight="semibold" style={{ minWidth: 36, textAlign: 'center' }}>{String(now)}</AppText>
          </View>
        </View>
      );
    }
    case 'DateTimeInput': {
      const path = boundPath(c.value, scope);
      const date = val('enableDate') !== false && (val('enableDate') === true || val('enableTime') !== true);
      const time = val('enableTime') === true;
      const raw = str('value');
      const [d, tm] = raw.includes('T') ? raw.split('T') : parseDateValue(raw) ? [raw, ''] : ['', raw];
      const write = (nd: string, nt: string) => { if (path) s.write(path, date && time ? (nd && nt ? `${nd}T${nt}` : nd || '') : date ? nd : nt, true); };
      return (
        <View style={[st.field, style]}>
          <Label text={str('label')} />
          {date ? <DatePicker value={d ?? ''} label={str('label') || 'Date'} disabled={!path} onChange={(v) => write(v, (tm ?? '').slice(0, 5) || (time ? '09:00' : ''))} /> : null}
          {time ? <TimePicker value={(tm ?? '').slice(0, 5)} label={str('label') || 'Time'} disabled={!path} onChange={(v) => write(d ?? '', v)} /> : null}
        </View>
      );
    }
    default:
      return null;
  }
}

const useStyles = makeStyles((t) => ({
  col: { flexDirection: 'column', gap: space.sm, minWidth: 0 },
  row: { flexDirection: 'row', gap: space.sm, minWidth: 0, flexWrap: 'wrap' },
  list: { flexDirection: 'column', gap: 6, minWidth: 0 },
  card: { padding: space.md, borderRadius: radius.controlLg, backgroundColor: t.c.surface2, minWidth: 0 },
  img: { backgroundColor: t.c.surface3, maxWidth: '100%' },
  missing: { height: 14, borderRadius: 6, backgroundColor: t.c.surface2 },
  tabs: { flexDirection: 'row', gap: 4, borderBottomWidth: 1, borderBottomColor: t.c.borderSubtle, marginBottom: space.sm },
  tab: { paddingHorizontal: 10, paddingVertical: 8, borderBottomWidth: 2, borderBottomColor: 'transparent', marginBottom: -1 },
  modal: { marginTop: 6, padding: space.md, borderRadius: radius.controlLg, backgroundColor: t.c.surface2 },
  field: { gap: 6, minWidth: 0, flexGrow: 1 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  check: { flexDirection: 'row', alignItems: 'center', gap: space.sm, minHeight: 40 },
  box: { width: 22, height: 22, borderRadius: 7, borderWidth: 1.5, borderColor: t.c.border, alignItems: 'center', justifyContent: 'center' },
  track: { flex: 1, height: 6, borderRadius: 3, backgroundColor: t.c.surface3, overflow: 'hidden' },
  trackFill: { height: 6, borderRadius: 3, backgroundColor: t.c.accent },
}));
