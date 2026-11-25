/** Requests waiting for the person: allow once, always allow, or reject. */
import { useMemo } from 'react';
import { FlatList } from 'react-native';
import { cards } from '../../src/core/approvals';
import { ApprovalCard } from '../../src/ui/ApprovalCard';
import { useApp, useWords } from '../../src/ui/hooks';
import { Empty, Header, Screen } from '../../src/ui/kit';
import { StatusStrip } from '../../src/ui/StatusStrip';
import { space } from '../../src/ui/theme';

export default function Approvals() {
  const { t, tn } = useWords();
  const pending = useApp((m) => m.data.pending);
  const bots = useApp((m) => m.data.bots);
  const list = useMemo(() => cards(pending, bots), [pending, bots]);
  return (
    <Screen>
      <Header title={t('tabs.approvals')} subtitle={list.length ? tn('approvals.waiting', list.length) : undefined} />
      <StatusStrip />
      <FlatList
        data={list}
        keyExtractor={(c) => c.id}
        contentContainerStyle={{ paddingHorizontal: space.lg, paddingBottom: space.xl, gap: space.md, flexGrow: 1 }}
        ListEmptyComponent={<Empty icon="approvals" title={t('approvals.empty.title')} body={t('approvals.empty.body')} />}
        renderItem={({ item }) => <ApprovalCard card={item} />}
      />
    </Screen>
  );
}
