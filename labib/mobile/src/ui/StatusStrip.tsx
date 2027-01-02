/**
 * The connection, said calmly under a screen's head while the phone isn't connected to its computer: "Connecting to
 * Sara's Mac…" with a small spinner; "Can't reach Sara's Mac" with Why? (what to check) and Try again; a phone that
 * was removed there is offered to pair again. Nothing at all while connected (calmConn keeps a blip quiet too).
 * Where Labib works takes its place when that is what matters (HomeNote.tsx).
 */
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { ActivityIndicator, Pressable, View } from 'react-native';
import { activeComputer } from '../core/computers';
import { isCloudCopy, ownName, shownName } from '../core/oneLabib';
import type { MessageKey } from '../core/i18n';
import { retryConnection } from '../platform/app';
import { useCloud } from '../platform/cloud';
import { haptics } from '../platform/haptics';
import { HomeNoteView, useHomeNote } from './HomeNote';
import { useApp, useQuietConn, useWords } from './hooks';
import { Icon } from './Icon';
import { AppText, Button } from './kit';
import { makeStyles, radius, space, useTheme } from './theme';

export function StatusStrip() {
  const conn = useApp((m) => m.conn);
  const { showStrip } = useQuietConn();
  const router = useRouter();
  const { t } = useWords();
  const one = t('one.name');
  const name = useApp((m) => shownName(m.computers, one));
  const own = useApp((m) => ownName(m.computers));
  const { c } = useTheme();
  const s = useStyles();
  const [why, setWhy] = useState(false);
  // a cloud computer takes this phone back by the account: no code to scan from anywhere
  const signedIn = useCloud((x) => x.signedIn);
  const onCloud = useApp((m) => { const x = activeComputer(m.computers); return !!x && isCloudCopy(x); });
  const byAccount = signedIn && onCloud;
  const note = useHomeNote();
  if (note && !note.quiet) return <HomeNoteView note={note} />;
  const moving = note ? <HomeNoteView note={note} /> : null;
  if (!showStrip || conn.phase === 'connected' || conn.phase === 'none') return moving;

  const trouble = conn.phase === 'offline' || conn.phase === 'unauthorized' || conn.phase === 'incompatible';
  const line: string =
    conn.phase === 'finding' ? t('conn.findingName', { name })
    : conn.phase === 'connecting' ? t('conn.connectingTo', { name })
    : conn.phase === 'reconnecting' ? t('conn.reconnectingTo', { name })
    : conn.phase === 'offline' ? t('conn.cantReach', { name })
    : conn.phase === 'unauthorized' ? t('conn.unauthorized')
    : t((conn.update === 'client' ? 'conn.incompatible.client' : conn.update === 'server' ? 'conn.incompatible.server' : 'conn.incompatible') as MessageKey);

  return (
    <>
    {moving}
    <View style={[s.strip, trouble && { backgroundColor: c.surface2 }]} accessibilityRole="alert" accessibilityLiveRegion="polite">
      <View style={s.head}>
        {trouble ? <Icon name="alert" size={16} color={conn.phase === 'offline' ? c.attention : c.danger} /> : <ActivityIndicator size="small" color={c.muted} />}
        <AppText size="small" tone={trouble ? 'fg' : 'muted'} weight={trouble ? 'medium' : 'regular'} style={{ flex: 1 }} numberOfLines={2}>{line}</AppText>
        {conn.phase === 'offline' ? (
          <Pressable accessibilityRole="button" accessibilityState={{ expanded: why }} onPress={() => { haptics.tick(); setWhy((x) => !x); }} hitSlop={12}>
            <AppText size="small" weight="semibold" tone="link">{t('conn.why')}</AppText>
          </Pressable>
        ) : null}
      </View>
      {conn.phase === 'offline' && why ? (
        <View style={{ gap: space.sm, paddingTop: space.xs }}>
          <AppText size="note" weight="semibold" tone="muted">{t('conn.why.title')}</AppText>
          {(['conn.why.on', 'conn.why.network', 'conn.why.removed'] as const).map((k) => (
            <View key={k} style={{ flexDirection: 'row', gap: space.sm }}>
              <AppText size="small" tone="muted">•</AppText>
              <AppText size="small" tone="fg2" style={{ flex: 1 }}>{t(k, { name: own })}</AppText>
            </View>
          ))}
        </View>
      ) : null}
      {conn.phase === 'offline' ? <Button size="sm" variant="secondary" icon="refresh" label={t('common.retry')} onPress={retryConnection} style={{ alignSelf: 'flex-start' }} /> : null}
      {conn.phase === 'unauthorized' ? <Button size="sm" variant="primary" label={t('conn.pairAgain')} onPress={() => router.push(byAccount ? '/start' : '/pair')} style={{ alignSelf: 'flex-start' }} /> : null}
    </View>
    </>
  );
}

const useStyles = makeStyles(() => ({
  strip: { marginHorizontal: space.lg, marginBottom: space.sm, paddingHorizontal: space.md, paddingVertical: space.sm, borderRadius: radius.controlLg, gap: space.sm, backgroundColor: 'transparent' },
  head: { flexDirection: 'row', alignItems: 'center', gap: space.sm, minHeight: 28 },
}));
