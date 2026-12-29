/**
 * Shared pages: the links bots shared on the cloud computer this phone is on (labib/packages/share), a page or an agent
 * shared by link (app/agent/share), each with its kind, its bot,
 * when it expires and how often it was opened; Send link hands the link to the system's share sheet (copy is there
 * too), Revoke stops it at once after asking. The computer decides which links this phone sees.
 */
import type { SharedPage } from '@appubot/protocol';
import { useCallback, useEffect, useState } from 'react';
import { Alert, FlatList, RefreshControl, Share, View } from 'react-native';
import { callComputer } from '../src/platform/app';
import { useWords } from '../src/ui/hooks';
import { AppText, Button, Header, Screen } from '../src/ui/kit';
import { makeStyles, radius, space } from '../src/ui/theme';

type Shown = { kind: 'loading' } | { kind: 'unavailable' } | { kind: 'failed' } | { kind: 'ready'; items: SharedPage[] };

/** a date as the person reads it, Latin digits and the Gregorian calendar in Arabic too */
export const shareDate = (ms: number, lang: 'ar' | 'en'): string =>
  new Date(ms).toLocaleDateString(lang === 'ar' ? 'ar-SA-u-nu-latn-ca-gregory' : 'en-GB', { day: 'numeric', month: 'short', year: 'numeric' });

export default function SharedPages() {
  const { t, tn, lang } = useWords();
  const s = useStyles();
  const [shown, setShown] = useState<Shown>({ kind: 'loading' });
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(async () => {
    try {
      const { items } = await callComputer('shares.list', {});
      setShown({ kind: 'ready', items });
    } catch (e) {
      setShown({ kind: (e as { code?: string })?.code === 'unavailable' ? 'unavailable' : 'failed' });
    }
  }, []);
  useEffect(() => { void load(); }, [load]);

  const revoke = (p: SharedPage) =>
    Alert.alert(t('shares.revoke.title', { title: p.title }), t(p.kind === 'agent' ? 'shares.revoke.bodyAgent' : p.kind === 'dashboard' ? 'shares.revoke.bodyDashboard' : 'shares.revoke.body'), [
      { text: t('common.cancel'), style: 'cancel' },
      {
        text: t('shares.revoke.confirm'), style: 'destructive',
        onPress: () => {
          callComputer('shares.revoke', { id: p.id }).then(
            () => setShown((v) => (v.kind === 'ready' ? { kind: 'ready', items: v.items.filter((x) => x.id !== p.id) } : v)),
            () => { Alert.alert(t('shares.revoke.failed')); void load(); },
          );
        },
      },
    ]);

  const note = (key: 'shares.loading' | 'shares.unavailable' | 'shares.failed' | 'shares.empty') => <AppText tone="muted" style={{ paddingHorizontal: space.lg }}>{t(key)}</AppText>;

  return (
    <Screen edges={['top', 'bottom']}>
      <Header back title={t('shares.title')} />
      <FlatList showsVerticalScrollIndicator={false}
        data={shown.kind === 'ready' ? shown.items : []}
        keyExtractor={(x) => x.id}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => { setRefreshing(true); void load().finally(() => setRefreshing(false)); }} />}
        contentContainerStyle={{ paddingHorizontal: space.lg, gap: space.sm, paddingBottom: space.xxl }}
        ListHeaderComponent={<AppText size="small" tone="muted" style={{ paddingVertical: space.sm }}>{t('shares.intro')}</AppText>}
        ListEmptyComponent={shown.kind === 'loading' ? note('shares.loading') : shown.kind === 'unavailable' ? note('shares.unavailable') : shown.kind === 'failed' ? note('shares.failed') : note('shares.empty')}
        renderItem={({ item }) => (
          <View style={s.card}>
            <AppText weight="semibold" numberOfLines={2} auto>{item.title}</AppText>
            <AppText size="small" tone="muted">
              {[t(item.kind === 'agent' ? 'shares.kind.agent' : item.kind === 'dashboard' ? 'shares.kind.dashboard' : 'shares.kind.page'), ...(item.kind === 'dashboard' ? [] : [t('shares.by', { name: item.botName ?? t('shares.aBot') })]), ...(item.password ? [t('shares.protected')] : []), t('shares.expires', { date: shareDate(item.expiresAt, lang) }), item.views === 0 ? t('shares.views_zero') : tn('shares.views', item.views)].join(' · ')}
            </AppText>
            <AppText size="note" tone="muted" numberOfLines={1} style={{ writingDirection: 'ltr' }}>{item.url}</AppText>
            <View style={s.actions}>
              <Button size="sm" variant="secondary" icon="link" label={t('shares.send')} onPress={() => { void Share.share({ message: item.url, url: item.url }); }} />
              <Button size="sm" variant="danger" icon="trash" label={t('shares.revoke')} onPress={() => revoke(item)} />
            </View>
          </View>
        )}
      />
    </Screen>
  );
}

const useStyles = makeStyles(({ c }) => ({
  card: { backgroundColor: c.raised, borderRadius: radius.card, padding: space.md, gap: space.xs, borderWidth: 1.5, borderColor: c.hairline },
  actions: { flexDirection: 'row', gap: space.sm, marginTop: space.xs },
}));
