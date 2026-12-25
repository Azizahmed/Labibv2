/**
 * Members (item 80): a team workspace's people, read through the computer's Labib account (`workspaces.members`). The
 * admins of a Business or Scale team see each member's role, status and last activity, search, and suspend a member or
 * let them back in; on Team it is the simple list. The backend decides who may, by ids: this screen only asks.
 */
import type { WorkspaceMember, WorkspaceMembers } from '@appubot/protocol';
import { useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Alert, FlatList, RefreshControl, View } from 'react-native';
import { memberAction, searchMembers, sortMembers, statusKey } from '../src/core/members';
import { callComputer } from '../src/platform/app';
import { useWords } from '../src/ui/hooks';
import { AppText, Button, Field, Header, Pill, Screen, type PillTone } from '../src/ui/kit';
import { agoText } from '../src/ui/team';
import { makeStyles, radius, space } from '../src/ui/theme';

type Shown = { kind: 'loading' } | { kind: 'offline' } | { kind: 'failed' } | { kind: 'ready'; list: WorkspaceMembers };

const TONE: Record<WorkspaceMember['status'], PillTone> = { active: 'success', invited: 'warning', suspended: 'danger' };

export default function Members() {
  const { id, name } = useLocalSearchParams<{ id?: string; name?: string }>();
  const w = useWords();
  const { t } = w;
  const s = useStyles();
  const [shown, setShown] = useState<Shown>({ kind: 'loading' });
  const [refreshing, setRefreshing] = useState(false);
  const [query, setQuery] = useState('');
  const [busy, setBusy] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!id) return setShown({ kind: 'failed' });
    try {
      setShown({ kind: 'ready', list: await callComputer('workspaces.members', { id }) });
    } catch (e) {
      setShown({ kind: (e as { code?: string })?.code === 'offline' ? 'offline' : 'failed' });
    }
  }, [id]);
  useEffect(() => { void load(); }, [load]);

  const rows = useMemo(() => (shown.kind === 'ready' ? searchMembers(sortMembers(shown.list.members), query) : []), [shown, query]);

  const set = (m: WorkspaceMember, suspended: boolean) => {
    if (!id) return;
    setBusy(m.id);
    callComputer('workspaces.suspendMember', { id, memberId: m.id, suspended }).then(
      (list) => setShown({ kind: 'ready', list }),
      () => { Alert.alert(t(suspended ? 'members.suspend.failed' : 'members.unsuspend.failed')); void load(); },
    ).finally(() => setBusy(null));
  };
  const suspend = (m: WorkspaceMember) =>
    Alert.alert(t('members.suspend.title', { email: m.email }), t('members.suspend.body'), [
      { text: t('common.cancel'), style: 'cancel' },
      { text: t('members.suspend'), style: 'destructive', onPress: () => set(m, true) },
    ]);

  const note = (key: 'members.loading' | 'members.offline' | 'members.failed' | 'members.empty') => <AppText tone="muted" style={{ paddingVertical: space.sm }}>{t(key)}</AppText>;
  const list = shown.kind === 'ready' ? shown.list : null;

  return (
    <Screen edges={['top', 'bottom']}>
      <Header back title={t('members.title')} {...(name ? { subtitle: name } : {})} />
      <FlatList showsVerticalScrollIndicator={false}
        data={rows}
        keyExtractor={(x) => x.id}
        keyboardShouldPersistTaps="handled"
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => { setRefreshing(true); void load().finally(() => setRefreshing(false)); }} />}
        contentContainerStyle={{ paddingHorizontal: space.lg, gap: space.sm, paddingBottom: space.xxl }}
        ListHeaderComponent={list ? (
          <View style={{ gap: space.sm, paddingVertical: space.sm }}>
            <Field value={query} onChangeText={setQuery} placeholder={t('members.search')} accessibilityLabel={t('members.search')} autoCapitalize="none" autoCorrect={false} keyboardType="email-address" />
            {list.canManage && !list.panel ? <AppText size="small" tone="muted">{t('members.simple')}</AppText> : null}
          </View>
        ) : undefined}
        ListEmptyComponent={shown.kind === 'loading' ? note('members.loading') : shown.kind === 'offline' ? note('members.offline') : shown.kind === 'failed' ? note('members.failed') : note('members.empty')}
        renderItem={({ item }) => {
          const action = list ? memberAction(list, item) : null;
          return (
            <View style={s.card}>
              <View style={s.top}>
                {/* an email reads left to right in both languages */}
                <AppText weight="semibold" numberOfLines={1} style={{ flex: 1, writingDirection: 'ltr' }}>{item.email}</AppText>
                <Pill label={t(statusKey(item))} tone={TONE[item.status]} />
              </View>
              <AppText size="small" tone="muted">
                {[
                  `${t(item.role === 'admin' ? 'members.role.admin' : 'members.role.member')}${item.you ? ` ${t('members.you')}` : ''}`,
                  ...(list?.panel && item.status !== 'invited' ? [item.lastActiveAt ? t('members.lastActive', { when: agoText(item.lastActiveAt, w) }) : t('members.lastActive.never')] : []),
                ].join(' · ')}
              </AppText>
              {action ? (
                <View style={s.actions}>
                  {action === 'suspend'
                    ? <Button size="sm" variant="danger" label={t('members.suspend')} busy={busy === item.id} onPress={() => suspend(item)} />
                    : <Button size="sm" variant="secondary" label={t('members.unsuspend')} busy={busy === item.id} onPress={() => set(item, false)} />}
                </View>
              ) : null}
            </View>
          );
        }}
      />
    </Screen>
  );
}

const useStyles = makeStyles(({ c }) => ({
  card: { backgroundColor: c.raised, borderRadius: radius.card, padding: space.md, gap: space.xs, borderWidth: 1.5, borderColor: c.hairline },
  top: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  actions: { flexDirection: 'row', gap: space.sm, marginTop: space.xs },
}));
