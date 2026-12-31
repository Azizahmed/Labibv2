/**
 * One saved meeting on the phone: Minutes & Transcript tabs, Save to Notes / Open Note, one-tap Add to Tasks for each
 * extracted action item, Ask agent, Generate minutes, and Delete.
 */
import type { Meeting, MeetingMode } from '@appubot/protocol';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, Alert, ScrollView, View } from 'react-native';
import { isConnected } from '../../src/core/conn';
import { shortDate } from '../../src/core/i18n';
import { formatMeetingClock, meetingSpeakerLabel, meetingTitle, parsePhoneActionItems } from '../../src/core/meetings';
import { shownRoster } from '../../src/core/rosterKept';
import {
  addPhoneTask,
  cachedPhoneMeeting,
  openPhoneMeeting,
  removePhoneMeeting,
  savePhoneMeetingToNote,
  sendToBot,
  summarizePhoneMeeting,
} from '../../src/platform/app';
import { haptics } from '../../src/platform/haptics';
import { BotFace } from '../../src/ui/BotFace';
import { useApp, useWords } from '../../src/ui/hooks';
import { AppText, Button, Card, Empty, Header, IconButton, Pill, Screen } from '../../src/ui/kit';
import { Markdown } from '../../src/ui/Markdown';
import { Segmented } from '../../src/ui/Segmented';
import { makeStyles, space, useTheme } from '../../src/ui/theme';

const MODE_KEY: Record<MeetingMode, 'meetings.mode.inPerson' | 'meetings.mode.online' | 'meetings.mode.screen' | 'meetings.mode.composio'> = {
  'in-person': 'meetings.mode.inPerson',
  online: 'meetings.mode.online',
  screen: 'meetings.mode.screen',
  composio: 'meetings.mode.composio',
};

export default function MeetingDetailScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { t, lang } = useWords();
  const { c } = useTheme();
  const s = useStyles();
  const router = useRouter();
  const bots = useApp((m) => shownRoster(m).bots);
  const connected = useApp((m) => isConnected(m.conn));
  const initial = id ? cachedPhoneMeeting(id) : undefined;
  const [meeting, setMeeting] = useState<Meeting | null | undefined>(initial);
  const [tab, setTab] = useState<'summary' | 'transcript'>('summary');
  const [savingNote, setSavingNote] = useState(false);
  const [addedTasks, setAddedTasks] = useState<Record<number, true>>({});

  useEffect(() => {
    if (!id) return;
    let live = true;
    if (!connected && !cachedPhoneMeeting(id)) return;
    void openPhoneMeeting(id).then((m) => {
      if (!live) return;
      if (m) setMeeting(m);
      else if (connected) setMeeting(null);
    });
    return () => { live = false; };
  }, [id, connected]);

  const bot = meeting?.botId ? bots.find((b) => b.id === meeting.botId) : bots[0];
  const actions = useMemo(
    () => (meeting?.summary ? parsePhoneActionItems(meeting.summary, bot?.name) : []),
    [meeting?.summary, bot?.name],
  );

  const remove = () => {
    if (!meeting) return;
    Alert.alert(t('meetings.detail.delete'), t('meetings.detail.deleteBody'), [
      { text: t('common.cancel'), style: 'cancel' },
      {
        text: t('meetings.detail.delete'),
        style: 'destructive',
        onPress: () => {
          void removePhoneMeeting(meeting.id).then((ok) => {
            if (ok) router.back();
            else Alert.alert(t('meetings.title'), t('meetings.failed'));
          });
        },
      },
    ]);
  };

  const generate = () => {
    if (!meeting || !bot) {
      Alert.alert(t('meetings.title'), t('meetings.live.noBot'));
      return;
    }
    void summarizePhoneMeeting(meeting, bot.id, bot.name, lang);
    Alert.alert(t('meetings.title'), t('meetings.detail.minutesSent', { bot: bot.name }));
  };

  const ask = () => {
    if (!meeting || !bot) {
      Alert.alert(t('meetings.title'), t('meetings.live.noBot'));
      return;
    }
    const prompt = t('meetings.detail.askPrompt', {
      title: meetingTitle({ title: meeting.title, preview: '' }, t('meetings.untitled')),
      id: meeting.id,
    });
    void sendToBot(bot.id, prompt, undefined, meeting.threadId);
    router.push({ pathname: '/bot/[id]', params: { id: bot.id, ...(meeting.threadId ? { thread: meeting.threadId } : {}) } });
  };

  const saveToNote = async () => {
    if (!meeting || savingNote) return;
    setSavingNote(true);
    const note = await savePhoneMeetingToNote(meeting, lang);
    setSavingNote(false);
    if (note) {
      haptics.tick();
      setMeeting({ ...meeting, noteId: note.id });
      Alert.alert(t('meetings.title'), t('meetings.detail.savedNote'));
    } else {
      Alert.alert(t('meetings.title'), t('meetings.failed'));
    }
  };

  const addTask = async (index: number, title: string) => {
    if (addedTasks[index]) return;
    const created = await addPhoneTask(title, 'todo');
    if (created) {
      haptics.tick();
      setAddedTasks((prev) => ({ ...prev, [index]: true }));
    } else {
      Alert.alert(t('meetings.title'), t('meetings.failed'));
    }
  };

  if (meeting === undefined) {
    return (
      <Screen>
        <Header back title={t('meetings.title')} />
        <ActivityIndicator style={{ marginTop: space.xl }} color={c.accent} />
      </Screen>
    );
  }
  if (meeting === null) {
    return (
      <Screen>
        <Header back title={t('meetings.title')} />
        <Empty icon="video" title={t('meetings.detail.gone')} />
      </Screen>
    );
  }

  return (
    <Screen edges={['top', 'bottom']}>
      <Header
        back
        title={meetingTitle({ title: meeting.title, preview: '' }, t('meetings.untitled'))}
        trailing={<IconButton icon="trash" label={t('meetings.detail.delete')} onPress={remove} />}
      />
      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={s.body}>
        <View style={s.meta}>
          <Pill tone="muted" label={t(MODE_KEY[meeting.mode])} />
          <AppText size="note" tone="muted">{formatMeetingClock(meeting.durationMs)}</AppText>
          <AppText size="note" tone="muted">{shortDate(meeting.startedAt, lang)}</AppText>
          {bot ? (
            <View style={s.by}>
              <BotFace bot={bot} size={18} />
              <AppText size="note" tone="muted">{t('meetings.detail.byBot', { bot: bot.name })}</AppText>
            </View>
          ) : null}
        </View>

        <Segmented<'summary' | 'transcript'>
          fill
          kind="tabs"
          label={t('meetings.title')}
          value={tab}
          onChange={setTab}
          items={[
            { id: 'summary', label: t('meetings.detail.minutes') },
            { id: 'transcript', label: t('meetings.detail.transcript') },
          ]}
        />

        {tab === 'summary' ? (
          <View style={s.section}>
            {meeting.summary?.trim() ? (
              <>
                <Card>
                  <Markdown text={meeting.summary} />
                </Card>
                <View style={s.actions}>
                  {meeting.noteId ? (
                    <Button
                      size="sm"
                      variant="secondary"
                      label={t('meetings.detail.openNote')}
                      onPress={() => router.push({ pathname: '/note/[id]', params: { id: meeting.noteId! } })}
                    />
                  ) : (
                    <Button
                      size="sm"
                      variant="secondary"
                      label={t('meetings.detail.saveNote')}
                      busy={savingNote}
                      onPress={() => void saveToNote()}
                    />
                  )}
                  <Button size="sm" variant="primary" label={t('meetings.detail.askAgent')} onPress={ask} />
                </View>
                {actions.length > 0 ? (
                  <View style={s.section}>
                    <AppText size="small" weight="semibold" tone="muted">{t('meetings.detail.actionItems')}</AppText>
                    {actions.map((it, idx) => (
                      <Card key={`${idx}-${it.title}`} style={s.actionCard}>
                        <View style={{ flex: 1, gap: 2 }}>
                          <AppText auto own weight="medium">{it.title}</AppText>
                          {it.dueHint ? <AppText size="note" tone="muted">{it.dueHint}</AppText> : null}
                        </View>
                        <Button
                          size="sm"
                          variant={addedTasks[idx] ? 'secondary' : 'soft'}
                          label={addedTasks[idx] ? t('meetings.detail.addedTask') : t('meetings.detail.addTask')}
                          disabled={!!addedTasks[idx]}
                          onPress={() => void addTask(idx, it.title)}
                        />
                      </Card>
                    ))}
                  </View>
                ) : null}
              </>
            ) : (
              <Card style={{ alignItems: 'flex-start', gap: space.md }}>
                <AppText tone="muted">{t('meetings.detail.noMinutes')}</AppText>
                <Button size="sm" label={t('meetings.detail.generate')} onPress={generate} />
              </Card>
            )}
          </View>
        ) : (
          <View style={s.section}>
            {meeting.segments.length ? (
              meeting.segments.map((seg) => (
                <Card key={seg.id} style={s.segCard}>
                  <View style={s.segHead}>
                    <AppText size="note" weight="semibold" tone={seg.note ? 'accent' : 'muted'}>
                      {meetingSpeakerLabel(seg, lang)}
                    </AppText>
                    <AppText size="note" tone="faint">{formatMeetingClock(seg.atMs)}</AppText>
                  </View>
                  <AppText auto own selectable>{seg.text}</AppText>
                </Card>
              ))
            ) : (
              <Card>
                <AppText tone="muted">{t('meetings.detail.noTranscript')}</AppText>
              </Card>
            )}
          </View>
        )}
      </ScrollView>
    </Screen>
  );
}

const useStyles = makeStyles(() => ({
  body: { padding: space.lg, gap: space.md, paddingBottom: space.xxl },
  meta: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 10 },
  by: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  section: { gap: space.sm },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
  actionCard: { flexDirection: 'row', alignItems: 'center', gap: space.md, padding: space.md },
  segCard: { padding: space.md, gap: 4 },
  segHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: space.sm },
}));
