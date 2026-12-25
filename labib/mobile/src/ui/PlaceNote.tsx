/** Over the composer while a message waits for a free place on the cloud computer: why, and larger plans (core/places.ts). */
import type { ThreadPlace } from '@appubot/protocol';
import { Linking, View } from 'react-native';
import { placeNote, plansPage } from '../core/places';
import { useWords } from './hooks';
import { Icon } from './Icon';
import { AppText, Button } from './kit';
import { makeStyles, radius, space, useTheme } from './theme';

export function PlaceNoteView({ place }: { place: ThreadPlace }) {
  const { lang } = useWords();
  const { c } = useTheme();
  const s = useStyles();
  const note = placeNote(place, lang);
  return (
    <View style={s.card} accessibilityRole="alert" accessibilityLiveRegion="polite">
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm }}>
        <Icon name="clock" size={16} color={c.muted} />
        <AppText weight="semibold" size="small" style={{ flex: 1 }}>{note.title}</AppText>
      </View>
      <AppText size="note" tone="muted">{note.body}</AppText>
      {note.upgrade ? <Button variant="soft" size="sm" label={note.upgrade} onPress={() => { void Linking.openURL(plansPage(lang)); }} /> : null}
    </View>
  );
}

const useStyles = makeStyles((t) => ({
  card: { gap: space.sm, marginHorizontal: space.lg, marginBottom: space.sm, padding: space.md, borderRadius: radius.card, backgroundColor: t.c.surface2 },
}));
