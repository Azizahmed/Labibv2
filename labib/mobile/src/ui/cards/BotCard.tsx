/**
 * A bot's card in the chat (a `component` part, `show_component`), drawn natively as the desktop's `ComponentCard`
 * (labib/packages/ui/src/genui): its heading, then by its state a skeleton with what the bot is doing, the reason it
 * failed, or the kind drawn from its props, with the card's own buttons under it. What the person does on it goes to
 * the computer (`chat.ui`, platform/app.ts `sendCardEvent`), whose new copy comes back as the message's part; an event
 * that is turned down says why on the card for a moment.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Animated, Linking, StyleSheet, View } from 'react-native';
import type { UiEvent } from '@labib/genui';
import { cardTitle, cardView, dirOf, type CardPart } from '../../core/cards';
import { errorKey } from '../../core/conn';
import { sendCardEvent } from '../../platform/app';
import { haptics } from '../../platform/haptics';
import { useWords } from '../hooks';
import { Icon } from '../Icon';
import { AppText } from '../kit';
import { Markdown } from '../Markdown';
import { makeStyles, radius, space, useTheme } from '../theme';
import { A2uiCard } from './A2ui';
import { ChartCard } from './Chart';
import { CardEnvContext, type CardEnv } from './context';
import { ActionButtons, AppCard, CardsCard, InvoiceCard, MatchCard, ScreensCard, StatsCard, TableCard, TasksCard, TimelineCard } from './kinds';

const ERROR_SHOWN_MS = 5000;

function Skeleton() {
  const s = useStyles();
  const pulse = useRef(new Animated.Value(0.5)).current;
  useEffect(() => {
    const loop = Animated.loop(Animated.sequence([
      Animated.timing(pulse, { toValue: 1, duration: 700, useNativeDriver: true }),
      Animated.timing(pulse, { toValue: 0.5, duration: 700, useNativeDriver: true }),
    ]));
    loop.start();
    return () => loop.stop();
  }, [pulse]);
  return (
    <Animated.View style={{ gap: space.sm, opacity: pulse }}>
      <View style={s.skel} /><View style={[s.skel, { width: '82%' }]} /><View style={[s.skel, { width: '64%' }]} />
    </Animated.View>
  );
}

export function BotCard({ part, threadId, messageId }: { part: CardPart; threadId: string; messageId: string }) {
  const { t, lang } = useWords();
  const { c } = useTheme();
  const s = useStyles();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => { if (timer.current) clearTimeout(timer.current); }, []);

  const send = useCallback(async (ev: UiEvent) => {
    // a button press starts a turn: one at a time; ticks and typing never wait
    const blocking = ev.type === 'action';
    if (blocking) setBusy(true);
    try {
      await sendCardEvent(threadId, messageId, part, ev);
      setError(null);
    } catch (e) {
      haptics.error();
      setError(t('card.couldNot', { error: t(errorKey(e)) }));
      if (timer.current) clearTimeout(timer.current);
      timer.current = setTimeout(() => setError(null), ERROR_SHOWN_MS);
      throw e;
    } finally {
      if (blocking) setBusy(false);
    }
  }, [threadId, messageId, part, t]);

  // the card reads in its own words' direction (an English card in an Arabic app, and the other way round)
  // an app's card has the phone's own words around its name
  const own = lang === 'ar' ? 'rtl' : 'ltr';
  const dir = part.kind === 'app' ? own : dirOf(part.text.replace(/[*_#`[\]|-]/g, '')) ?? own;
  const env = useMemo<CardEnv>(() => ({
    lang, part, send, busy, dir,
    openUrl: (url) => { if (/^https?:\/\//i.test(url)) void Linking.openURL(url); },
  }), [lang, part, send, busy, dir]);
  const view = useMemo(() => cardView(part), [part]);
  const { title, subtitle } = cardTitle(part);

  let body: React.ReactNode = null;
  if (view.state === 'loading') {
    body = (
      <View style={{ gap: space.md }} accessibilityState={{ busy: true }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm }}>
          <ActivityIndicator size="small" color={c.accent} />
          <AppText size="small" tone="muted" auto>{view.message || t('card.loading')}</AppText>
        </View>
        <Skeleton />
      </View>
    );
  } else if (view.state === 'error') {
    body = (
      <View style={s.failed} accessibilityRole="alert">
        <Icon name="alert" size={16} color={c.danger} />
        <AppText size="small" auto style={{ flex: 1, color: c.danger }}>{view.message || t('card.failed')}</AppText>
      </View>
    );
  } else if (view.state === 'unknown') {
    body = <View style={{ gap: space.sm }}><AppText size="note" tone="muted">{t('card.unknown')}</AppText><Markdown text={view.text} size="small" /></View>;
  } else {
    const p = view.props as never;
    switch (view.kind) {
      case 'tasks': body = <TasksCard p={p} />; break;
      case 'table': body = <TableCard p={p} />; break;
      case 'chart': body = <ChartCard p={p} />; break;
      case 'stats': body = <StatsCard p={p} />; break;
      case 'cards': body = <CardsCard p={p} />; break;
      case 'timeline': body = <TimelineCard p={p} />; break;
      case 'invoice': body = <InvoiceCard p={p} />; break;
      case 'match': body = <MatchCard p={p} />; break;
      case 'app': body = <AppCard p={p} />; break;
      case 'screens': body = <ScreensCard p={p} />; break;
      case 'ui': body = <A2uiCard p={p} />; break;
    }
  }

  return (
    <CardEnvContext.Provider value={env}>
      <View style={[s.card, { direction: dir }]} accessibilityLabel={title ?? part.kind}>
        {title || subtitle ? (
          <View style={{ marginBottom: space.md, gap: 2 }}>
            {title ? <AppText weight="semibold" size="lead" auto accessibilityRole="header">{title}</AppText> : null}
            {subtitle ? <AppText size="small" tone="muted" auto>{subtitle}</AppText> : null}
          </View>
        ) : null}
        {body}
        {view.state === 'ready' ? <ActionButtons actions={(view.props as { actions?: never }).actions} /> : null}
        {error ? <AppText size="note" tone="danger" style={{ marginTop: space.sm }} accessibilityLiveRegion="polite">{error}</AppText> : null}
      </View>
    </CardEnvContext.Provider>
  );
}

const useStyles = makeStyles((t) => ({
  card: {
    alignSelf: 'stretch', paddingHorizontal: space.lg, paddingVertical: 14, borderRadius: radius.card, backgroundColor: t.c.raised,
    borderWidth: StyleSheet.hairlineWidth, borderColor: t.c.hairline,
    ...(t.scheme === 'light' ? { shadowColor: t.c.shadow, shadowOpacity: 0.05, shadowRadius: 8, shadowOffset: { width: 0, height: 2 }, elevation: 1 } : {}),
  },
  skel: { height: 12, borderRadius: 6, backgroundColor: t.c.surface3 },
  failed: { flexDirection: 'row', alignItems: 'flex-start', gap: space.sm, padding: space.md, borderRadius: radius.control, backgroundColor: t.c.dangerSoft },
}));
