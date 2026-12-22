/**
 * Where Labib works, said under a screen's head when the person needs to know (core/home.ts): a card with the one thing
 * to do, or one quiet line while Labib moves. Nothing here reads as a fault: a computer that is off, or a plan that
 * stopped, is not one.
 */
import { useRouter } from 'expo-router';
import { useMemo } from 'react';
import { ActivityIndicator, View } from 'react-native';
import { activeComputer } from '../core/computers';
import { homeNote, type HomeNote } from '../core/home';
import { shortDate } from '../core/i18n';
import { retryHome } from '../platform/app';
import { useApp, useWords } from './hooks';
import { Icon } from './Icon';
import { AppText, Button } from './kit';
import { makeStyles, radius, space, useTheme } from './theme';

/** what to say of where Labib works, on the computer on screen; null: nothing */
export function useHomeNote(): HomeNote | null {
  const file = useApp((m) => m.computers);
  const phase = useApp((m) => m.conn.phase);
  const move = useApp((m) => m.move);
  const copyAt = useApp((m) => m.copyAt);
  const runs = useApp((m) => m.runs);
  const unreached = useApp((m) => m.unreached);
  const cloudAway = useApp((m) => m.cloudAway);
  const linking = useApp((m) => m.linking);
  const lang = useApp((m) => m.lang);
  return useMemo(() => {
    const c = activeComputer(file);
    // a phone that was removed there, and apps that don't match, are said by the status strip
    if (!c || phase === 'unauthorized' || phase === 'incompatible') return null;
    return homeNote({ file, id: c.id, day: (ts) => shortDate(ts, lang), move, copyAt, runs, unreached, cloudAway, linking });
  }, [file, phase, move, copyAt, runs, unreached, cloudAway, linking, lang]);
}

export function HomeNoteView({ note }: { note: HomeNote }) {
  const router = useRouter();
  const { t } = useWords();
  const { c } = useTheme();
  const s = useStyles();
  if (note.quiet) {
    return <AppText size="small" tone="muted" style={s.line} accessibilityLiveRegion="polite">{t(note.key, note.params)}</AppText>;
  }
  return (
    <View style={s.card} accessibilityLiveRegion="polite">
      <View style={s.head}>
        {note.busy ? <ActivityIndicator size="small" color={c.muted} /> : <Icon name="cloud" size={18} color={c.fg2} />}
        <AppText size="small" style={{ flex: 1 }}>{t(note.key, note.params)}</AppText>
      </View>
      {note.scan || note.retry ? (
        <View style={s.actions}>
          {note.scan ? <Button size="sm" variant="primary" icon="qr" label={t('pair.scan')} onPress={() => router.push('/pair')} /> : null}
          {note.retry ? <Button size="sm" variant="secondary" icon="refresh" label={t('common.retry')} onPress={retryHome} /> : null}
        </View>
      ) : null}
    </View>
  );
}

const useStyles = makeStyles((t) => ({
  card: { marginHorizontal: space.lg, marginBottom: space.sm, padding: space.md, borderRadius: radius.controlLg, gap: space.sm, backgroundColor: t.c.surface2 },
  head: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
  line: { marginHorizontal: space.lg, marginBottom: space.sm, paddingHorizontal: space.md },
}));
