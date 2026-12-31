/**
 * The fixed kinds of card, each drawn from its checked props (@labib/genui's schema.ts), as the desktop draws them
 * (labib/packages/ui/src/genui/kinds.tsx and genui.css) at a phone's width: tasks, a table, stats, option cards, a
 * timeline, an invoice and a match's score box. Logical layout throughout, so a card reads right to left in Arabic; each piece of the
 * bot's words sits in its own direction.
 */
import { useState } from 'react';
import { Image, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import type { Action, AppProps, CardsProps, InvoiceProps, MatchProps, ScreensProps, StatsProps, TableProps, TasksProps, TimelineProps, UiEvent } from '@labib/genui';
import { cardEvents, dirOf, formatValue, invoiceView, isNumericFormat, isPicked, matchInitial, matchLogo, numberFormat, statTrend, taskProgress } from '../../core/cards';
import { haptics } from '../../platform/haptics';
import { useWords } from '../hooks';
import { Icon } from '../Icon';
import { AppText, Button, Field, Pill, type PillTone } from '../kit';
import { makeStyles, radius, space, useTheme } from '../theme';
import { useCardEnv } from './context';

/**
 * The bot's words in a card read in their own direction: an Arabic line in an English card sits on the right, and an
 * English one in an Arabic card on the left (the desktop's `dir` on each piece). The text box sits at its own side of
 * the card; inside it, Android lays a paragraph out by its first letter.
 */
function useAlign(): (text: string | undefined) => { alignSelf: 'flex-end' } | undefined {
  const env = useCardEnv();
  return (text) => { const d = dirOf(text); return d && d !== env.dir ? { alignSelf: 'flex-end' } : undefined; };
}

/** A row of buttons; the one pressed last shows as picked. */
export function ActionButtons({ actions, item, small }: { actions: readonly Action[] | undefined; item?: string; small?: boolean }) {
  const env = useCardEnv();
  const { t } = useWords();
  const { c } = useTheme();
  if (!actions?.length) return null;
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm, marginTop: small ? space.xs : space.md }}>
      {actions.map((a) => {
        const picked = isPicked(env.part, a.id, item);
        return (
          <Button
            key={a.id}
            size="sm"
            variant={a.style === 'primary' ? 'primary' : a.style === 'danger' ? 'danger' : 'secondary'}
            label={`${picked ? '✓ ' : ''}${a.label}`}
            accessibilityLabel={picked ? `${a.label}, ${t('card.chosen')}` : a.label}
            disabled={env.busy}
            style={picked ? { borderWidth: 1.5, borderColor: c.accent } : undefined}
            onPress={() => { void env.send(cardEvents.action(a.id, item)).catch(() => undefined); }}
          />
        );
      })}
    </View>
  );
}

/* ---------- tasks ---------- */

export function TasksCard({ p }: { p: TasksProps }) {
  const align = useAlign();
  const env = useCardEnv();
  const { t } = useWords();
  const { c } = useTheme();
  const s = useStyles();
  const [draft, setDraft] = useState('');
  const progress = taskProgress(p.items);
  const add = () => {
    const text = draft.trim();
    if (!text) return;
    haptics.tick();
    void env.send(cardEvents.add(text)).then(() => setDraft('')).catch(() => undefined);
  };
  return (
    <View>
      {p.items.length > 1 ? (
        <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={{ gap: 6, marginBottom: space.xs }}>
          <View style={s.progress}><View style={[s.progressFill, { width: `${progress.ratio * 100}%` }]} /></View>
          <AppText size="note" tone="muted">{t('card.done', { n: progress.done, total: progress.total })}</AppText>
        </View>
      ) : null}
      {p.items.map((it, i) => (
        <View key={it.id} style={[s.task, i > 0 && s.taskLine]}>
          <Pressable
            accessibilityRole="checkbox" accessibilityState={{ checked: it.done, disabled: !p.editable }} accessibilityLabel={it.text}
            disabled={!p.editable} hitSlop={12}
            onPress={() => { haptics.tick(); void env.send(cardEvents.toggle(it.id!, !it.done)).catch(() => undefined); }}
            style={[s.check, it.done && { backgroundColor: c.accent, borderColor: c.accent }]}
          >
            {it.done ? <Icon name="check" size={14} color={c.onAccent} strokeWidth={3} /> : null}
          </Pressable>
          <View style={{ flex: 1, gap: 1 }}>
            <AppText auto size="lead" tone={it.done ? 'muted' : 'fg'} style={[it.done && { textDecorationLine: 'line-through' }, align(it.text)]}>{it.text}</AppText>
            {it.note || it.due ? <AppText auto size="note" tone="muted" style={align(`${it.due ?? ''} ${it.note ?? ''}`)}>{[it.due, it.note].filter(Boolean).join(' · ')}</AppText> : null}
          </View>
          {p.editable ? (
            <Pressable accessibilityRole="button" accessibilityLabel={`${t('card.removeTask')}: ${it.text}`} hitSlop={12} style={s.remove}
              onPress={() => { haptics.tick(); void env.send(cardEvents.remove(it.id!)).catch(() => undefined); }}>
              <Icon name="x" size={16} color={c.faint} />
            </Pressable>
          ) : null}
        </View>
      ))}
      {!p.items.length ? <AppText size="small" tone="muted" style={{ paddingVertical: 6 }}>{t('card.empty')}</AppText> : null}
      {p.editable ? (
        <View style={s.addRow}>
          <Field value={draft} onChangeText={setDraft} maxLength={300} placeholder={t('card.addTask')} accessibilityLabel={t('card.addTask')} onSubmitEditing={add} returnKeyType="done" style={{ flex: 1 }} />
          <Button size="md" variant="secondary" label={t('card.add')} onPress={add} disabled={!draft.trim() || env.busy} haptic={false} style={{ paddingHorizontal: space.lg }} />
        </View>
      ) : null}
    </View>
  );
}

/* ---------- table ---------- */

const ROWS_SHOWN = 12;

export function TableCard({ p }: { p: TableProps }) {
  const align = useAlign();
  const env = useCardEnv();
  const { t } = useWords();
  const s = useStyles();
  const [all, setAll] = useState(false);
  const rows = all ? p.rows : p.rows.slice(0, ROWS_SHOWN);
  const end = (col: TableProps['columns'][number]) => (col.align ?? (isNumericFormat(col.format) ? 'end' : 'start')) === 'end';
  const center = (col: TableProps['columns'][number]) => col.align === 'center';
  const width = (col: TableProps['columns'][number]) => (isNumericFormat(col.format) ? 104 : col.format === 'date' ? 112 : 136);
  return (
    <View>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ minWidth: '100%' }}>
        <View style={{ minWidth: '100%' }}>
          <View style={[s.tr, s.th]}>
            {p.columns.map((col) => (
              <View key={col.key} style={[s.cell, { width: width(col), alignItems: end(col) ? 'flex-end' : center(col) ? 'center' : 'flex-start' }]}>
                <AppText size="note" weight="semibold" tone="muted" numberOfLines={1}>{col.label}</AppText>
              </View>
            ))}
          </View>
          {rows.map((r, i) => {
            const hl = p.highlight?.includes(i);
            return (
              <View key={i} style={[s.tr, i < rows.length - 1 && s.trLine, hl && s.hl]}>
                {p.columns.map((col) => {
                  const text = formatValue(r[col.key], env.lang, col.format, col.currency);
                  return (
                    <View key={col.key} style={[s.cell, { width: width(col), alignItems: end(col) ? 'flex-end' : center(col) ? 'center' : 'flex-start' }]}>
                      <AppText size="small" auto={!isNumericFormat(col.format)} style={isNumericFormat(col.format) ? { writingDirection: 'ltr' } : align(text)}>{text}</AppText>
                    </View>
                  );
                })}
              </View>
            );
          })}
        </View>
      </ScrollView>
      {p.rows.length > ROWS_SHOWN ? (
        <Pressable accessibilityRole="button" onPress={() => setAll((x) => !x)} hitSlop={10} style={{ marginTop: 6, alignSelf: 'flex-start' }}>
          <AppText size="note" tone="link">{all ? t('card.showLess') : t('card.showAll', { n: p.rows.length })}</AppText>
        </Pressable>
      ) : null}
      {p.caption ? <AppText size="note" tone="muted" auto style={[{ marginTop: space.sm }, align(p.caption)]}>{p.caption}</AppText> : null}
    </View>
  );
}

/* ---------- stats ---------- */

export function StatsCard({ p }: { p: StatsProps }) {
  const env = useCardEnv();
  const s = useStyles();
  const { c } = useTheme();
  return (
    <View style={s.stats}>
      {p.items.map((st, i) => {
        const trend = statTrend(st);
        return (
          <View key={i} style={s.stat}>
            <AppText size="note" tone="muted" auto numberOfLines={2}>{st.label}</AppText>
            <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: 3, flexWrap: 'wrap' }}>
              <AppText weight="semibold" style={{ fontSize: 22, lineHeight: 28 }}>{typeof st.value === 'number' ? numberFormat(env.lang, { maximumFractionDigits: 2 }).format(st.value) : st.value}</AppText>
              {st.unit ? <AppText size="small" weight="medium" tone="muted">{st.unit}</AppText> : null}
            </View>
            {st.change || trend.arrow ? (
              <AppText size="note" style={{ color: trend.good === undefined ? c.muted : trend.good ? c.success : c.danger, writingDirection: 'ltr' }}>{`${trend.arrow} ${st.change ?? ''}`.trim()}</AppText>
            ) : null}
            {st.note ? <AppText size="note" tone="muted" auto>{st.note}</AppText> : null}
          </View>
        );
      })}
    </View>
  );
}

/* ---------- where a fact came from ---------- */

/** One quiet line under a fact (item 75): the source's name as the site writes it, its date, and a mark when unconfirmed. */
function SourceLine({ source, date, unconfirmed }: { source?: string; date?: string; unconfirmed?: boolean }) {
  const { t } = useWords();
  if (!source && !date && !unconfirmed) return null;
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', columnGap: 10, rowGap: 2, marginTop: 4 }}>
      {source ? <AppText size="note" tone="muted" auto>{`${t('card.source')} ${source}`}</AppText> : null}
      {date ? <AppText size="note" tone="muted" auto>{date}</AppText> : null}
      {unconfirmed ? <Pill tone="warning" label={t('card.unconfirmed')} /> : null}
    </View>
  );
}

/* ---------- option cards ---------- */

export function CardsCard({ p }: { p: CardsProps }) {
  const align = useAlign();
  const env = useCardEnv();
  const { t } = useWords();
  const s = useStyles();
  const { c } = useTheme();
  const last = env.part.picks?.at(-1);
  return (
    <View style={{ gap: space.sm }}>
      {p.items.map((it) => {
        const image = it.image && /^(https:|data:image\/)/.test(it.image) ? it.image : undefined;
        return (
          <View key={it.id} style={[s.item, last?.item === it.id && { borderColor: c.accent }]}>
            {image ? <Image source={{ uri: image }} style={p.layout === 'grid' ? s.itemImgWide : s.itemImg} resizeMode="cover" accessibilityIgnoresInvertColors /> : null}
            <View style={{ flex: 1, gap: 2 }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm }}>
                <AppText weight="semibold" auto style={[{ flex: 1 }, align(it.title)]}>{it.title}</AppText>
                {it.badge ? <Pill label={it.badge} /> : null}
                {it.price ? <AppText weight="semibold" style={{ writingDirection: 'ltr' }}>{it.price}</AppText> : null}
              </View>
              {it.subtitle ? <AppText size="small" tone="muted" auto style={align(it.subtitle)}>{it.subtitle}</AppText> : null}
              {it.description ? <AppText size="small" tone="fg2" auto style={align(it.description)}>{it.description}</AppText> : null}
              {it.fields?.length ? (
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', columnGap: 14, rowGap: 2, marginTop: 2 }}>
                  {it.fields.map((f, k) => (
                    <AppText key={k} size="note" auto><AppText size="note" tone="muted">{f.label} </AppText>{f.value}</AppText>
                  ))}
                </View>
              ) : null}
              <SourceLine source={it.source} date={it.date} unconfirmed={it.unconfirmed} />
              {it.url ? (
                <Pressable accessibilityRole="link" onPress={() => env.openUrl(it.url!)} hitSlop={10} style={{ alignSelf: 'flex-start', marginTop: 2 }}>
                  <AppText size="note" tone="link">{t('card.open')} ↗</AppText>
                </Pressable>
              ) : null}
              <ActionButtons actions={it.actions} item={it.id} small />
            </View>
          </View>
        );
      })}
    </View>
  );
}

/* ---------- timeline ---------- */

const STEP_TONE: Record<TimelineProps['items'][number]['status'], PillTone | null> = { done: 'success', current: 'accent', failed: 'danger', upcoming: null };

export function TimelineCard({ p }: { p: TimelineProps }) {
  const align = useAlign();
  const { t } = useWords();
  const s = useStyles();
  const { c } = useTheme();
  return (
    <View>
      {p.items.map((st, i) => {
        const last = i === p.items.length - 1;
        const tone = STEP_TONE[st.status];
        const dot = st.status === 'done' ? { backgroundColor: c.success, borderWidth: 0 }
          : st.status === 'failed' ? { backgroundColor: c.danger, borderWidth: 0 }
            : st.status === 'current' ? { backgroundColor: c.raised, borderWidth: 4, borderColor: c.accent }
              : { backgroundColor: c.raised, borderWidth: 2, borderColor: c.border };
        return (
          <View key={st.id} style={{ flexDirection: 'row', gap: space.md }}>
            <View style={{ width: 16, alignItems: 'center' }}>
              <View style={[s.dot, dot]} />
              {!last ? <View style={s.stepLine} /> : null}
            </View>
            <View style={{ flex: 1, paddingBottom: last ? 0 : space.md, gap: 2 }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: space.sm }}>
                <AppText weight="medium" auto tone={st.status === 'upcoming' ? 'fg2' : 'fg'} style={align(st.title)}>{st.title}</AppText>
                {tone ? <Pill tone={tone} label={t(`card.step.${st.status}` as never)} /> : null}
                {st.time ? <AppText size="note" tone="muted">{st.time}</AppText> : null}
              </View>
              {st.detail ? <AppText size="small" tone="muted" auto style={align(st.detail)}>{st.detail}</AppText> : null}
            </View>
          </View>
        );
      })}
    </View>
  );
}

/* ---------- invoice ---------- */

export function InvoiceCard({ p }: { p: InvoiceProps }) {
  const align = useAlign();
  const env = useCardEnv();
  const { t } = useWords();
  const s = useStyles();
  const v = invoiceView(p, env.lang);
  const tone: PillTone = p.status === 'paid' ? 'success' : p.status === 'overdue' ? 'danger' : p.status === 'draft' ? 'muted' : 'accent';
  const party = (label: string, who: NonNullable<InvoiceProps['from']>) => (
    <View style={{ flex: 1, gap: 1 }}>
      <AppText size="note" weight="semibold" tone="muted" style={{ letterSpacing: 0.4 }}>{label.toUpperCase()}</AppText>
      <AppText size="small" weight="semibold" auto>{who.name}</AppText>
      {who.lines?.map((l, i) => <AppText key={i} size="small" tone="muted" auto>{l}</AppText>)}
    </View>
  );
  return (
    <View style={{ gap: space.md }}>
      {p.number || p.date || p.due || p.status ? (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', columnGap: space.md, rowGap: 4 }}>
          {p.number ? <AppText size="small">{t('card.invoiceNo', { n: p.number })}</AppText> : null}
          {p.date ? <AppText size="small" tone="muted">{p.date}</AppText> : null}
          {p.due ? <AppText size="small" tone="muted">{t('card.due', { date: p.due })}</AppText> : null}
          {p.status ? <Pill tone={tone} label={t(`card.status.${p.status}` as never)} /> : null}
        </View>
      ) : null}
      {p.from || p.to ? (
        <View style={{ flexDirection: 'row', gap: space.lg }}>
          {p.from ? party(t('card.from'), p.from) : null}
          {p.to ? party(t('card.to'), p.to) : null}
        </View>
      ) : null}
      <View>
        <View style={[s.invRow, s.invHead]}>
          <AppText size="note" weight="semibold" tone="muted" style={{ flex: 1 }}>{t('card.item')}</AppText>
          <AppText size="note" weight="semibold" tone="muted">{t('card.amount')}</AppText>
        </View>
        {v.lines.map((l, i) => (
          <View key={i} style={[s.invRow, i < v.lines.length - 1 && s.trLine]}>
            <View style={{ flex: 1, gap: 1 }}>
              <AppText size="small" auto style={align(l.description)}>{l.description}</AppText>
              <AppText size="note" tone="muted" style={{ writingDirection: 'ltr', textAlign: 'left' }}>{`${l.qty} × ${l.price}`}</AppText>
            </View>
            <AppText size="small" style={{ writingDirection: 'ltr' }}>{l.amount}</AppText>
          </View>
        ))}
      </View>
      <View style={s.sums}>
        <View style={s.sum}><AppText size="small">{t('card.subtotal')}</AppText><AppText size="small" style={{ writingDirection: 'ltr' }}>{v.subtotal}</AppText></View>
        {v.discount ? <View style={s.sum}><AppText size="small">{t('card.discount')}</AppText><AppText size="small" style={{ writingDirection: 'ltr' }}>{v.discount}</AppText></View> : null}
        {v.tax ? <View style={s.sum}><AppText size="small">{t('card.tax', { rate: p.taxRate ?? 0 })}</AppText><AppText size="small" style={{ writingDirection: 'ltr' }}>{v.tax}</AppText></View> : null}
        <View style={[s.sum, s.total]}><AppText weight="semibold">{t('card.total')}</AppText><AppText weight="bold" style={{ writingDirection: 'ltr' }}>{v.total}</AppText></View>
      </View>
      {p.notes ? <AppText size="note" tone="muted" auto style={align(p.notes)}>{p.notes}</AppText> : null}
    </View>
  );
}

/** An app an agent made in Jadawel: its name and the way to it, in the phone's browser. The words are the app's own. */
export function AppCard({ p }: { p: AppProps }) {
  const env = useCardEnv();
  const { t } = useWords();
  return (
    <View style={{ gap: space.md }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.md }}>
        <View style={{ flex: 1, gap: 2, alignItems: 'flex-start' }}>
          <AppText weight="semibold" size="lead" auto accessibilityRole="header">{p.name}</AppText>
          <AppText size="small" tone="muted" auto>{t('card.app')}</AppText>
        </View>
        <Button size="sm" label={t('card.open')} accessibilityLabel={t('card.app.open', { name: p.name })} onPress={() => env.openUrl(p.url)} />
      </View>
      {p.approval ? <AppText size="small" tone="fg2" auto>{t('card.app.approval')}</AppText> : null}
    </View>
  );
}

/* ---------- first screens for a new app, to choose one of ---------- */

/** As the desktop's `ScreensCard` without its small pictures: each idea with its live sentence and its own button. */
export function ScreensCard({ p }: { p: ScreensProps }) {
  const env = useCardEnv();
  const { t } = useWords();
  const { c } = useTheme();
  const send = (event: UiEvent) => void env.send(event).catch(() => undefined);
  return (
    <View style={{ gap: space.md }}>
      {p.items.map((it, i) => {
        const chosen = isPicked(env.part, 'choose', it.id);
        return (
          <View key={it.id} style={{ flexDirection: 'row', alignItems: 'center', gap: space.md, ...(i ? { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: c.hairline, paddingTop: space.md } : {}) }}>
            <View style={{ flex: 1, gap: 2, alignItems: 'flex-start' }}>
              <AppText weight="semibold" auto>{it.title}</AppText>
              <AppText size="small" tone="muted" auto>{it.why}</AppText>
              <AppText size="small" tone="fg2" auto>{`“${it.line}”`}</AppText>
            </View>
            <Button size="sm" disabled={env.busy} label={t(chosen ? 'card.screens.chosen' : 'card.screens.choose')} accessibilityLabel={`${t('card.screens.choose')}: ${it.title}`} onPress={() => send(cardEvents.choose(it.id!, t('card.screens.say', { name: it.title })))} />
          </View>
        );
      })}
      <Button size="sm" variant="secondary" disabled={env.busy} label={t('card.screens.any')} onPress={() => send(cardEvents.choose(undefined, t('card.screens.anySay')))} />
    </View>
  );
}

/* ---------- a match's score box ---------- */

const MATCH_TONE: Record<MatchProps['status'], PillTone> = { finished: 'success', live: 'danger', upcoming: 'muted', postponed: 'warning' };

/**
 * A match's score box, as the desktop's `MatchCard`: the home side at the start, the score in the middle, the away
 * side at the end (the row follows the card's direction, so in Arabic the home side is on the right with its own
 * score beside it), who scored under each side, then when, where and the source.
 */
export function MatchCard({ p }: { p: MatchProps }) {
  const align = useAlign();
  const env = useCardEnv();
  const { t } = useWords();
  const s = useStyles();
  const played = p.home.score !== undefined && p.away.score !== undefined;
  const side = (sd: MatchProps['home']) => {
    const logo = matchLogo(sd.logo);
    return (
      <View style={s.matchSide}>
        {logo
          ? <Image source={{ uri: logo }} style={s.matchLogo} resizeMode="contain" accessibilityIgnoresInvertColors />
          : <View style={[s.matchLogo, s.matchNoLogo]}><AppText weight="semibold" tone="fg2" style={{ fontSize: 20, lineHeight: 26 }}>{matchInitial(sd.name)}</AppText></View>}
        <AppText weight="semibold" auto numberOfLines={2} style={{ textAlign: 'center' }}>{sd.name}</AppText>
      </View>
    );
  };
  const goals = (sd: MatchProps['home'], end?: boolean) => (
    <View style={{ flex: 1, gap: 2, alignItems: end ? 'flex-end' : 'flex-start' }}>
      {sd.scorers?.map((g, i) => (
        <AppText key={i} size="small" auto>{g.name}<AppText size="small" tone="muted">{`${g.minute ? ` ${g.minute}′` : ''}${g.note ? ` (${g.note})` : ''}`}</AppText></AppText>
      ))}
    </View>
  );
  return (
    <View style={{ gap: space.md }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: space.sm }}>
        {p.competition ? <AppText size="note" tone="muted" auto style={[{ flex: 1 }, align(p.competition)]}>{p.competition}</AppText> : <View />}
        <Pill tone={MATCH_TONE[p.status]} label={`${t(`card.match.${p.status}` as never)}${p.status === 'live' && p.minute ? ` ${p.minute}′` : ''}`} />
      </View>
      <View style={s.matchRow} accessibilityLabel={played ? `${p.home.name} ${p.home.score}, ${p.away.name} ${p.away.score}` : `${p.home.name}, ${p.away.name}`}>
        {side(p.home)}
        <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: 8 }}>
          {played ? <AppText weight="bold" style={s.matchScore}>{String(p.home.score)}</AppText> : null}
          <AppText tone="muted" style={s.matchScore}>–</AppText>
          {played ? <AppText weight="bold" style={s.matchScore}>{String(p.away.score)}</AppText> : null}
        </View>
        {side(p.away)}
      </View>
      {p.note ? <AppText size="small" tone="fg2" auto style={{ textAlign: 'center' }}>{p.note}</AppText> : null}
      {p.home.scorers?.length || p.away.scorers?.length ? <View style={{ flexDirection: 'row', gap: space.md }}>{goals(p.home)}{goals(p.away, true)}</View> : null}
      {p.date || p.venue ? (
        <View style={{ gap: 2 }}>
          {p.date ? <AppText size="note" tone="muted" auto style={align(p.date)}>{p.date}</AppText> : null}
          {p.venue ? <AppText size="note" tone="muted" auto style={align(p.venue)}>{p.venue}</AppText> : null}
        </View>
      ) : null}
      <SourceLine source={p.source} unconfirmed={p.unconfirmed} />
      {p.url ? (
        <Pressable accessibilityRole="link" onPress={() => env.openUrl(p.url!)} hitSlop={10} style={{ alignSelf: 'flex-start' }}>
          <AppText size="note" tone="link">{t('card.open')} ↗</AppText>
        </Pressable>
      ) : null}
    </View>
  );
}

const useStyles = makeStyles((t) => ({
  matchRow: { flexDirection: 'row', alignItems: 'center', gap: space.md, paddingVertical: 14, paddingHorizontal: space.md, borderRadius: radius.controlLg, backgroundColor: t.c.surface2 },
  matchSide: { flex: 1, alignItems: 'center', gap: space.sm },
  matchLogo: { width: 52, height: 52 },
  matchNoLogo: { borderRadius: 26, backgroundColor: t.c.surface3, alignItems: 'center', justifyContent: 'center' },
  matchScore: { fontSize: 30, lineHeight: 38 },
  progress: { height: 4, borderRadius: 4, backgroundColor: t.c.surface2, overflow: 'hidden' },
  progressFill: { height: 4, borderRadius: 4, backgroundColor: t.c.accent },
  task: { flexDirection: 'row', alignItems: 'flex-start', gap: space.md, paddingVertical: 10 },
  taskLine: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: t.c.border },
  check: { width: 22, height: 22, marginTop: 1, borderRadius: 7, borderWidth: 1.5, borderColor: t.c.border, alignItems: 'center', justifyContent: 'center' },
  remove: { width: 28, height: 28, alignItems: 'center', justifyContent: 'center', borderRadius: 8 },
  addRow: { flexDirection: 'row', gap: space.sm, marginTop: space.sm },
  tr: { flexDirection: 'row', alignItems: 'flex-start' },
  th: { borderBottomWidth: 1, borderBottomColor: t.c.border },
  trLine: { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: t.c.border },
  hl: { backgroundColor: t.c.accentSoft, borderRadius: radius.sm },
  cell: { paddingHorizontal: 8, paddingVertical: 8 },
  stats: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
  stat: { flexGrow: 1, flexBasis: '46%', padding: space.md, borderRadius: radius.controlLg, backgroundColor: t.c.surface2, gap: 2 },
  item: { flexDirection: 'row', gap: space.md, padding: space.md, borderRadius: radius.controlLg, backgroundColor: t.c.surface2, borderWidth: 1.5, borderColor: 'transparent' },
  itemImg: { width: 72, height: 72, borderRadius: 10, backgroundColor: t.c.surface3 },
  itemImgWide: { width: '100%', height: 120, borderRadius: 10, backgroundColor: t.c.surface3 },
  dot: { width: 16, height: 16, borderRadius: 8, marginTop: 3 },
  stepLine: { flex: 1, width: 2, backgroundColor: t.c.borderSubtle, marginTop: 2 },
  invRow: { flexDirection: 'row', alignItems: 'flex-start', gap: space.md, paddingVertical: 8 },
  invHead: { borderBottomWidth: 1, borderBottomColor: t.c.border, paddingVertical: 6 },
  sums: { alignSelf: 'flex-end', width: '72%', gap: 4 },
  sum: { flexDirection: 'row', justifyContent: 'space-between', gap: space.md },
  total: { marginTop: 4, paddingTop: space.sm, borderTopWidth: 1, borderTopColor: t.c.border },
}));
