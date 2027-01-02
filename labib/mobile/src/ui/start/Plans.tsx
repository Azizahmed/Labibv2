/**
 * The plans on the phone: the desktop's and the web version's own cards (@labib/ui `labibPaywallView`), one under the
 * other. One is chosen at a time and opens to say what it gives; the button that pays for it stays at the bottom. The
 * payment itself is on the payment service's page, in the browser (platform/cloud.ts `pay`).
 */
import type { CloudAccountView, CloudInterval } from '@appubot/protocol';
import { labibPaywallView, paywallKindLine, paywallKindWords, paywallPeopleWords, teamStartSteps, type LabibPaywallCell } from '@labib/ui/planPages';
import { useRef, useState, type ReactNode } from 'react';
import { Linking, Pressable, View, type TextInputInstance } from 'react-native';
import { downloadPage } from '../../core/about';
import { cloudErrorKey, type PlanPick } from '../../core/cloudStart';
import type { MessageKey } from '../../core/i18n';
import { cloud, pay } from '../../platform/cloud';
import { haptics } from '../../platform/haptics';
import { Front, FrontButton, FrontHead, type FrontTop } from '../Front';
import { useWords } from '../hooks';
import { Icon } from '../Icon';
import { AppText, Field, IconButton, Pill, Switch } from '../kit';
import { Segmented } from '../Segmented';
import { makeStyles, radius, space, tap, useTheme } from '../theme';
import { Note, Problem, Support } from './parts';

function PlanCard({ cell, line, on, closed, onPress }: { cell: LabibPaywallCell; /** under the price, when it says more than the price does */ line?: string; on: boolean; closed: boolean; onPress: () => void }) {
  const { c } = useTheme();
  const s = useStyles();
  const off = closed;
  return (
    <Pressable
      accessibilityRole="radio" accessibilityState={{ checked: on, disabled: off }}
      accessibilityLabel={[cell.name, cell.badge?.text, `${cell.price} ${cell.per}`, line, cell.blurb].filter(Boolean).join('. ')}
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
      </View>
      {line ? <AppText size="small" tone="fg2">{line}</AppText> : null}
      {cell.offer?.until ? <AppText size="small" tone="muted">{cell.offer.until}</AppText> : null}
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
  title: string;
  /** what happened to the account; without it, the line says who the plans below are for */
  line?: string;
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
  const { c } = useTheme();
  const s = useStyles();
  const [kind, setKind] = useState<PlanPick['kind']>(pick?.kind ?? 'personal');
  const [interval, setInterval] = useState<CloudInterval>(pick?.interval ?? 'monthly');
  const [chosen, setChosen] = useState<string | undefined>(pick?.plan);
  const [people, setPeople] = useState(pick?.members ?? view.catalog?.work?.members.default ?? 5);
  const [company, setCompany] = useState(pick?.company ?? '');
  const nameField = useRef<TextInputInstance>(null);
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
  /** under a price: the offer's own sentence, who a team's price is for, what a year comes to; a plain monthly price says it all */
  const lineOf = (x: LabibPaywallCell): string | undefined => x.offer?.line ?? (work || v.interval === 'yearly' ? x.sub : undefined);
  const cell = open.find((c) => c.id === chosen) ?? open.find((c) => c.highlight) ?? open[0];

  const buy = async () => {
    if (!cell) return;
    if (work && !company.trim()) { setProblem('start.company.missing'); haptics.error(); nameField.current?.focus(); return; }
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
          <FrontButton fit label={work ? `${cell.button.label} · ${cell.price} ${cell.per}` : cell.button.aria} accessibilityLabel={cell.button.aria} busy={busy} onPress={() => void buy()} />
          <AppText size="note" tone="muted" style={{ textAlign: 'center' }}>{t('start.plans.secure')}</AppText>
        </View>
      )}
    >
      <FrontHead title={title} {...(line ? { line } : {})} />
      {note}
      {soldOut ? <Note>{t('start.plans.soldOut')}</Note> : null}
      {/* Individuals | Businesses, and everything under it follows */}
      {v.showKinds ? (
        <View style={{ gap: space.md }}>
          <Segmented fill label={t('start.plans.for')} items={(['personal', 'work'] as const).map((k) => ({ id: k, label: paywallKindWords(k) }))} value={v.kind} onChange={(k) => { setKind(k); setChosen(undefined); setProblem(null); }} />
          <AppText tone="fg2" accessibilityLiveRegion="polite">{paywallKindLine(v.kind)}</AppText>
        </View>
      ) : null}
      {soon ? <><Note>{t('start.soon')}</Note><Support /></> : (
        <>
          {work ? (
            <View style={s.team}>
              <View style={{ gap: space.sm }}>
                <AppText weight="semibold" size="small">{t('start.company')}</AppText>
                {/* several lines in name only: on Android a one-line field whose words start on the right keeps the finger, and the page can't be scrolled from it */}
                <Field
                  ref={nameField} multiline submitBehavior="blurAndSubmit" returnKeyType="done"
                  value={company} onChangeText={(x) => { setCompany(x.replace(/\s*\n\s*/g, ' ')); setProblem(null); }} maxLength={60} autoComplete="organization"
                  invalid={problem === 'start.company.missing'} accessibilityLabel={t('start.company')} style={{ backgroundColor: c.raised, minHeight: tap, textAlignVertical: 'center' }}
                />
              </View>
              <View style={{ gap: space.sm }}>
                <AppText weight="semibold" size="small">{t('start.people')}</AppText>
                <View style={s.people}>
                <IconButton icon="minus" size={tap} label={t('start.people.fewer')} disabled={v.members <= Math.max(v.stepper.min, view.catalog?.work?.members.min ?? 1)} onPress={() => { haptics.tick(); setPeople(v.members - 1); }} />
                <View accessibilityLiveRegion="polite" style={{ flex: 1, alignItems: 'center' }}><AppText weight="semibold">{paywallPeopleWords(v.members)}</AppText></View>
                <IconButton icon="plus" size={tap} label={t('start.people.more')} disabled={v.members >= v.stepper.max} onPress={() => { haptics.tick(); setPeople(v.members + 1); }} />
                </View>
              </View>
              {v.members >= v.stepper.max ? <AppText size="small" tone="muted">{t('start.people.most')}</AppText> : null}
              <View style={{ gap: space.sm }}>
                <AppText weight="semibold" size="small">{t('start.how')}</AppText>
                {teamStartSteps().map((words, i) => (
                  <View key={words} style={s.how}>
                    <View style={s.howN}><AppText size="small" weight="bold">{String(i + 1)}</AppText></View>
                    <AppText size="small" tone="fg2" style={{ flex: 1 }}>{words}</AppText>
                  </View>
                ))}
              </View>
            </View>
          ) : null}
          {v.intervals.length > 1 ? (
            <View style={s.yearly}>
              <View style={{ flex: 1 }}>
                <AppText weight="semibold">{t('start.plans.yearly')}</AppText>
                <AppText size="small" tone="muted">{t('start.plans.yearly.line')}</AppText>
              </View>
              <Switch value={v.interval === 'yearly'} onValueChange={(on) => setInterval(on ? 'yearly' : 'monthly')} label={`${t('start.plans.yearly')}, ${t('start.plans.yearly.line')}`} />
            </View>
          ) : null}
          <View style={{ gap: space.md }} accessibilityRole="radiogroup" accessibilityLabel={t('start.plans')}>
            {open.map((x) => <PlanCard key={x.id} cell={x} {...(lineOf(x) ? { line: lineOf(x)! } : {})} on={!soldOut && x.id === cell?.id} closed={!!soldOut} onPress={() => { setChosen(x.id); setProblem(null); }} />)}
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
  team: { gap: space.lg, padding: space.lg, borderRadius: radius.card, backgroundColor: t.c.surface2 },
  how: { flexDirection: 'row', alignItems: 'flex-start', gap: space.sm },
  howN: { width: 24, height: 24, borderRadius: 12, alignItems: 'center', justifyContent: 'center', backgroundColor: t.c.surface3 },
  yearly: { flexDirection: 'row', alignItems: 'center', gap: space.md },
  people: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  free: { flexDirection: 'row', alignItems: 'center', columnGap: space.sm, flexWrap: 'wrap' },
}));
