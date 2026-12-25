/** Requests waiting for the person: allow once, always allow, or reject. Pull down to refresh. */
import { useMemo, useState } from 'react';
import { FlatList, RefreshControl } from 'react-native';
import { cards } from '../../src/core/approvals';
import { refresh } from '../../src/platform/app';
import { ApprovalCard } from '../../src/ui/ApprovalCard';
import { OutwardCard } from '../../src/ui/OutwardCard';
import { SignInCard } from '../../src/ui/SignInCard';
import { View } from 'react-native';
import { useApp, useWords } from '../../src/ui/hooks';
import { Card, Empty, Header, Screen } from '../../src/ui/kit';
import { StatusStrip } from '../../src/ui/StatusStrip';
import { WorkspaceBar } from '../../src/ui/WorkspacePill';
import { space, useTheme } from '../../src/ui/theme';

export default function Approvals() {
  const { t, tn } = useWords();
  const { c } = useTheme();
  const pending = useApp((m) => m.data.pending);
  // a bot's outward actions counting down with Undo: above what waits for an answer (they go by themselves)
  const outward = useApp((m) => m.data.outward);
  const signIns = useApp((m) => m.data.signIns);
  const bots = useApp((m) => m.data.bots);
  const list = useMemo(() => cards(pending, bots), [pending, bots]);
  const [pulling, setPulling] = useState(false);
  return (
    <Screen>
      <Header back title={t('tabs.approvals')} subtitle={list.length ? tn('approvals.waiting', list.length) : undefined} />
      <WorkspaceBar />
      <StatusStrip />
      <FlatList showsVerticalScrollIndicator={false}
        data={list}
        keyExtractor={(x) => x.id}
        contentContainerStyle={{ paddingHorizontal: space.lg, paddingBottom: space.xl, gap: space.md, flexGrow: 1 }}
        refreshControl={<RefreshControl refreshing={pulling} onRefresh={() => { setPulling(true); void refresh().finally(() => setPulling(false)); }} colors={[c.accent]} tintColor={c.accent} progressBackgroundColor={c.raised} />}
        ListHeaderComponent={outward.length || signIns.length ? <View style={{ gap: space.md }}>{signIns.map((r) => <Card key={r.id}><SignInCard item={r} /></Card>)}{outward.map((o) => <OutwardCard key={o.id} item={o} bot={bots.find((b) => b.id === o.botId)} />)}</View> : undefined}
        ListEmptyComponent={outward.length || signIns.length ? undefined : <Empty icon="approvals" title={t('approvals.empty.title')} body={t('approvals.empty.body')} />}
        renderItem={({ item }) => <ApprovalCard card={item} bot={bots.find((b) => b.id === item.botId)} />}
      />
    </Screen>
  );
}
