/**
 * Live in-person meeting screen on the phone: setup form before starting (agent picker, title, language, privacy notice)
 * and live capture view while recording (pulsing dot, elapsed clock, timestamped local TinyASR transcript, quick notes,
 * Pause/Resume, and End & Summarize).
 */
import type { MeetingLanguage, MeetingSegment } from '@appubot/protocol';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useState, useSyncExternalStore } from 'react';
import { ActivityIndicator, Alert, FlatList, ScrollView, View } from 'react-native';
import { formatMeetingClock, meetingSpeakerLabel } from '../../src/core/meetings';
import { shownRoster } from '../../src/core/rosterKept';
import { computerHears } from '../../src/core/voice/speechRoute';
import {
  addLivePhoneMeetingNote,
  endLivePhoneMeeting,
  liveMeetingStore,
  pauseLivePhoneMeeting,
  resumeLivePhoneMeeting,
  startLivePhoneMeeting,
} from '../../src/platform/meetings';
import {
  currentPackState,
  currentRoute,
  loadVoice,
  micPermission,
  needsSetup,
  refreshComputerVoice,
  voiceStore,
} from '../../src/platform/voice';
import { BotFace } from '../../src/ui/BotFace';
import { useApp, useWords } from '../../src/ui/hooks';
import { AppText, Button, Card, Chip, Dot, Empty, Field, Header, KeyboardFrame, Screen } from '../../src/ui/kit';
import { Segmented } from '../../src/ui/Segmented';
import { makeStyles, radius, space, useTheme } from '../../src/ui/theme';
import { pct, useVoiceSetup } from '../../src/ui/voice/VoiceSetup';

export default function LiveMeetingScreen() {
  const params = useLocalSearchParams<{ botId?: string; threadId?: string }>();
  const { t, lang } = useWords();
  const { c } = useTheme();
  const s = useStyles();
  const router = useRouter();
  const bots = useApp((m) => shownRoster(m).bots);
  const live = useSyncExternalStore(liveMeetingStore.subscribe, liveMeetingStore.get, liveMeetingStore.get);
  const setup = useVoiceSetup();

  const [pickedBotId, setPickedBotId] = useState<string>(params.botId || '');
  const [title, setTitle] = useState('');
  const [meetingLang, setMeetingLang] = useState<MeetingLanguage>('auto');
  const [starting, setStarting] = useState(false);
  const [noteDraft, setNoteDraft] = useState('');

  useEffect(() => {
    if (!pickedBotId && bots.length > 0) {
      setPickedBotId(params.botId && bots.some((b) => b.id === params.botId) ? params.botId : bots[0]!.id);
    }
  }, [bots, params.botId, pickedBotId]);

  const selectedBot = bots.find((b) => b.id === pickedBotId) ?? bots[0];
  const liveBot = live ? bots.find((b) => b.id === live.botId) : undefined;

  const ensureVoiceReady = async (): Promise<boolean> => {
    await loadVoice();
    if (!currentRoute().hear) await refreshComputerVoice();
    if (needsSetup()) {
      const choice = await setup.ask({ canComputer: computerHears(voiceStore.get().computer) });
      if (choice === 'later' && !currentRoute().hear) return false;
    }
    if (!currentRoute().hear) {
      if (voiceStore.get().consent?.choice === 'download') {
        const p = currentPackState();
        Alert.alert(t('meetings.live.title'), t('dictation.waiting', { percent: pct(p.total ? p.have / p.total : 0) }), [
          { text: t('common.close'), style: 'cancel' },
          { text: t('vs.title'), onPress: () => router.push('/voice-settings') },
        ]);
      } else {
        Alert.alert(t('meetings.live.title'), t('meetings.live.noHearing'));
      }
      return false;
    }
    let perm = await micPermission(false);
    if (perm !== 'granted') {
      const go = await new Promise<boolean>((resolve) => Alert.alert(t('voice.mic.title'), t('voice.mic.body'), [
        { text: t('common.cancel'), style: 'cancel', onPress: () => resolve(false) },
        { text: t('voice.mic.go'), onPress: () => resolve(true) },
      ], { cancelable: true, onDismiss: () => resolve(false) }));
      if (!go) return false;
      perm = await micPermission(true);
    }
    if (perm !== 'granted') {
      Alert.alert(t('meetings.live.title'), t(perm === 'blocked' ? 'voice.err.mic-blocked' : 'voice.err.mic-denied'));
      return false;
    }
    return true;
  };

  const begin = async () => {
    if (!selectedBot || starting) return;
    setStarting(true);
    try {
      const ready = await ensureVoiceReady();
      if (!ready) return;
      const res = await startLivePhoneMeeting({
        botId: selectedBot.id,
        botName: selectedBot.name,
        ...(params.threadId && params.botId === selectedBot.id ? { threadId: params.threadId } : {}),
        title,
        language: meetingLang,
      });
      if (!res.ok) {
        const msgKey = res.code === 'unavailable'
          ? 'meetings.unavailable'
          : res.code === 'mic_failed'
            ? 'meetings.live.micError'
            : 'meetings.failed';
        Alert.alert(t('meetings.title'), t(msgKey));
      }
    } finally {
      setStarting(false);
    }
  };

  const sendNote = () => {
    const text = noteDraft.trim();
    if (!text) return;
    addLivePhoneMeetingNote(text);
    setNoteDraft('');
  };

  const finish = async () => {
    const res = await endLivePhoneMeeting(lang);
    if (res) {
      router.replace({ pathname: '/meeting/[id]', params: { id: res.meetingId } });
    }
  };

  if (!live) {
    return (
      <Screen edges={['top', 'bottom']}>
        <Header back title={t('meetings.live.title')} />
        {setup.sheet}
        {!bots.length ? (
          <Empty icon="video" title={t('meetings.title')} body={t('meetings.live.noBot')} />
        ) : (
          <KeyboardFrame>
            <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={s.setupBody} keyboardShouldPersistTaps="handled">
              <View style={s.section}>
                <AppText size="small" weight="semibold" tone="muted">{t('meetings.live.agent')}</AppText>
                <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={s.chips}>
                  {bots.map((b) => (
                    <Chip
                      key={b.id}
                      label={b.name}
                      on={selectedBot?.id === b.id}
                      onPress={() => setPickedBotId(b.id)}
                    />
                  ))}
                </ScrollView>
              </View>

              <Field
                value={title}
                onChangeText={setTitle}
                placeholder={t('meetings.live.namePlaceholder')}
                accessibilityLabel={t('meetings.live.namePlaceholder')}
              />

              <View style={s.section}>
                <AppText size="small" weight="semibold" tone="muted">{t('meetings.lang.label')}</AppText>
                <Segmented<MeetingLanguage>
                  fill
                  label={t('meetings.lang.label')}
                  value={meetingLang}
                  onChange={setMeetingLang}
                  items={[
                    { id: 'auto', label: t('meetings.lang.auto') },
                    { id: 'ar', label: t('meetings.lang.ar') },
                    { id: 'en', label: t('meetings.lang.en') },
                  ]}
                />
              </View>

              <Card>
                <AppText size="small" tone="muted">{t('meetings.live.privacy')}</AppText>
              </Card>

              <Button
                icon="video"
                label={t('meetings.live.startBtn')}
                busy={starting}
                disabled={!selectedBot}
                onPress={() => void begin()}
              />
            </ScrollView>
          </KeyboardFrame>
        )}
      </Screen>
    );
  }

  const listening = live.status === 'listening';
  const ending = live.status === 'ending';

  const renderSeg = ({ item }: { item: MeetingSegment }) => (
    <Card style={[s.segCard, item.note ? { borderColor: c.accent, borderWidth: 1 } : null]}>
      <View style={s.segHead}>
        <AppText size="note" weight="semibold" tone={item.note ? 'accent' : 'muted'}>
          {meetingSpeakerLabel(item, lang)}
        </AppText>
        <AppText size="note" tone="faint">{formatMeetingClock(item.atMs)}</AppText>
      </View>
      <AppText auto own selectable>{item.text}</AppText>
    </Card>
  );

  return (
    <Screen edges={['top', 'bottom']}>
      <Header back title={live.title || t('meetings.untitled')} />
      {setup.sheet}
      <KeyboardFrame>
        <View style={[s.statusBar, { backgroundColor: c.raised, borderColor: c.hairline }]}>
          <Dot tone={listening ? 'danger' : 'faint'} size={10} />
          <AppText weight="semibold" style={{ color: listening ? c.danger : c.muted }}>
            {ending ? t('meetings.live.ending') : listening ? t('meetings.live.listening') : t('meetings.live.paused')}
          </AppText>
          <AppText weight="semibold" tone="muted">{formatMeetingClock(live.elapsedMs)}</AppText>
          <View style={{ flex: 1 }} />
          {live.transcribing ? <ActivityIndicator size="small" color={c.accent} /> : null}
          {liveBot ? <BotFace bot={liveBot} size={24} /> : null}
        </View>

        <FlatList
          showsVerticalScrollIndicator={false}
          data={live.segments}
          keyExtractor={(x) => x.id}
          renderItem={renderSeg}
          contentContainerStyle={s.list}
          ListEmptyComponent={(
            <View style={s.waiting}>
              <AppText tone="muted" style={{ textAlign: 'center' }}>{t('meetings.live.waitingSpeech')}</AppText>
            </View>
          )}
        />

        <View style={[s.footer, { borderTopColor: c.hairline }]}>
          <View style={s.noteRow}>
            <Field
              value={noteDraft}
              onChangeText={setNoteDraft}
              placeholder={t('meetings.live.notePlaceholder')}
              accessibilityLabel={t('meetings.live.notePlaceholder')}
              onSubmitEditing={sendNote}
              returnKeyType="send"
              style={{ flex: 1 }}
            />
            <Button
              size="sm"
              variant="secondary"
              label={t('meetings.live.addNote')}
              disabled={!noteDraft.trim() || ending}
              onPress={sendNote}
            />
          </View>
          <View style={s.controls}>
            <Button
              variant="secondary"
              label={listening ? t('meetings.live.pause') : t('meetings.live.resume')}
              disabled={ending || live.status === 'starting'}
              onPress={() => { if (listening) pauseLivePhoneMeeting(); else void resumeLivePhoneMeeting(); }}
              style={{ flex: 1 }}
            />
            <Button
              variant="primary"
              label={ending ? t('meetings.live.ending') : t('meetings.live.end')}
              busy={ending}
              onPress={() => void finish()}
              style={{ flex: 1.4 }}
            />
          </View>
        </View>
      </KeyboardFrame>
    </Screen>
  );
}

const useStyles = makeStyles(() => ({
  setupBody: { padding: space.lg, gap: space.lg, paddingBottom: space.xxl },
  section: { gap: space.sm },
  chips: { flexDirection: 'row', gap: space.sm },
  statusBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.sm,
    marginHorizontal: space.lg,
    marginBottom: space.sm,
    paddingHorizontal: space.md,
    paddingVertical: space.sm + 2,
    borderRadius: radius.card,
    borderWidth: 0.5,
  },
  list: { paddingHorizontal: space.lg, paddingVertical: space.sm, gap: space.sm, flexGrow: 1 },
  waiting: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: space.xl },
  segCard: { padding: space.md, gap: 4 },
  segHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: space.sm },
  footer: { paddingHorizontal: space.lg, paddingTop: space.sm, paddingBottom: space.md, gap: space.sm, borderTopWidth: 0.5 },
  noteRow: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  controls: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
}));
