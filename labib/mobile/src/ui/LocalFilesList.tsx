/**
 * Files already downloaded onto this phone (`Paths.cache/labib-files`): opens immediately with zero network dependency,
 * so the person can inspect reports, PDFs, images, or saved pages while offline or before their cloud computer wakes.
 */
import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, FlatList, Pressable, RefreshControl, StyleSheet, View } from 'react-native';
import { errorCode } from '../core/conn';
import type { MessageKey } from '../core/i18n';
import { listLocalFiles, openLocalUri, type CachedLocalFile } from '../platform/files';
import { haptics } from '../platform/haptics';
import { useWords } from './hooks';
import { Icon } from './Icon';
import { AppText, Empty } from './kit';
import { sizeText } from './Media';
import { makeStyles, radius, space, useTheme } from './theme';

export function LocalFilesList() {
  const { t, lang } = useWords();
  const { c } = useTheme();
  const s = useStyles();
  const [files, setFiles] = useState<CachedLocalFile[]>(() => listLocalFiles());
  const [refreshing, setRefreshing] = useState(false);
  const [openingId, setOpeningId] = useState<string | null>(null);
  const [failedId, setFailedId] = useState<{ id: string; key: MessageKey } | null>(null);

  const reload = useCallback(() => {
    setRefreshing(true);
    setFiles(listLocalFiles());
    setRefreshing(false);
  }, []);

  useEffect(() => { setFiles(listLocalFiles()); }, []);

  const open = async (item: CachedLocalFile) => {
    haptics.tick();
    setOpeningId(item.id);
    setFailedId(null);
    try {
      await openLocalUri(item.uri, item.name);
    } catch (e) {
      setFailedId({ id: item.id, key: errorCode(e) === 'no_opener' ? 'err.no_opener' : 'chat.file.failed' });
      haptics.error();
    } finally {
      setOpeningId((cur) => (cur === item.id ? null : cur));
    }
  };

  return (
    <FlatList
      showsVerticalScrollIndicator={false}
      data={files}
      keyExtractor={(x) => `${x.id}:${x.name}`}
      contentContainerStyle={{ paddingHorizontal: space.lg, paddingBottom: space.xl, gap: space.sm, flexGrow: 1 }}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={reload} colors={[c.accent]} tintColor={c.accent} progressBackgroundColor={c.raised} />}
      ListEmptyComponent={<Empty icon="file" title={t('files.empty.title')} body={t('files.empty.body')} />}
      renderItem={({ item }) => {
        const ext = (item.name.split('.').pop() ?? '').slice(0, 4).toUpperCase();
        const busy = openingId === item.id;
        const err = failedId?.id === item.id ? failedId.key : null;
        return (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`${t('chat.file.open')}: ${item.name}`}
            onPress={() => { void open(item); }}
            style={({ pressed }) => [s.tile, pressed && { opacity: 0.8 }]}
          >
            <View style={s.tileIcon}>
              <Icon name="file" size={18} color={c.accentStrong} />
              {ext ? <AppText size="note" weight="bold" style={{ fontSize: 9, lineHeight: 11, color: c.accentStrong }}>{ext}</AppText> : null}
            </View>
            <View style={{ flex: 1, gap: 2 }}>
              <AppText size="small" weight="medium" auto numberOfLines={1}>{item.name}</AppText>
              <AppText size="note" tone={err ? 'danger' : 'muted'} numberOfLines={1}>
                {err ? t(err) : busy ? t('chat.file.opening') : sizeText(item.size, lang)}
              </AppText>
            </View>
            {busy ? <ActivityIndicator size="small" color={c.muted} /> : <Icon name="external" size={16} color={c.muted} />}
          </Pressable>
        );
      }}
    />
  );
}

const useStyles = makeStyles((t) => ({
  tile: {
    flexDirection: 'row', alignItems: 'center', gap: space.md, padding: space.md,
    borderRadius: radius.controlLg, backgroundColor: t.c.raised,
    borderWidth: StyleSheet.hairlineWidth, borderColor: t.c.hairline, minHeight: 58,
  },
  tileIcon: {
    width: 40, height: 40, borderRadius: radius.control,
    backgroundColor: t.c.accentSoft, alignItems: 'center', justifyContent: 'center',
  },
}));
