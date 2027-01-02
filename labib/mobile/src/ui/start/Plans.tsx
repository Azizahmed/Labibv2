/**
 * The plans on the phone: the desktop's and the web version's own cards (@labib/ui `labibPaywallView`), one under the
 * other. One is chosen at a time and opens to say what it gives; the button that pays for it stays at the bottom. The
 * payment itself is on the payment service's page, in the browser (platform/cloud.ts `pay`).
 */
import type { CloudAccountView, CloudInterval } from '@appubot/protocol';
import { labibPaywallView, paywallIntervalWords, paywallKindWords, paywallPeopleWords, type LabibPaywallCell } from '@labib/ui/planPages';
import { useState, type ReactNode } from 'react';
import { Linking, Pressable, View } from 'react-native';
import { downloadPage } from '../../core/about';
import { cloudErrorKey, type PlanPick } from '../../core/cloudStart';
import type { MessageKey } from '../../core/i18n';
import { cloud, pay } from '../../platform/cloud';
import { haptics } from '../../platform/haptics';
import { Front, FrontButton, FrontHead, type FrontTop } from '../Front';
import { useWords } from '../hooks';
import { Icon } from '../Icon';
import { AppText, Field, IconButton, Pill } from '../kit';
import { Segmented } from '../Segmented';
import { makeStyles, radius, space, tap, useTheme } from '../theme';
import { Note, Problem, Support } from './parts';

function PlanCard({ cell, on, closed, onPress }: { cell: LabibPaywallCell; on: boolean; closed: boolean; onPress: () => void }) {
  const { c } = useTheme();
  const s = useStyles();
  const off = cell.off || closed;
  return (
    <Pressable
      accessibilityRole="radio" accessibilityState={{ checked: on, disabled: off }}
      accessibilityLabel={[cell.name, cell.badge?.text, `${cell.price} ${cell.per}`, cell.offer?.line ?? cell.sub, cell.off ? cell.offText : cell.blurb].filter(Boolean).join('. ')}
      disabled={off} onPress={() => { haptics.tick(); onPress(); }}
      style={({ pressed }) => [s.plan, on && { borderColor: c.accent, borderWidth: 2, padding: space.lg - 1 }, off ? { opacity: 0.5 } : pressed && !on ? { opacity: 0.75 } : null]}
    >
      <View style={s.planHead}>
        <View style={[s.radio, { borderColor: on ? c.accent : c.faint }]}>{on ? <View style={[s.radioOn, { backgroundColor: c.accent }]} /> : null}</View>
        <AppText weight="bold" size="heading" style={{ flexShrink: 1 }}>{cell.name}</AppText>
        {cell.badge ? <Pill label={cell.badge.text} tone={cell.badge.tone === 'muted' ? 'muted' : 'accent'} /> : null}
      </View>
      <View style={s.price}>
        <AppText weight="bold" size="title">{cell.price}</AppText>
        <AppText tone="muted">{cell.per}</AppText>
        {cell.struck ? <AppText tone="faint" style={{ textDecorationLine: 'line-through' }}>{cell.struck}</AppText> : null}
      </View>
      <AppText size="small" tone="fg2">{cell.offer ? cell.offer.line : cell.sub}</AppText>
      {cell.offer?.until ? <AppText size="small" tone="muted">{cell.offer.until}</AppText> : null}
      {cell.off && cell.offText ? <AppText size="small" weight="medium">{cell.offText}</AppText> : null}
      {on ? (
        <View style={s.rows}>
          {cell.rows.map((r) => (
            <View key={r.text} style={s.row}>
              <View style={{ paddingTop: 3 }}><Icon name="check" size={16} color={c.accentStrong} strokeWidth={2.4} /></View>
              <AppText style={{ flex: 1 }}>{r.text}</AppText>
            </View>
          ))}
        </View>
      ) : <AppText size="small" tone="muted">{cell.blurb}</AppText>}
    </Pressable>
  );
}

export function Plans({ view, pick, title, line, note, soldOut, offerFree, top, onBack, foot }: {
  view: CloudAccountView; pick: PlanPick | null;
  title: string; line: string;
  /** what happened before this: a plan that stopped, a payment that didn't go through */
  note?: ReactNode;
  soldOut?: boolean;
  /** say that Labib is free on a computer of one's own */
  offerFree?: boolean;
  top?: FrontTop; onBack?: () => void;
  /** who is signed in, and the way out */
  foot: ReactNode;
}) {
  const { t, lang } = useWords();
  const s = useStyles();
  const [kind, setKind] = useState<PlanPick['kind']>(pick?.kind ?? 'personal');
  const [interval, setInterval] = useState<CloudInterval>(pick?.interval ?? 'monthly');
  const [chosen, setChosen] = useState<string | undefined>(pick?.plan);
  const [people, setPeople] = useState(pick?.members ?? view.catalog?.work?.members.default ?? 5);
  const [company, setCompany] = useState(pick?.company ?? '');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<MessageKey | null>(null);

  const v = view.catalog ? labibPaywallView(view.catalog, { mode: 'buy', kind, interval, members: people, soldOut: !!soldOut }) : null;
  if (!v) {
    return (
      <Front top={{ eyes: 'closed' }} onBack={onBack}>
        <FrontHead title={title} line={t('start.err.network')} />
        <FrontButton label={t('common.retry')} icon="refresh" busy={busy} onPress={() => { setBusy(true); void cloud.refresh().finally(() => setBusy(false)); }} />
        {foot}
      </Front>
    );
  }
  const work = v.kind === 'work';
  const soon = work && !!view.catalog?.work?.soon;
  const open = v.cells.filter((c) => !c.off);
  const cell = open.find((c) => c.id === chosen) ?? open.find((c) => c.highlight) ?? open[0];

  const buy = async () => {
    if (!cell) return;
    if (work && !company.trim()) { setProblem('start.company.missing'); haptics.error(); return; }
    setBusy(true); setProblem(null);
    try {
      await pay({ kind: v.kind, plan: cell.id, interval: v.interval, ...(work ? { members: v.members, company: company.trim() } : {}) });
    } catch (e) { haptics.error(); setProblem(cloudErrorKey(e)); void cloud.refresh(); } finally { setBusy(false); }
  };

  return (
    <Front
      top={top} onBack={onBack}
      footer={soon || soldOut || !cell ? undefined : (
        <View style={{ gap: space.sm }}>
          <Problem k={problem} />
          <FrontButton label={cell.button.aria} busy={busy} onPress={() => void buy()} />
          <AppText size="note" tone="muted" style={{ textAlign: 'center' }}>{t('start.plans.secure')}</AppText>
        </View>
      )}
    >
      <FrontHead title={title} line={line} />
      {note}
      {soldOut ? <Note>{t('start.plans.soldOut')}</Note> : null}
      {v.showKinds ? <Segmented fill label={t('start.plans.for')} items={(['personal', 'work'] as const).map((k) => ({ id: k, label: paywallKindWords(k) }))} value={v.kind} onChange={(k) => { setKind(k); setProblem(null); }} /> : null}
      {soon ? <><Note>{t('start.soon')}</Note><Support /></> : (
        <>
          {v.intervals.length > 1 ? <Segmented fill label={t('start.plans.every')} items={v.intervals.map((i) => ({ id: i, label: paywallIntervalWords(i) }))} value={v.interval} onChange={setInterval} /> : null}
          {work ? (
            <View style={{ gap: space.md }}>
              <View style={{ gap: space.sm }}>
                <AppText weight="semibold" size="small">{t('start.company')}</AppText>
                <Field value={company} onChangeText={(x) => { setCompany(x); setProblem(null); }} maxLength={60} autoComplete="organization" invalid={problem === 'start.company.missing'} accessibilityLabel={t('start.company')} />
              </View>
              <View style={s.people}>
                <AppText weight="semibold" size="small" style={{ flex: 1 }}>{t('start.people')}</AppText>
                <IconButton icon="minus" size={tap} label={t('start.people.fewer')} disabled={v.members <= Math.max(v.stepper.min, view.catalog?.work?.members.min ?? 1)} onPress={() => { haptics.tick(); setPeople(v.members - 1); }} />
                <View accessibilityLiveRegion="polite" style={{ minWidth: 92, alignItems: 'center' }}><AppText weight="semibold">{paywallPeopleWords(v.members)}</AppText></View>
                <IconButton icon="plus" size={tap} label={t('start.people.more')} disabled={v.members >= v.stepper.max} onPress={() => { haptics.tick(); setPeople(v.members + 1); }} />
              </View>
            </View>
          ) : null}
          <View style={{ gap: space.md }} accessibilityRole="radiogroup" accessibilityLabel={t('start.plans')}>
            {v.cells.map((c) => <PlanCard key={c.id} cell={c} on={!soldOut && c.id === cell?.id} closed={!!soldOut} onPress={() => { setChosen(c.id); setProblem(null); }} />)}
          </View>
          <AppText size="small" tone="muted">{t('start.plans.terms')}</AppText>
        </>
      )}
      {offerFree ? (
        <View style={s.free}>
          <AppText size="small" tone="muted">{t('start.plans.free')}</AppText>
          <Pressable accessibilityRole="link" onPress={() => { void Linking.openURL(downloadPage(lang)); }} style={{ minHeight: tap, justifyContent: 'center' }}>
            <AppText size="small" weight="medium" style={{ textDecorationLine: 'underline' }}>{t('start.plans.download')}</AppText>
          </Pressable>
        </View>
      ) : null}
      {foot}
    </Front>
  );
}

const useStyles = makeStyles((t) => ({
  plan: { gap: space.xs, padding: space.lg, borderRadius: radius.card, borderWidth: 1, borderColor: t.c.border, backgroundColor: t.c.surface2 },
  planHead: { flexDirection: 'row', alignItems: 'center', gap: space.sm, flexWrap: 'wrap' },
  radio: { width: 20, height: 20, borderRadius: 10, borderWidth: 2, alignItems: 'center', justifyContent: 'center' },
  radioOn: { width: 10, height: 10, borderRadius: 5 },
  price: { flexDirection: 'row', alignItems: 'baseline', gap: space.sm, flexWrap: 'wrap' },
  rows: { gap: space.sm, paddingTop: space.sm },
  row: { flexDirection: 'row', gap: space.sm, alignItems: 'flex-start' },
  people: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  free: { flexDirection: 'row', alignItems: 'center', columnGap: space.sm, flexWrap: 'wrap' },
}));
