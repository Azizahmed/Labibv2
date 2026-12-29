/**
 * The Notes side of the Tasks tab («الملاحظات»): the computer's notes, pinned first then the latest change, a search, and
 * New note. Read from the computer only when the person first switches to Notes; a tap opens the note (app/note/[id]).
 */
import { useRouter } from 'expo-router';
import { useEffect, useMemo, useRef, useState } from 'react';
import { FlatList, Pressable, RefreshControl, View } from 'react-native';
import type { NoteSummary } from '@appubot/protocol';
import { isConnected } from '../core/conn';
import { noteTitle } from '../core/notes';
import { shownRoster } from '../core/rosterKept';
import { addPhoneNote, loadNotes } from '../platform/app';
import { BotFace } from './BotFace';
import { useApp, useWords } from './hooks';
import { Icon } from './Icon';
import { AppText, Button, Empty, Field } from './kit';
import { makeStyles, space, useTheme } from './theme';

export function NotesList() {
  const { t } = useWords();
  const { c } = useTheme();
  const s = useStyles();
  const router = useRouter();
  const notes = useApp((m) => m.notes);
  const bots = useApp((m) => shownRoster(m).bots);
  const connected = useApp((m) => isConnected(m.conn));
  const [query, setQuery] = useState(notes.query);
  const [pulling, setPulling] = useState(false);
  const [busy, setBusy] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  // the first time Notes opens, and again once connected: refresh from the computer over the cached list
  useEffect(() => { if (!notes.opened || connected) void loadNotes(query); }, [notes.opened, connected]);
  useEffect(() => () => { if (timer.current) clearTimeout(timer.current); }, []);

  // when offline/waking, filter cached notes locally so search still works immediately
  const shownItems = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q || connected) return notes.items;
    return notes.items.filter((x) =>
      x.title.toLowerCase().includes(q)
      || x.preview.toLowerCase().includes(q)
      || x.tags.some((tag) => tag.toLowerCase().includes(q)),
    );
  }, [notes.items, query, connected]);

  const search = (q: string) => {
    setQuery(q);
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => void loadNotes(q), 250);
  };
  const add = async () => {
    setBusy(true);
    const n = await addPhoneNote();
    setBusy(false);
    if (n) router.push({ pathname: '/note/[id]', params: { id: n.id, edit: '1' } });
  };

  if (notes.unavailable) return <Empty icon="file" title={t('notes.title')} body={t('notes.unavailable')} />;

  const row = ({ item }: { item: NoteSummary }) => {
    const bot = item.source.kind === 'bot' ? bots.find((b) => b.id === item.source.id) : undefined;
    return (
      <Pressable
        accessibilityRole="button"
        onPress={() => router.push({ pathname: '/note/[id]', params: { id: item.id } })}
        style={({ pressed }) => [s.row, pressed && { backgroundColor: c.surface2 }]}
      >
        <View style={{ flex: 1, gap: 3 }}>
          <View style={s.titleLine}>
            {item.pinned ? <Icon name="star" size={13} color={c.accent} filled /> : null}
            <AppText auto own weight="semibold" numberOfLines={1} style={{ flex: 1 }}>{noteTitle(item, t('notes.untitled'))}</AppText>
          </View>
          {item.preview && item.title ? <AppText auto own size="small" tone="muted" numberOfLines={2}>{item.preview}</AppText> : null}
          {item.tags.length || item.source.kind === 'bot' ? (
            <View style={s.meta}>
              {item.tags.map((x) => <AppText key={x} auto size="note" style={[s.tag, { color: c.accent, backgroundColor: c.surface2 }]}>{x}</AppText>)}
              {item.source.kind === 'bot' ? (
                <View style={s.by}>
                  {bot ? <BotFace bot={bot} size={16} /> : null}
                  <AppText size="note" tone="muted" numberOfLines={1}>{t('notes.byBot', { bot: bot?.name ?? t('notes.aBot') })}</AppText>
                </View>
              ) : null}
            </View>
          ) : null}
        </View>
        {item.shared ? <Icon name="groups" size={16} color={c.muted} /> : null}
      </Pressable>
    );
  };

  return (
    <FlatList showsVerticalScrollIndicator={false}
      data={shownItems}
      keyExtractor={(x) => x.id}
      renderItem={row}
      keyboardShouldPersistTaps="handled"
      contentContainerStyle={{ paddingBottom: space.xl, flexGrow: 1 }}
      refreshControl={<RefreshControl refreshing={pulling} onRefresh={() => { setPulling(true); void loadNotes().finally(() => setPulling(false)); }} colors={[c.accent]} tintColor={c.accent} progressBackgroundColor={c.raised} />}
      ListHeaderComponent={(
        <View style={s.head}>
          <Field value={query} onChangeText={search} placeholder={t('notes.search')} accessibilityLabel={t('notes.search')} returnKeyType="search" style={{ flex: 1 }} />
          <Button label={t('notes.new')} icon="plus" size="sm" busy={busy} onPress={() => void add()} />
        </View>
      )}
      ListEmptyComponent={!notes.loaded
        ? <AppText tone="muted" style={{ paddingHorizontal: space.lg }}>{t('notes.loading')}</AppText>
        : query.trim()
          ? <AppText tone="muted" style={{ paddingHorizontal: space.lg }}>{t('notes.noMatch')}</AppText>
          : <Empty icon="file" title={t('notes.empty.title')} body={t('notes.empty.body')} />}
    />
  );
}

const useStyles = makeStyles((th) => ({
  head: { flexDirection: 'row', alignItems: 'center', gap: space.sm, paddingHorizontal: space.lg, paddingBottom: space.sm },
  row: { flexDirection: 'row', alignItems: 'flex-start', gap: space.md, paddingHorizontal: space.lg, paddingVertical: 12, borderBottomWidth: 0.5, borderBottomColor: th.c.hairline },
  titleLine: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  meta: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 6, marginTop: 2 },
  tag: { borderRadius: 6, paddingHorizontal: 7, paddingVertical: 1, overflow: 'hidden' },
  by: { flexDirection: 'row', alignItems: 'center', gap: 4, flexShrink: 1 },
}));
